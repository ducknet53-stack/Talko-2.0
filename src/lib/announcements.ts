import type {
  AnnouncementAudienceMode,
  AnnouncementFailureItem,
  AnnouncementProgress,
  AnnouncementRecipientOption,
  AnnouncementSendResult,
} from '../types/talko';
import {
  CHAT_MEDIA_BUCKET,
  mapStorageError,
  validateImageFile,
} from './media';
import { resolveChatMediaSignedUrl } from './messages';
import { logSupabaseError } from './profiles';
import { supabase } from './supabase';

export const OFFICIAL_ACCOUNT_EMAIL = 'talko.helpdesk@outlook.com';
const ANNOUNCEMENT_CHUNK_SIZE = 50;

export function isVerifiedOfficialSession(params: {
  email?: string | null;
  isOfficial?: boolean | null;
}): boolean {
  return Boolean(
    params.isOfficial &&
      (params.email ?? '').trim().toLowerCase() === OFFICIAL_ACCOUNT_EMAIL
  );
}

export function createAnnouncementIdempotencyKey(): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  return `ann-${randomPart}`;
}

function mapAnnouncementRpcError(
  error: { code?: string; message?: string } | null | undefined,
  fallback: string
): string {
  const raw = (error?.message ?? '').trim();
  const lower = raw.toLowerCase();
  if (
    error?.code === '42883' ||
    error?.code === 'PGRST202' ||
    error?.code === '42P01' ||
    lower.includes('does not exist') ||
    lower.includes('could not find the function')
  ) {
    return 'Duyuru sistemi veritabanı fonksiyonları henüz yüklenmemiş. Lütfen güncel supabase/migrations/20261206_official_announcements.sql betiğini Supabase SQL Editor’da çalıştırın.';
  }
  if (
    lower.includes('yalnızca doğrulanmış') ||
    lower.includes('yetki') ||
    error?.code === '42501'
  ) {
    return 'Bu işlem yalnızca doğrulanmış @talko resmî hesabı tarafından yapılabilir.';
  }
  return raw || fallback;
}

