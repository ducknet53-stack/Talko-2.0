import type {
  ActiveBanInfo,
  ActiveMuteInfo,
  AdminChatLogConversation,
  AdminChatLogMessage,
  AdminChatLogParticipant,
  AdminChatLogTypeFilter,
  AuditEventType,
  AuditLogEntry,
  ChatLogEntry,
  ModerationReportItem,
  ModerationReportStatus,
  MyModerationStatus,
  StaffManagedUser,
  UserRole,
} from '../types/talko';
import {
  BRAND_ASSETS_BUCKET,
  CHAT_MEDIA_BUCKET,
  extractStorageObjectPath,
  mapStorageError,
  validatePngBadgeFile,
} from './media';
import { logSupabaseError } from './profiles';
import { supabase } from './supabase';

function isMissingModerationSchemaError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  const msg = (error.message ?? '').toLowerCase();
  return (
    error.code === '42883' ||
    error.code === '42P01' ||
    error.code === '42703' ||
    error.code === 'PGRST202' ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist')
  );
}

function mapModerationError(
  error: { code?: string; message?: string } | null | undefined,
  fallback: string
): string {
  if (!error) return fallback;
  if (isMissingModerationSchemaError(error)) {
    return 'Yönetici/Moderatör veritabanı migration dosyası henüz uygulanmamış. Lütfen supabase/migrations/20261127_admin_moderator_system.sql betiğini Supabase SQL Editor üzerinde çalıştırın.';
  }
  return error.message ? error.message : fallback;
}

export function formatModerationDuration(
  durationMinutes: number | null,
  isPermanent: boolean
): string {
  if (isPermanent || durationMinutes === null) {
    return 'Süresiz';
  }
  if (durationMinutes < 60) {
    return `${durationMinutes} dakika`;
  }
  if (durationMinutes < 1440) {
    const hours = Math.round((durationMinutes / 60) * 10) / 10;
    return `${hours} saat`;
  }
  const days = Math.round((durationMinutes / 1440) * 10) / 10;
  return `${days} gün`;
}