export async function fetchAnnouncementRecipients(
  search?: string,
  limit = 500
): Promise<{
  recipients: AnnouncementRecipientOption[];
  totalEligibleCount: number;
  error: string | null;
}> {
  if (!supabase) {
    return {
      recipients: [],
      totalEligibleCount: 0,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  try {
    const { data, error } = await supabase.rpc(
      'official_list_announcement_recipients',
      {
        p_search: search?.trim() || null,
        p_limit: limit,
      }
    );

    if (error) {
      logSupabaseError('official_list_announcement_recipients', error);
      return {
        recipients: [],
        totalEligibleCount: 0,
        error: mapAnnouncementRpcError(
          error,
          'Uygun alıcı listesi yüklenemedi.'
        ),
      };
    }

    const rows = (Array.isArray(data) ? data : []) as Array<{
      id: string;
      username: string;
      display_name: string;
      avatar_url: string | null;
      is_verified: boolean;
      last_seen_at: string | null;
      total_eligible_count: number | string | null;
    }>;

    const totalEligibleCount =
      rows.length > 0 ? Number(rows[0].total_eligible_count ?? rows.length) : 0;

    return {
      recipients: rows.map((row) => ({
        id: row.id,
        username: row.username,
        displayName: row.display_name,
        avatarUrl: row.avatar_url ?? null,
        isVerified: Boolean(row.is_verified),
        lastSeenAt: row.last_seen_at ?? null,
      })),
      totalEligibleCount: Number.isFinite(totalEligibleCount)
        ? totalEligibleCount
        : rows.length,
      error: null,
    };
  } catch (err) {
    logSupabaseError('fetchAnnouncementRecipients exception', err);
    return {
      recipients: [],
      totalEligibleCount: 0,
      error: 'Alıcı listesi alınırken bağlantı hatası oluştu.',
    };
  }
}

export async function countAnnouncementRecipients(params: {
  audienceMode: AnnouncementAudienceMode;
  selectedRecipientIds?: string[];
}): Promise<{ count: number; error: string | null }> {
  if (!supabase) {
    return {
      count: 0,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  try {
    const { data, error } = await supabase.rpc(
      'official_count_announcement_recipients',
      {
        p_audience_mode: params.audienceMode,
        p_selected_recipient_ids:
          params.audienceMode === 'selected'
            ? (params.selectedRecipientIds ?? [])
            : null,
      }
    );

    if (error) {
      logSupabaseError('official_count_announcement_recipients', error);
      return {
        count: 0,
        error: mapAnnouncementRpcError(error, 'Alıcı sayısı hesaplanamadı.'),
      };
    }

    const numeric = Number(data ?? 0);
    return {
      count: Number.isFinite(numeric) ? numeric : 0,
      error: null,
    };
  } catch (err) {
    logSupabaseError('countAnnouncementRecipients exception', err);
    return {
      count: 0,
      error: 'Alıcı sayısı hesaplanırken bağlantı hatası oluştu.',
    };
  }
}

export async function uploadAnnouncementImage(params: {
  officialUserId: string;
  file: File;
}): Promise<{
  mediaPath: string | null;
  mediaMime: string | null;
  mediaSize: number | null;
  signedUrl: string | null;
  error: string | null;
}> {
  if (!supabase) {
    return {
      mediaPath: null,
      mediaMime: null,
      mediaSize: null,
      signedUrl: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  const validation = validateImageFile(params.file);
  if (!validation.valid || !validation.mimeType || !validation.extension) {
    return {
      mediaPath: null,
      mediaMime: null,
      mediaSize: null,
      signedUrl: null,
      error: validation.error ?? 'Görsel dosyası doğrulanamadı.',
    };
  }

  const uniqueToken =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const objectPath = `announcements/${params.officialUserId}/${uniqueToken}.${validation.extension}`;

  try {
    const { error: uploadError } = await supabase.storage
      .from(CHAT_MEDIA_BUCKET)
      .upload(objectPath, params.file, {
        cacheControl: '3600',
        contentType: validation.mimeType,
        upsert: false,
      });

    if (uploadError) {
      logSupabaseError('uploadAnnouncementImage storage', uploadError);
      return {
        mediaPath: null,
        mediaMime: null,
        mediaSize: null,
        signedUrl: null,
        error: mapStorageError(uploadError, 'Duyuru görseli yüklenemedi.'),
      };
    }

    const signedUrl = await resolveChatMediaSignedUrl(objectPath);

    return {
      mediaPath: objectPath,
      mediaMime: validation.mimeType,
      mediaSize: params.file.size,
      signedUrl,
      error: null,
    };
  } catch (err) {
    logSupabaseError('uploadAnnouncementImage exception', err);
    return {
      mediaPath: null,
      mediaMime: null,
      mediaSize: null,
      signedUrl: null,
      error: 'Duyuru görseli yüklenirken bağlantı hatası oluştu.',
    };
  }
}

export async function removeAnnouncementImage(
  mediaPath: string | null | undefined
): Promise<void> {
  if (!supabase || !mediaPath || !mediaPath.startsWith('announcements/')) {
    return;
  }
  try {
    await supabase.storage.from(CHAT_MEDIA_BUCKET).remove([mediaPath]);
  } catch (err) {
    logSupabaseError('removeAnnouncementImage cleanup', err);
  }
}

export async function sendOfficialAnnouncementBroadcast(params: {
  idempotencyKey: string;
  audienceMode: AnnouncementAudienceMode;
  selectedRecipientIds?: string[];
  body: string;
  mediaPath?: string | null;
  mediaMime?: string | null;
  mediaSize?: number | null;
  onProgress?: (progress: AnnouncementProgress) => void;
}): Promise<{ result: AnnouncementSendResult | null; error: string | null }> {
  if (!supabase) {
    return {
      result: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  const trimmedBody = params.body.trim();
  const hasMedia = Boolean(params.mediaPath);
  const messageType = hasMedia ? 'image' : 'text';

  if (!hasMedia && !trimmedBody) {
    return {
      result: null,
      error: 'Duyuru metni yazın veya bir görsel ekleyin.',
    };
  }

  if (trimmedBody.length > 4000) {
    return {
      result: null,
      error: 'Duyuru metni en fazla 4000 karakter olabilir.',
    };
  }

  try {
    const { data: prepData, error: prepError } = await supabase.rpc(
      'official_prepare_announcement',
      {
        p_idempotency_key: params.idempotencyKey,
        p_audience_mode: params.audienceMode,
        p_selected_recipient_ids:
          params.audienceMode === 'selected'
            ? (params.selectedRecipientIds ?? [])
            : null,
        p_body: trimmedBody,
        p_message_type: messageType,
        p_media_path: params.mediaPath ?? null,
        p_media_mime: params.mediaMime ?? null,
        p_media_size: params.mediaSize ?? null,
      }
    );

    if (prepError) {
      logSupabaseError('official_prepare_announcement', prepError);
      return {
        result: null,
        error: mapAnnouncementRpcError(
          prepError,
          'Duyuru gönderimi başlatılamadı.'
        ),
      };
    }

    const prep = prepData as {
      announcement_id: string;
      already_existed: boolean;
      already_completed: boolean;
      status: AnnouncementSendResult['status'];
      total_recipients: number;
      sent_count: number;
      failed_count: number;
      recipient_ids: string[];
    };

    const recipientIds = Array.isArray(prep.recipient_ids)
      ? prep.recipient_ids
      : [];
    const totalRecipients = Number(prep.total_recipients ?? recipientIds.length);
    let totalSent = Number(prep.sent_count ?? 0);
    let totalFailed = Number(prep.failed_count ?? 0);
    let finalStatus = prep.status;
    const allFailures: AnnouncementFailureItem[] = [];

    params.onProgress?.({
      sentCount: totalSent,
      failedCount: totalFailed,
      totalRecipients,
    });

    if (prep.already_completed || recipientIds.length === 0) {
      return {
        result: {
          announcementId: prep.announcement_id,
          alreadyCompleted: true,
          totalRecipients,
          sentCount: totalSent,
          failedCount: totalFailed,
          status: finalStatus,
          failures: [],
        },
        error: null,
      };
    }

    for (
      let offset = 0;
      offset < recipientIds.length;
      offset += ANNOUNCEMENT_CHUNK_SIZE
    ) {
      const chunk = recipientIds.slice(offset, offset + ANNOUNCEMENT_CHUNK_SIZE);
      const { data: chunkData, error: chunkError } = await supabase.rpc(
        'official_send_announcement_chunk',
        {
          p_announcement_id: prep.announcement_id,
          p_recipient_ids: chunk,
        }
      );

      if (chunkError) {
        logSupabaseError('official_send_announcement_chunk', chunkError);
        const mapped = mapAnnouncementRpcError(
          chunkError,
          'Duyuru parçası gönderilirken hata oluştu.'
        );
        return {
          result: {
            announcementId: prep.announcement_id,
            alreadyCompleted: false,
            totalRecipients,
            sentCount: totalSent,
            failedCount: totalFailed,
            status: 'partial_failed',
            failures: allFailures,
          },
          error: mapped,
        };
      }

      const chunkResult = chunkData as {
        total_sent: number;
        total_failed: number;
        status: AnnouncementSendResult['status'];
        failures?: Array<{
          recipient_id?: string;
          username?: string;
          display_name?: string;
          error?: string;
        }>;
      };

      totalSent = Number(chunkResult.total_sent ?? totalSent);
      totalFailed = Number(chunkResult.total_failed ?? totalFailed);
      finalStatus = chunkResult.status ?? finalStatus;

      if (Array.isArray(chunkResult.failures)) {
        for (const f of chunkResult.failures) {
          allFailures.push({
            recipientId: f.recipient_id ?? '',
            username: f.username ?? '',
            displayName: f.display_name || 'Kullanıcı',
            error: f.error || 'Teslimat başarısız.',
          });
        }
      }

      params.onProgress?.({
        sentCount: totalSent,
        failedCount: totalFailed,
        totalRecipients,
      });
    }

    return {
      result: {
        announcementId: prep.announcement_id,
        alreadyCompleted: false,
        totalRecipients,
        sentCount: totalSent,
        failedCount: totalFailed,
        status: finalStatus,
        failures: allFailures,
      },
      error: null,
    };
  } catch (err) {
    logSupabaseError('sendOfficialAnnouncementBroadcast exception', err);
    return {
      result: null,
      error: 'Duyuru gönderilirken bağlantı hatası oluştu.',
    };
  }
}