export function formatModerationDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleString('tr-TR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export async function fetchMyModerationStatus(): Promise<{
  status: MyModerationStatus;
  schemaReady: boolean;
  error: string | null;
}> {
  const defaultStatus: MyModerationStatus = {
    role: 'user',
    isVerified: false,
    isOfficial: false,
    accountType: 'standard',
    verifiedBadgeUrl: null,
    activeBan: null,
    activeMute: null,
  };

  if (!supabase) {
    return {
      status: defaultStatus,
      schemaReady: false,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  try {
    const { data, error } = await supabase.rpc('get_my_moderation_status');
    if (error) {
      if (isMissingModerationSchemaError(error)) {
        return {
          status: defaultStatus,
          schemaReady: false,
          error: null,
        };
      }
      logSupabaseError('get_my_moderation_status', error);
      return {
        status: defaultStatus,
        schemaReady: true,
        error: mapModerationError(error, 'Yetki ve durum bilgisi alınamadı.'),
      };
    }

    const raw = (data ?? {}) as {
      role?: unknown;
      is_verified?: unknown;
      is_official?: unknown;
      account_type?: unknown;
      verified_badge_url?: unknown;
      active_ban?: Record<string, unknown> | null;
      active_mute?: Record<string, unknown> | null;
    };

    const role: UserRole =
      raw.role === 'admin' || raw.role === 'moderator' ? raw.role : 'user';
    const isOfficial =
      Boolean(raw.is_official) || raw.account_type === 'official';

    const activeBan: ActiveBanInfo | null = raw.active_ban
      ? {
          id: String(raw.active_ban.id ?? ''),
          reason: String(raw.active_ban.reason ?? 'Belirtilmedi'),
          durationMinutes:
            typeof raw.active_ban.duration_minutes === 'number'
              ? raw.active_ban.duration_minutes
              : null,
          isPermanent: Boolean(raw.active_ban.is_permanent),
          createdAt: String(raw.active_ban.created_at ?? ''),
          expiresAt:
            typeof raw.active_ban.expires_at === 'string'
              ? raw.active_ban.expires_at
              : null,
          bannedByName: String(raw.active_ban.banned_by_name ?? 'Yönetici'),
        }
      : null;

    const activeMute: ActiveMuteInfo | null = raw.active_mute
      ? {
          id: String(raw.active_mute.id ?? ''),
          reason: String(raw.active_mute.reason ?? 'Belirtilmedi'),
          durationMinutes:
            typeof raw.active_mute.duration_minutes === 'number'
              ? raw.active_mute.duration_minutes
              : null,
          isPermanent: Boolean(raw.active_mute.is_permanent),
          createdAt: String(raw.active_mute.created_at ?? ''),
          expiresAt:
            typeof raw.active_mute.expires_at === 'string'
              ? raw.active_mute.expires_at
              : null,
          mutedByName: String(raw.active_mute.muted_by_name ?? 'Yetkili'),
        }
      : null;

    return {
      status: {
        role,
        isVerified: Boolean(raw.is_verified),
        isOfficial,
        accountType: isOfficial ? 'official' : 'standard',
        verifiedBadgeUrl:
          typeof raw.verified_badge_url === 'string' &&
          raw.verified_badge_url.trim().length > 0
            ? raw.verified_badge_url
            : null,
        activeBan,
        activeMute,
      },
      schemaReady: true,
      error: null,
    };
  } catch (err) {
    logSupabaseError('fetchMyModerationStatus exception', err);
    return {
      status: defaultStatus,
      schemaReady: true,
      error: 'Durum bilgisi alınırken bağlantı hatası oluştu.',
    };
  }
}

export async function fetchStaffUsers(
  search?: string
): Promise<{ users: StaffManagedUser[]; error: string | null }> {
  if (!supabase) {
    return { users: [], error: 'Supabase bağlantısı henüz yapılandırılmadı.' };
  }

  try {
    const { data, error } = await supabase.rpc('staff_list_users', {
      p_search: search?.trim() || null,
    });

    if (error) {
      logSupabaseError('staff_list_users', error);
      return {
        users: [],
        error: mapModerationError(error, 'Kullanıcı listesi yüklenemedi.'),
      };
    }

    const rows = (data as Array<Record<string, unknown>> | null) ?? [];
    const users: StaffManagedUser[] = rows.map((row) => {
      const isOfficial =
        Boolean(row.is_official) || row.account_type === 'official';
      return {
        id: String(row.id ?? ''),
        username: String(row.username ?? ''),
        displayName: String(row.display_name ?? ''),
        avatarUrl:
          typeof row.avatar_url === 'string' ? row.avatar_url : null,
        role:
          row.role === 'admin' || row.role === 'moderator'
            ? row.role
            : 'user',
        isVerified: Boolean(row.is_verified),
        isOfficial,
        accountType: isOfficial ? 'official' : 'standard',
        lastSeenAt:
          typeof row.last_seen_at === 'string' ? row.last_seen_at : null,
        createdAt:
          typeof row.created_at === 'string' ? row.created_at : null,
        email: typeof row.email === 'string' ? row.email : null,
      activeBanId:
        typeof row.active_ban_id === 'string' ? row.active_ban_id : null,
      banReason: typeof row.ban_reason === 'string' ? row.ban_reason : null,
      banCreatedAt:
        typeof row.ban_created_at === 'string' ? row.ban_created_at : null,
      banExpiresAt:
        typeof row.ban_expires_at === 'string' ? row.ban_expires_at : null,
      banIsPermanent: Boolean(row.ban_is_permanent),
      bannedByName:
        typeof row.banned_by_name === 'string' ? row.banned_by_name : null,
      activeMuteId:
        typeof row.active_mute_id === 'string' ? row.active_mute_id : null,
      muteReason:
        typeof row.mute_reason === 'string' ? row.mute_reason : null,
      muteCreatedAt:
        typeof row.mute_created_at === 'string' ? row.mute_created_at : null,
      muteExpiresAt:
        typeof row.mute_expires_at === 'string' ? row.mute_expires_at : null,
        muteIsPermanent: Boolean(row.mute_is_permanent),
        mutedByName:
          typeof row.muted_by_name === 'string' ? row.muted_by_name : null,
      };
    });

    return { users, error: null };
  } catch (err) {
    logSupabaseError('fetchStaffUsers exception', err);
    return {
      users: [],
      error: 'Kullanıcı listesi alınırken bağlantı hatası oluştu.',
    };
  }
}

export async function adminBanUser(params: {
  userId: string;
  reason: string;
  durationMinutes: number | null;
}): Promise<{ ok: boolean; error: string | null }> {
  if (!supabase) {
    return { ok: false, error: 'Supabase bağlantısı henüz yapılandırılmadı.' };
  }

  const trimmedReason = params.reason.trim();
  if (!trimmedReason) {
    return { ok: false, error: 'Lütfen ban nedenini yazın.' };
  }

  try {
    const { error } = await supabase.rpc('admin_ban_user', {
      p_user_id: params.userId,
      p_reason: trimmedReason,
      p_duration_minutes: params.durationMinutes,
    });

    if (error) {
      logSupabaseError('admin_ban_user', error);
      return {
        ok: false,
        error: mapModerationError(error, 'Kullanıcı banlanamadı.'),
      };
    }

    return { ok: true, error: null };
  } catch (err) {
    logSupabaseError('adminBanUser exception', err);
    return { ok: false, error: 'Ban işlemi sırasında bağlantı hatası oluştu.' };
  }
}

export async function adminUnbanUser(
  userId: string
): Promise<{ ok: boolean; error: string | null }> {
  if (!supabase) {
    return { ok: false, error: 'Supabase bağlantısı henüz yapılandırılmadı.' };
  }

  try {
    const { error } = await supabase.rpc('admin_unban_user', {
      p_user_id: userId,
    });

    if (error) {
      logSupabaseError('admin_unban_user', error);
      return {
        ok: false,
        error: mapModerationError(error, 'Ban kaldırılamadı.'),
      };
    }

    return { ok: true, error: null };
  } catch (err) {
    logSupabaseError('adminUnbanUser exception', err);
    return {
      ok: false,
      error: 'Ban kaldırma sırasında bağlantı hatası oluştu.',
    };
  }
}

export async function moderationBanUser(params: {
  userId: string;
  reason: string;
  durationMinutes?: number | null;
}): Promise<{ ok: boolean; error: string | null }> {
  if (!supabase) {
    return { ok: false, error: 'Supabase bağlantısı henüz yapılandırılmadı.' };
  }

  const trimmedReason = params.reason.trim();
  if (!trimmedReason) {
    return { ok: false, error: 'Lütfen ban nedenini yazın.' };
  }

  const durationMinutes = params.durationMinutes ?? null;

  try {
    const { error } = await supabase.rpc('moderation_ban_user', {
      p_user_id: params.userId,
      p_reason: trimmedReason,
      p_duration_minutes: durationMinutes,
    });

    if (!error) {
      return { ok: true, error: null };
    }

    if (!isMissingModerationSchemaError(error)) {
      logSupabaseError('moderation_ban_user', error);
      return {
        ok: false,
        error: mapModerationError(error, 'Kullanıcı banlanamadı.'),
      };
    }

    // Fallback when migration 20261229_moderator_ban_support.sql has not yet been applied
    const token = await getCurrentAccessToken();
    if (!token) {
      return {
        ok: false,
        error: 'Oturum doğrulanamadı. Lütfen yeniden giriş yapın.',
      };
    }

    const res = await fetch('/api/staff/moderation/ban', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        userId: params.userId,
        reason: trimmedReason,
        durationMinutes,
      }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
    };
    if (!res.ok || !json.ok) {
      return {
        ok: false,
        error: json.error || 'Kullanıcı banlanamadı.',
      };
    }

    return { ok: true, error: null };
  } catch (err) {
    logSupabaseError('moderationBanUser exception', err);
    return { ok: false, error: 'Ban işlemi sırasında bağlantı hatası oluştu.' };
  }
}

export async function moderationUnbanUser(
  userId: string
): Promise<{ ok: boolean; error: string | null }> {
  if (!supabase) {
    return { ok: false, error: 'Supabase bağlantısı henüz yapılandırılmadı.' };
  }

  try {
    const { error } = await supabase.rpc('moderation_unban_user', {
      p_user_id: userId,
    });

    if (!error) {
      return { ok: true, error: null };
    }

    if (!isMissingModerationSchemaError(error)) {
      logSupabaseError('moderation_unban_user', error);
      return {
        ok: false,
        error: mapModerationError(error, 'Ban kaldırılamadı.'),
      };
    }

    // Fallback when migration 20261229_moderator_ban_support.sql has not yet been applied
    const token = await getCurrentAccessToken();
    if (!token) {
      return {
        ok: false,
        error: 'Oturum doğrulanamadı. Lütfen yeniden giriş yapın.',
      };
    }

    const res = await fetch('/api/staff/moderation/unban', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ userId }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
    };
    if (!res.ok || !json.ok) {
      return {
        ok: false,
        error: json.error || 'Ban kaldırılamadı.',
      };
    }

    return { ok: true, error: null };
  } catch (err) {
    logSupabaseError('moderationUnbanUser exception', err);
    return {
      ok: false,
      error: 'Ban kaldırma sırasında bağlantı hatası oluştu.',
    };
  }
}

export async function moderationMuteUser(params: {
  userId: string;
  reason: string;
  durationMinutes: number | null;
}): Promise<{ ok: boolean; error: string | null }> {
  if (!supabase) {
    return { ok: false, error: 'Supabase bağlantısı henüz yapılandırılmadı.' };
  }

  const trimmedReason = params.reason.trim();
  if (!trimmedReason) {
    return { ok: false, error: 'Lütfen susturma nedenini yazın.' };
  }

  try {
    const { error } = await supabase.rpc('moderation_mute_user', {
      p_user_id: params.userId,
      p_reason: trimmedReason,
      p_duration_minutes: params.durationMinutes,
    });

    if (error) {
      logSupabaseError('moderation_mute_user', error);
      return {
        ok: false,
        error: mapModerationError(error, 'Kullanıcı susturulamadı.'),
      };
    }

    return { ok: true, error: null };
  } catch (err) {
    logSupabaseError('moderationMuteUser exception', err);
    return {
      ok: false,
      error: 'Susturma işlemi sırasında bağlantı hatası oluştu.',
    };
  }
}

export async function moderationUnmuteUser(
  userId: string
): Promise<{ ok: boolean; error: string | null }> {
  if (!supabase) {
    return { ok: false, error: 'Supabase bağlantısı henüz yapılandırılmadı.' };
  }

  try {
    const { error } = await supabase.rpc('moderation_unmute_user', {
      p_user_id: userId,
    });

    if (error) {
      logSupabaseError('moderation_unmute_user', error);
      return {
        ok: false,
        error: mapModerationError(error, 'Susturma kaldırılamadı.'),
      };
    }

    return { ok: true, error: null };
  } catch (err) {
    logSupabaseError('moderationUnmuteUser exception', err);
    return {
      ok: false,
      error: 'Susturma kaldırma sırasında bağlantı hatası oluştu.',
    };
  }
}

export async function adminSetUserVerified(params: {
  userId: string;
  verified: boolean;
}): Promise<{ ok: boolean; error: string | null }> {
  if (!supabase) {
    return { ok: false, error: 'Supabase bağlantısı henüz yapılandırılmadı.' };
  }

  try {
    const { error } = await supabase.rpc('admin_set_verified', {
      p_user_id: params.userId,
      p_verified: params.verified,
    });

    if (error) {
      logSupabaseError('admin_set_verified', error);
      return {
        ok: false,
        error: mapModerationError(error, 'Mavi tik güncellenemedi.'),
      };
    }

    return { ok: true, error: null };
  } catch (err) {
    logSupabaseError('adminSetUserVerified exception', err);
    return {
      ok: false,
      error: 'Mavi tik işlemi sırasında bağlantı hatası oluştu.',
    };
  }
}

export async function adminSetUserRole(params: {
  userId: string;
  role: 'user' | 'moderator';
}): Promise<{ ok: boolean; error: string | null }> {
  if (!supabase) {
    return { ok: false, error: 'Supabase bağlantısı henüz yapılandırılmadı.' };
  }

  try {
    const { error } = await supabase.rpc('admin_set_user_role', {
      p_user_id: params.userId,
      p_role: params.role,
    });

    if (error) {
      logSupabaseError('admin_set_user_role', error);
      return {
        ok: false,
        error: mapModerationError(error, 'Kullanıcı rolü güncellenemedi.'),
      };
    }

    return { ok: true, error: null };
  } catch (err) {
    logSupabaseError('adminSetUserRole exception', err);
    return {
      ok: false,
      error: 'Rol güncelleme sırasında bağlantı hatası oluştu.',
    };
  }
}

export async function adminUploadVerifiedBadgePng(params: {
  file: File;
  previousBadgeUrl?: string | null;
}): Promise<{ badgeUrl: string | null; error: string | null }> {
  if (!supabase) {
    return {
      badgeUrl: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  const validation = validatePngBadgeFile(params.file);
  if (!validation.valid) {
    return {
      badgeUrl: null,
      error: validation.error || 'Geçersiz PNG dosyası.',
    };
  }

  const randomSuffix = Math.random().toString(36).slice(2, 8);
  const objectPath = `verified-badges/badge-${Date.now()}-${randomSuffix}.png`;

  try {
    const { error: uploadError } = await supabase.storage
      .from(BRAND_ASSETS_BUCKET)
      .upload(objectPath, params.file, {
        contentType: 'image/png',
        cacheControl: '3600',
        upsert: false,
      });

    if (uploadError) {
      logSupabaseError('adminUploadVerifiedBadgePng storage', uploadError);
      return {
        badgeUrl: null,
        error: mapStorageError(
          uploadError,
          'Mavi tik PNG görseli yüklenemedi.'
        ),
      };
    }

    const { data: urlData } = supabase.storage
      .from(BRAND_ASSETS_BUCKET)
      .getPublicUrl(objectPath);

    const { error: rpcError } = await supabase.rpc(
      'admin_update_verified_badge_asset',
      {
        p_badge_url: urlData.publicUrl,
        p_badge_path: objectPath,
      }
    );

    if (rpcError) {
      logSupabaseError('adminUploadVerifiedBadgePng rpc', rpcError);
      await supabase.storage.from(BRAND_ASSETS_BUCKET).remove([objectPath]);
      return {
        badgeUrl: null,
        error: mapModerationError(
          rpcError,
          'Mavi tik PNG görseli kaydedilemedi.'
        ),
      };
    }

    const previousPath = extractStorageObjectPath(
      params.previousBadgeUrl,
      BRAND_ASSETS_BUCKET
    );
    if (previousPath && previousPath !== objectPath) {
      await supabase.storage.from(BRAND_ASSETS_BUCKET).remove([previousPath]);
    }

    return { badgeUrl: urlData.publicUrl, error: null };
  } catch (err) {
    logSupabaseError('adminUploadVerifiedBadgePng exception', err);
    return {
      badgeUrl: null,
      error: 'Mavi tik PNG yüklenirken bağlantı hatası oluştu.',
    };
  }
}

export async function adminClearVerifiedBadgePng(
  previousBadgeUrl?: string | null
): Promise<{ ok: boolean; error: string | null }> {
  if (!supabase) {
    return { ok: false, error: 'Supabase bağlantısı henüz yapılandırılmadı.' };
  }

  try {
    const { error } = await supabase.rpc('admin_update_verified_badge_asset', {
      p_badge_url: null,
      p_badge_path: null,
    });

    if (error) {
      logSupabaseError('adminClearVerifiedBadgePng rpc', error);
      return {
        ok: false,
        error: mapModerationError(error, 'Mavi tik görseli sıfırlanamadı.'),
      };
    }

    const previousPath = extractStorageObjectPath(
      previousBadgeUrl,
      BRAND_ASSETS_BUCKET
    );
    if (previousPath) {
      await supabase.storage.from(BRAND_ASSETS_BUCKET).remove([previousPath]);
    }

    return { ok: true, error: null };
  } catch (err) {
    logSupabaseError('adminClearVerifiedBadgePng exception', err);
    return {
      ok: false,
      error: 'Mavi tik görseli sıfırlanırken bağlantı hatası oluştu.',
    };
  }
}

export async function submitMessageReport(params: {
  messageId: string;
  reason: string;
}): Promise<{ ok: boolean; error: string | null }> {
  if (!supabase) {
    return { ok: false, error: 'Supabase bağlantısı henüz yapılandırılmadı.' };
  }

  const trimmedReason = params.reason.trim();
  if (!trimmedReason) {
    return { ok: false, error: 'Lütfen inceleme nedenini yazın.' };
  }

  try {
    const { error } = await supabase.rpc('submit_message_report', {
      p_message_id: params.messageId,
      p_reason: trimmedReason,
    });

    if (error) {
      logSupabaseError('submit_message_report', error);
      return {
        ok: false,
        error: mapModerationError(error, 'Mesaj incelemeye gönderilemedi.'),
      };
    }

    return { ok: true, error: null };
  } catch (err) {
    logSupabaseError('submitMessageReport exception', err);
    return {
      ok: false,
      error: 'İnceleme talebi gönderilirken bağlantı hatası oluştu.',
    };
  }
}

export async function fetchStaffReports(
  status?: ModerationReportStatus | null
): Promise<{ reports: ModerationReportItem[]; error: string | null }> {
  if (!supabase) {
    return { reports: [], error: 'Supabase bağlantısı henüz yapılandırılmadı.' };
  }

  try {
    const { data, error } = await supabase.rpc('staff_list_reports', {
      p_status: status ?? null,
    });

    if (error) {
      logSupabaseError('staff_list_reports', error);
      return {
        reports: [],
        error: mapModerationError(error, 'Şikâyet listesi yüklenemedi.'),
      };
    }

    const rows = (data as Array<Record<string, unknown>> | null) ?? [];
    const reports: ModerationReportItem[] = rows.map((row) => ({
      id: String(row.id ?? ''),
      reporterId: String(row.reporter_id ?? ''),
      reporterName: String(row.reporter_name ?? 'Kullanıcı'),
      reporterUsername: String(row.reporter_username ?? ''),
      reportedUserId: String(row.reported_user_id ?? ''),
      reportedName: String(row.reported_name ?? 'Kullanıcı'),
      reportedUsername: String(row.reported_username ?? ''),
      conversationId:
        typeof row.conversation_id === 'string' ? row.conversation_id : null,
      conversationTitle: String(row.conversation_title ?? 'Sohbet'),
      isGroup: Boolean(row.is_group),
      messageId: typeof row.message_id === 'string' ? row.message_id : null,
      messageExcerpt: String(row.message_excerpt ?? ''),
      messageDeleted: Boolean(row.message_deleted),
      reason: String(row.reason ?? ''),
      status:
        row.status === 'reviewed' || row.status === 'dismissed'
          ? row.status
          : 'pending',
      reviewedBy:
        typeof row.reviewed_by === 'string' ? row.reviewed_by : null,
      reviewedByName:
        typeof row.reviewed_by_name === 'string' ? row.reviewed_by_name : null,
      reviewedAt:
        typeof row.reviewed_at === 'string' ? row.reviewed_at : null,
      reviewNote:
        typeof row.review_note === 'string' ? row.review_note : null,
      createdAt: String(row.created_at ?? ''),
    }));

    return { reports, error: null };
  } catch (err) {
    logSupabaseError('fetchStaffReports exception', err);
    return {
      reports: [],
      error: 'Şikâyetler alınırken bağlantı hatası oluştu.',
    };
  }
}

export async function reviewModerationReport(params: {
  reportId: string;
  status: ModerationReportStatus;
  reviewNote?: string;
}): Promise<{ ok: boolean; error: string | null }> {
  if (!supabase) {
    return { ok: false, error: 'Supabase bağlantısı henüz yapılandırılmadı.' };
  }

  try {
    const { error } = await supabase.rpc('staff_review_report', {
      p_report_id: params.reportId,
      p_status: params.status,
      p_review_note: params.reviewNote?.trim() || null,
    });

    if (error) {
      logSupabaseError('staff_review_report', error);
      return {
        ok: false,
        error: mapModerationError(error, 'Şikâyet durumu güncellenemedi.'),
      };
    }

    return { ok: true, error: null };
  } catch (err) {
    logSupabaseError('reviewModerationReport exception', err);
    return {
      ok: false,
      error: 'Şikâyet güncellenirken bağlantı hatası oluştu.',
    };
  }
}

export async function fetchStaffChatLogs(params?: {
  search?: string;
  limit?: number;
}): Promise<{ logs: ChatLogEntry[]; error: string | null }> {
  if (!supabase) {
    return { logs: [], error: 'Supabase bağlantısı henüz yapılandırılmadı.' };
  }

  try {
    const { data, error } = await supabase.rpc('staff_list_chat_logs', {
      p_search: params?.search?.trim() || null,
      p_limit: params?.limit ?? 120,
    });

    if (error) {
      logSupabaseError('staff_list_chat_logs', error);
      return {
        logs: [],
        error: mapModerationError(error, 'Sohbet logları yüklenemedi.'),
      };
    }

    const rows = (data as Array<Record<string, unknown>> | null) ?? [];
    const logs: ChatLogEntry[] = rows.map((row) => ({
      messageId: String(row.message_id ?? ''),
      conversationId: String(row.conversation_id ?? ''),
      isGroup: Boolean(row.is_group),
      conversationLabel: String(row.conversation_label ?? 'Sohbet'),
      senderId: typeof row.sender_id === 'string' ? row.sender_id : null,
      senderName: String(row.sender_name ?? 'Kullanıcı'),
      senderUsername: String(row.sender_username ?? ''),
      senderIsVerified: Boolean(row.sender_is_verified),
      body: String(row.body ?? ''),
      messageType: row.message_type === 'image' ? 'image' : 'text',
      hasMedia: Boolean(row.has_media),
      editedAt: typeof row.edited_at === 'string' ? row.edited_at : null,
      deletedAt: typeof row.deleted_at === 'string' ? row.deleted_at : null,
      deletedBy: typeof row.deleted_by === 'string' ? row.deleted_by : null,
      deletedByName:
        typeof row.deleted_by_name === 'string' ? row.deleted_by_name : null,
      createdAt: String(row.created_at ?? ''),
    }));

    return { logs, error: null };
  } catch (err) {
    logSupabaseError('fetchStaffChatLogs exception', err);
    return {
      logs: [],
      error: 'Sohbet logları alınırken bağlantı hatası oluştu.',
    };
  }
}

function mapGroupedConversationRows(
  rows: Array<Record<string, unknown>>
): AdminChatLogConversation[] {
  return rows.map((row) => {
    const rawParticipants = Array.isArray(row.participants)
      ? (row.participants as Array<Record<string, unknown>>)
      : [];

    const participants: AdminChatLogParticipant[] = rawParticipants.map((p) => ({
      id: String(p.id ?? ''),
      displayName: String(p.display_name ?? 'Kullanıcı'),
      username: String(p.username ?? ''),
      avatarUrl: typeof p.avatar_url === 'string' ? p.avatar_url : null,
      isVerified: Boolean(p.is_verified),
      isGroupAdmin: Boolean(p.is_group_admin),
    }));

    return {
      conversationId: String(row.conversation_id ?? ''),
      isGroup: Boolean(row.is_group),
      title: typeof row.title === 'string' ? row.title : null,
      avatarUrl: typeof row.avatar_url === 'string' ? row.avatar_url : null,
      createdBy: typeof row.created_by === 'string' ? row.created_by : null,
      createdAt: String(row.created_at ?? ''),
      updatedAt: String(row.updated_at ?? ''),
      lastMessageText:
        typeof row.last_message_text === 'string'
          ? row.last_message_text
          : null,
      lastMessageAt:
        typeof row.last_message_at === 'string' ? row.last_message_at : null,
      lastMessageSenderName:
        typeof row.last_message_sender_name === 'string'
          ? row.last_message_sender_name
          : null,
      messageCount: Number(row.message_count ?? 0),
      memberCount: Number(row.member_count ?? participants.length),
      participants,
    };
  });
}

async function mapGroupedMessageRowsWithSignedMedia(
  rows: Array<Record<string, unknown>>,
  fallbackConversationId: string,
  logContext: string
): Promise<AdminChatLogMessage[]> {
  const messages: AdminChatLogMessage[] = rows.map((row) => {
    const deletedAt =
      typeof row.deleted_at === 'string' ? row.deleted_at : null;
    const isDeleted = Boolean(deletedAt);

    return {
      messageId: String(row.message_id ?? ''),
      conversationId: String(row.conversation_id ?? fallbackConversationId),
      senderId: typeof row.sender_id === 'string' ? row.sender_id : null,
      senderName: String(row.sender_name ?? 'Kullanıcı'),
      senderUsername: String(row.sender_username ?? ''),
      senderAvatarUrl:
        typeof row.sender_avatar_url === 'string'
          ? row.sender_avatar_url
          : null,
      senderIsVerified: Boolean(row.sender_is_verified),
      body: isDeleted ? '' : String(row.body ?? ''),
      messageType:
        !isDeleted && row.message_type === 'image' ? 'image' : 'text',
      hasMedia: !isDeleted && Boolean(row.has_media),
      mediaPath:
        !isDeleted && typeof row.media_path === 'string'
          ? row.media_path
          : null,
      mediaUrl:
        !isDeleted && typeof row.media_url === 'string'
          ? row.media_url
          : null,
      editedAt:
        !isDeleted && typeof row.edited_at === 'string' ? row.edited_at : null,
      deletedAt,
      deletedBy: typeof row.deleted_by === 'string' ? row.deleted_by : null,
      deletedByName:
        typeof row.deleted_by_name === 'string' ? row.deleted_by_name : null,
      createdAt: String(row.created_at ?? ''),
    };
  });

  if (!supabase) return messages;

  const uniquePaths = Array.from(
    new Set(
      messages
        .filter((msg) => !msg.deletedAt && msg.mediaPath)
        .map((msg) => msg.mediaPath!.trim())
        .filter(Boolean)
    )
  );

  if (uniquePaths.length > 0) {
    try {
      const { data: signedData, error: signedErr } = await supabase.storage
        .from(CHAT_MEDIA_BUCKET)
        .createSignedUrls(uniquePaths, 3600);

      if (!signedErr && signedData) {
        const signedMap = new Map<string, string>();
        for (const item of signedData) {
          if (item.path && item.signedUrl) {
            signedMap.set(item.path, item.signedUrl);
          }
        }
        for (const msg of messages) {
          const p = msg.mediaPath?.trim();
          if (p && signedMap.has(p)) {
            msg.mediaUrl = signedMap.get(p) ?? msg.mediaUrl;
          }
        }
      }
    } catch (mediaErr) {
      logSupabaseError(`${logContext} signedUrls`, mediaErr);
    }
  }

  return messages;
}

export const SPARK_DM_LOG_PREFIX = 'spark_dm:';

export function isSparkDmLogConversationId(
  conversationId: string | null | undefined
): boolean {
  return Boolean(conversationId && conversationId.startsWith(SPARK_DM_LOG_PREFIX));
}

async function getCurrentAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

async function fetchSparkDmLogConversations(params?: {
  search?: string;
  limit?: number;
}): Promise<AdminChatLogConversation[]> {
  const token = await getCurrentAccessToken();
  if (!token) return [];

  try {
    const qs = new URLSearchParams();
    if (params?.search?.trim()) {
      qs.set('search', params.search.trim());
    }
    if (params?.limit) {
      qs.set('limit', String(params.limit));
    }
    const queryString = qs.toString();
    const res = await fetch(
      `/api/staff/chat-logs/spark-dm${queryString ? `?${queryString}` : ''}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );
    if (!res.ok) return [];
    const json = (await res.json()) as {
      conversations?: Array<Record<string, unknown>>;
    };
    const rows = Array.isArray(json.conversations) ? json.conversations : [];
    return mapGroupedConversationRows(rows);
  } catch {
    return [];
  }
}

async function fetchSparkDmLogMessages(params: {
  conversationId: string;
  limit?: number;
}): Promise<{ messages: AdminChatLogMessage[]; error: string | null }> {
  const token = await getCurrentAccessToken();
  if (!token) {
    return {
      messages: [],
      error: 'Oturum doğrulanamadı. Lütfen yeniden giriş yapın.',
    };
  }

  const userId = params.conversationId.slice(SPARK_DM_LOG_PREFIX.length).trim();
  if (!userId) {
    return {
      messages: [],
      error: 'Geçersiz Talko Spark konuşma kimliği.',
    };
  }

  try {
    const qs = new URLSearchParams();
    qs.set('limit', String(params.limit ?? 500));
    const res = await fetch(
      `/api/staff/chat-logs/spark-dm/${encodeURIComponent(userId)}/messages?${qs.toString()}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );
    const json = (await res.json().catch(() => ({}))) as {
      messages?: Array<Record<string, unknown>>;
      error?: string;
    };
    if (!res.ok) {
      return {
        messages: [],
        error: json.error || 'Talko Spark mesajları yüklenemedi.',
      };
    }
    const rows = Array.isArray(json.messages) ? json.messages : [];
    const messages = await mapGroupedMessageRowsWithSignedMedia(
      rows,
      params.conversationId,
      'fetchSparkDmLogMessages'
    );
    return { messages, error: null };
  } catch (err) {
    logSupabaseError('fetchSparkDmLogMessages exception', err);
    return {
      messages: [],
      error: 'Talko Spark mesajları alınırken bağlantı hatası oluştu.',
    };
  }
}

function mergeAndSortChatLogConversations(
  existingConvs: AdminChatLogConversation[],
  sparkConvs: AdminChatLogConversation[],
  limit = 150
): AdminChatLogConversation[] {
  if (sparkConvs.length === 0) return existingConvs;
  const seen = new Set<string>();
  const combined: AdminChatLogConversation[] = [];
  for (const conv of [...existingConvs, ...sparkConvs]) {
    if (!conv.conversationId || seen.has(conv.conversationId)) continue;
    seen.add(conv.conversationId);
    combined.push(conv);
  }
  combined.sort((a, b) => {
    const msA = Date.parse(a.lastMessageAt || a.createdAt || '');
    const msB = Date.parse(b.lastMessageAt || b.createdAt || '');
    return (Number.isFinite(msB) ? msB : 0) - (Number.isFinite(msA) ? msA : 0);
  });
  return combined.slice(0, limit);
}

export async function fetchAdminChatLogConversations(params?: {
  search?: string;
  typeFilter?: AdminChatLogTypeFilter;
  limit?: number;
}): Promise<{ conversations: AdminChatLogConversation[]; error: string | null }> {
  if (!supabase) {
    return {
      conversations: [],
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  const limit = params?.limit ?? 150;
  const typeFilter = params?.typeFilter ?? 'all';
  const includeSparkDm = typeFilter !== 'group';

  try {
    const [rpcRes, sparkConvs] = await Promise.all([
      supabase.rpc('admin_list_chat_log_conversations', {
        p_search: params?.search?.trim() || null,
        p_type: typeFilter,
        p_limit: limit,
      }),
      includeSparkDm
        ? fetchSparkDmLogConversations({ search: params?.search, limit })
        : Promise.resolve([]),
    ]);

    const { data, error } = rpcRes;

    if (error) {
      logSupabaseError('admin_list_chat_log_conversations', error);
      if (isMissingModerationSchemaError(error)) {
        return {
          conversations: [],
          error:
            'Gruplandırılmış sohbet logları RPC fonksiyonu veritabanında bulunamadı. Lütfen supabase/migrations/20261127_admin_grouped_chat_logs.sql dosyasını Supabase SQL Editor üzerinde çalıştırın.',
        };
      }
      return {
        conversations: [],
        error: mapModerationError(error, 'Sohbet listesi yüklenemedi.'),
      };
    }

    const rows = (data as Array<Record<string, unknown>> | null) ?? [];
    const baseConvs = mapGroupedConversationRows(rows);
    return {
      conversations: mergeAndSortChatLogConversations(baseConvs, sparkConvs, limit),
      error: null,
    };
  } catch (err) {
    logSupabaseError('fetchAdminChatLogConversations exception', err);
    return {
      conversations: [],
      error: 'Sohbet listesi alınırken bağlantı hatası oluştu.',
    };
  }
}

export async function fetchAdminConversationMessages(params: {
  conversationId: string;
  limit?: number;
}): Promise<{ messages: AdminChatLogMessage[]; error: string | null }> {
  if (isSparkDmLogConversationId(params.conversationId)) {
    return fetchSparkDmLogMessages(params);
  }

  if (!supabase) {
    return {
      messages: [],
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  try {
    const { data, error } = await supabase.rpc(
      'admin_list_conversation_messages',
      {
        p_conversation_id: params.conversationId,
        p_limit: params.limit ?? 500,
      }
    );

    if (error) {
      logSupabaseError('admin_list_conversation_messages', error);
      if (isMissingModerationSchemaError(error)) {
        return {
          messages: [],
          error:
            'Sohbet mesaj logu RPC fonksiyonu veritabanında bulunamadı. Lütfen supabase/migrations/20261127_admin_grouped_chat_logs.sql dosyasını Supabase SQL Editor üzerinde çalıştırın.',
        };
      }
      return {
        messages: [],
        error: mapModerationError(error, 'Sohbet mesajları yüklenemedi.'),
      };
    }

    const rows = (data as Array<Record<string, unknown>> | null) ?? [];
    const messages = await mapGroupedMessageRowsWithSignedMedia(
      rows,
      params.conversationId,
      'fetchAdminConversationMessages'
    );

    return { messages, error: null };
  } catch (err) {
    logSupabaseError('fetchAdminConversationMessages exception', err);
    return {
      messages: [],
      error: 'Sohbet mesajları alınırken bağlantı hatası oluştu.',
    };
  }
}

export async function fetchStaffChatLogConversations(params?: {
  search?: string;
  typeFilter?: AdminChatLogTypeFilter;
  limit?: number;
}): Promise<{ conversations: AdminChatLogConversation[]; error: string | null }> {
  if (!supabase) {
    return {
      conversations: [],
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  const limit = params?.limit ?? 150;
  const typeFilter = params?.typeFilter ?? 'all';
  const includeSparkDm = typeFilter !== 'group';

  try {
    const [rpcRes, sparkConvs] = await Promise.all([
      supabase.rpc('staff_list_chat_log_conversations', {
        p_search: params?.search?.trim() || null,
        p_type: typeFilter,
        p_limit: limit,
      }),
      includeSparkDm
        ? fetchSparkDmLogConversations({ search: params?.search, limit })
        : Promise.resolve([]),
    ]);

    const { data, error } = rpcRes;

    if (error) {
      logSupabaseError('staff_list_chat_log_conversations', error);
      if (isMissingModerationSchemaError(error)) {
        return {
          conversations: [],
          error:
            'Moderatör sohbet logları RPC fonksiyonu veritabanında bulunamadı. Lütfen supabase/migrations/20261128_moderator_grouped_chat_logs.sql dosyasını Supabase SQL Editor üzerinde çalıştırın.',
        };
      }
      return {
        conversations: [],
        error: mapModerationError(error, 'Sohbet listesi yüklenemedi.'),
      };
    }

    const rows = (data as Array<Record<string, unknown>> | null) ?? [];
    const baseConvs = mapGroupedConversationRows(rows);
    return {
      conversations: mergeAndSortChatLogConversations(baseConvs, sparkConvs, limit),
      error: null,
    };
  } catch (err) {
    logSupabaseError('fetchStaffChatLogConversations exception', err);
    return {
      conversations: [],
      error: 'Sohbet listesi alınırken bağlantı hatası oluştu.',
    };
  }
}

export async function fetchStaffConversationMessages(params: {
  conversationId: string;
  limit?: number;
}): Promise<{ messages: AdminChatLogMessage[]; error: string | null }> {
  if (isSparkDmLogConversationId(params.conversationId)) {
    return fetchSparkDmLogMessages(params);
  }

  if (!supabase) {
    return {
      messages: [],
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  try {
    const { data, error } = await supabase.rpc(
      'staff_list_conversation_messages',
      {
        p_conversation_id: params.conversationId,
        p_limit: params.limit ?? 500,
      }
    );

    if (error) {
      logSupabaseError('staff_list_conversation_messages', error);
      if (isMissingModerationSchemaError(error)) {
        return {
          messages: [],
          error:
            'Moderatör sohbet mesaj logu RPC fonksiyonu veritabanında bulunamadı. Lütfen supabase/migrations/20261128_moderator_grouped_chat_logs.sql dosyasını Supabase SQL Editor üzerinde çalıştırın.',
        };
      }
      return {
        messages: [],
        error: mapModerationError(error, 'Sohbet mesajları yüklenemedi.'),
      };
    }

    const rows = (data as Array<Record<string, unknown>> | null) ?? [];
    const messages = await mapGroupedMessageRowsWithSignedMedia(
      rows,
      params.conversationId,
      'fetchStaffConversationMessages'
    );

    return { messages, error: null };
  } catch (err) {
    logSupabaseError('fetchStaffConversationMessages exception', err);
    return {
      messages: [],
      error: 'Sohbet mesajları alınırken bağlantı hatası oluştu.',
    };
  }
}

export async function fetchStaffAuditLogs(params?: {
  limit?: number;
  eventType?: AuditEventType | null;
}): Promise<{ logs: AuditLogEntry[]; error: string | null }> {
  if (!supabase) {
    return { logs: [], error: 'Supabase bağlantısı henüz yapılandırılmadı.' };
  }

  try {
    const { data, error } = await supabase.rpc('staff_list_audit_logs', {
      p_limit: params?.limit ?? 150,
      p_event_type: params?.eventType ?? null,
    });

    if (error) {
      logSupabaseError('staff_list_audit_logs', error);
      return {
        logs: [],
        error: mapModerationError(error, 'Denetim kayıtları yüklenemedi.'),
      };
    }

    const rows = (data as Array<Record<string, unknown>> | null) ?? [];
    const logs: AuditLogEntry[] = rows.map((row) => ({
      id: String(row.id ?? ''),
      eventType: String(row.event_type ?? 'message_sent') as AuditEventType,
      actorId: typeof row.actor_id === 'string' ? row.actor_id : null,
      actorName: String(row.actor_name ?? 'Sistem'),
      actorUsername: String(row.actor_username ?? ''),
      actorRole:
        row.actor_role === 'admin' || row.actor_role === 'moderator'
          ? row.actor_role
          : 'user',
      targetUserId:
        typeof row.target_user_id === 'string' ? row.target_user_id : null,
      targetName:
        typeof row.target_name === 'string' ? row.target_name : null,
      targetUsername:
        typeof row.target_username === 'string' ? row.target_username : null,
      conversationId:
        typeof row.conversation_id === 'string' ? row.conversation_id : null,
      targetMessageId:
        typeof row.target_message_id === 'string'
          ? row.target_message_id
          : null,
      metadata:
        row.metadata && typeof row.metadata === 'object'
          ? (row.metadata as Record<string, unknown>)
          : {},
      createdAt: String(row.created_at ?? ''),
    }));

    return { logs, error: null };
  } catch (err) {
    logSupabaseError('fetchStaffAuditLogs exception', err);
    return {
      logs: [],
      error: 'Denetim kayıtları alınırken bağlantı hatası oluştu.',
    };
  }
}
