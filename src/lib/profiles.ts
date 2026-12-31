import type { ProfileRecord, UserDirectoryItem } from '../types/talko';
import {
  AVATARS_BUCKET,
  extractStorageObjectPath,
  mapStorageError,
  validateImageFile,
} from './media';
import {
  getSupabasePublishableKey,
  supabase,
  supabaseConfigStatus,
} from './supabase';

export const USERNAME_REGEX = /^[a-zA-Z0-9_.]{3,24}$/;

export function validateUsername(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length < 3 || trimmed.length > 24) {
    return 'Kullanıcı adı 3 ile 24 karakter arasında olmalıdır.';
  }
  if (!USERNAME_REGEX.test(trimmed)) {
    return 'Kullanıcı adı yalnızca harf, rakam, nokta (.) ve alt çizgi (_) içerebilir.';
  }
  return null;
}

export function validateDisplayName(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length < 1 || trimmed.length > 40) {
    return 'Görünen ad 1 ile 40 karakter arasında olmalıdır.';
  }
  return null;
}

export type AuthErrorInput =
  | string
  | {
      message?: string;
      code?: string;
      status?: number;
      name?: string;
    };

export function logSupabaseError(context: string, err: unknown): void {
  const timestamp = new Date().toISOString();
  if (err && typeof err === 'object') {
    const e = err as Record<string, unknown>;
    console.error(`[Talko Auth / ${context}]`, {
      timestamp,
      code: e.code ?? null,
      status: e.status ?? null,
      name: e.name ?? null,
      message: e.message ?? String(err),
      details: e.details ?? undefined,
      hint: e.hint ?? undefined,
      cause: e.cause ?? undefined,
    });
    return;
  }
  console.error(`[Talko Auth / ${context}]`, { timestamp, error: err });
}

export function mapAuthError(errorInput: AuthErrorInput): string {
  const code = (
    typeof errorInput === 'string' ? '' : (errorInput.code ?? '')
  )
    .trim()
    .toLowerCase();
  const status =
    typeof errorInput === 'string' ? undefined : errorInput.status;
  const message = (
    typeof errorInput === 'string' ? errorInput : (errorInput.message ?? '')
  ).trim();
  const lower = message.toLowerCase();

  if (
    code === 'invalid_credentials' ||
    lower.includes('invalid login credentials')
  ) {
    return 'E-posta adresi veya şifre hatalı.';
  }

  if (
    code === 'email_not_confirmed' ||
    lower.includes('email not confirmed')
  ) {
    return 'E-posta doğrulaması bekleniyor. Giriş yapmadan önce e-posta kutunuzdaki doğrulama bağlantısını onaylayın.';
  }

  if (
    code === 'user_already_exists' ||
    code === 'email_exists' ||
    lower.includes('user already registered') ||
    lower.includes('already been registered')
  ) {
    return 'Bu e-posta adresiyle kayıtlı bir hesap zaten var.';
  }

  if (
    code === 'email_address_invalid' ||
    lower.includes('unable to validate email address') ||
    lower.includes('invalid email') ||
    (lower.includes('email address') && lower.includes('invalid'))
  ) {
    return 'E-posta adresi geçersiz kabul edildi. Lütfen geçerli bir e-posta adresi girin.';
  }

  if (
    code === 'weak_password' ||
    lower.includes('password should be at least') ||
    lower.includes('password should contain')
  ) {
    if (lower.includes('password should contain')) {
      return 'Şifre güvenlik kurallarını karşılamıyor (büyük/küçük harf, rakam veya sembol gerekebilir).';
    }
    return 'Şifre en az 6 karakter uzunluğunda olmalıdır.';
  }

  if (
    code === 'over_email_send_rate_limit' ||
    lower.includes('email rate limit')
  ) {
    return 'E-posta gönderim limiti aşıldı. Supabase varsayılan e-posta servisi saatte çok sınırlı doğrulama postası gönderdiği için kayıt işlemi engellendi; lütfen biraz bekleyin veya Supabase Authentication → Sign In / Providers → Email ayarından "Confirm email" seçeneğini kapatıp tekrar deneyin.';
  }

  if (
    code === 'over_request_rate_limit' ||
    status === 429 ||
    lower.includes('rate limit') ||
    lower.includes('too many requests') ||
    lower.includes('only request this after')
  ) {
    return 'Çok fazla deneme yapıldı. Lütfen biraz bekleyip tekrar deneyin.';
  }

  if (
    code === 'signup_disabled' ||
    code === 'email_provider_disabled' ||
    lower.includes('signups not allowed') ||
    lower.includes('email signups are disabled')
  ) {
    return 'Bu Supabase projesinde yeni e-posta kayıtları şu anda kapalı.';
  }

  if (lower.includes('error sending confirmation email')) {
    return 'Doğrulama e-postası gönderilemedi. Supabase e-posta (SMTP) ayarlarını veya gönderim limitini kontrol edin.';
  }

  if (lower.includes('database error saving new user')) {
    return 'Profil veritabanında oluşturulamadı: kullanıcı adı zaten alınmış olabilir veya Supabase SQL kurulumu (profiles / handle_new_user) eksik/hatalı olabilir.';
  }

  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('load failed')
  ) {
    return 'Sunucuya bağlanılamadı. İnternet bağlantınızı kontrol edin.';
  }

  const detail = [code ? `[${code}]` : '', message].filter(Boolean).join(' ');
  return detail
    ? `İşlem tamamlanamadı: ${detail}`
    : 'İşlem sırasında beklenmeyen bir hata oluştu.';
}

const LEGACY_PROFILE_SELECT_FIELDS: string =
  'id, username, display_name, about, avatar_url, last_seen_at, created_at, updated_at';

const BASE_PROFILE_SELECT_FIELDS: string =
  'id, username, display_name, about, avatar_url, role, is_verified, is_official, account_type, last_seen_at, created_at, updated_at';

const PROFILE_SELECT_FIELDS: string =
  `${BASE_PROFILE_SELECT_FIELDS}, equipped_avatar_frame, equipped_profile_badge, equipped_avatar_effect, equipped_profile_theme`;

const LEGACY_DIRECTORY_SELECT_FIELDS: string =
  'id, username, display_name, about, avatar_url, last_seen_at, created_at';

const BASE_DIRECTORY_SELECT_FIELDS: string =
  'id, username, display_name, about, avatar_url, role, is_verified, is_official, account_type, last_seen_at, created_at';

const DIRECTORY_SELECT_FIELDS: string =
  `${BASE_DIRECTORY_SELECT_FIELDS}, equipped_avatar_frame, equipped_profile_badge, equipped_avatar_effect, equipped_profile_theme`;

function isMissingCosmeticColumnError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  const msg = (error.message ?? '').toLowerCase();
  return (
    msg.includes('equipped_avatar_frame') ||
    msg.includes('equipped_profile_badge') ||
    msg.includes('equipped_avatar_effect') ||
    msg.includes('equipped_profile_theme')
  );
}

function isMissingProfileColumnError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  const msg = (error.message ?? '').toLowerCase();
  return (
    error.code === '42703' ||
    msg.includes('is_verified') ||
    msg.includes('is_official') ||
    msg.includes('account_type') ||
    msg.includes('column profiles.role') ||
    isMissingCosmeticColumnError(error)
  );
}

export function mapProfileToDirectoryItem(
  profile: ProfileRecord
): UserDirectoryItem {
  const isOfficial =
    Boolean(profile.is_official) || profile.account_type === 'official';
  return {
    id: profile.id,
    displayName: profile.display_name,
    username: profile.username,
    avatarUrl: profile.avatar_url,
    about: profile.about,
    role:
      profile.role === 'admin' || profile.role === 'moderator'
        ? profile.role
        : 'user',
    isVerified: Boolean(profile.is_verified),
    isOfficial,
    accountType: isOfficial ? 'official' : 'standard',
    equippedAvatarFrame: profile.equipped_avatar_frame ?? null,
    equippedProfileBadge: profile.equipped_profile_badge ?? null,
    equippedAvatarEffect: profile.equipped_avatar_effect ?? null,
    equippedProfileTheme: profile.equipped_profile_theme ?? null,
    createdAt: profile.created_at ?? null,
    lastSeenAt: profile.last_seen_at ?? null,
  };
}

export type UsernameAvailabilityStatus =
  | 'available'
  | 'taken'
  | 'invalid'
  | 'error';

export async function checkUsernameAvailability(candidate: string): Promise<{
  available: boolean;
  status: UsernameAvailabilityStatus;
  error: string | null;
  rpcMissing?: boolean;
}> {
  if (!supabase) {
    return {
      available: false,
      status: 'error',
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  const trimmed = candidate.trim();
  const formatError = validateUsername(trimmed);
  if (formatError) {
    return { available: false, status: 'invalid', error: formatError };
  }

  try {
    const { data, error } = await supabase.rpc('is_username_available', {
      candidate: trimmed,
    });

    if (error) {
      logSupabaseError('is_username_available', error);
      const msg = (error.message ?? '').toLowerCase();
      const rpcMissing =
        error.code === '42883' ||
        error.code === 'PGRST202' ||
        msg.includes('could not find the function') ||
        msg.includes('does not exist');
      return {
        available: false,
        status: 'error',
        error: 'Kullanıcı adı şu anda kontrol edilemedi.',
        rpcMissing,
      };
    }

    if (data === false) {
      return {
        available: false,
        status: 'taken',
        error: 'Bu kullanıcı adı kullanılıyor',
      };
    }

    return { available: true, status: 'available', error: null };
  } catch (err) {
    logSupabaseError('is_username_available exception', err);
    return {
      available: false,
      status: 'error',
      error: 'Kullanıcı adı kontrolü sırasında bağlantı hatası oluştu.',
    };
  }
}

export async function fetchOwnProfile(userId: string): Promise<{
  profile: ProfileRecord | null;
  error: string | null;
}> {
  if (!supabase) {
    return {
      profile: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  try {
    let result = await supabase
      .from('profiles')
      .select(PROFILE_SELECT_FIELDS)
      .eq('id', userId)
      .maybeSingle();

    if (result.error && isMissingProfileColumnError(result.error)) {
      result = await supabase
        .from('profiles')
        .select(
          isMissingCosmeticColumnError(result.error)
            ? BASE_PROFILE_SELECT_FIELDS
            : LEGACY_PROFILE_SELECT_FIELDS
        )
        .eq('id', userId)
        .maybeSingle();
      if (result.error && isMissingProfileColumnError(result.error)) {
        result = await supabase
          .from('profiles')
          .select(LEGACY_PROFILE_SELECT_FIELDS)
          .eq('id', userId)
          .maybeSingle();
      }
    }

    const { data, error } = result;

    if (error) {
      logSupabaseError('fetchOwnProfile', error);
      if (error.code === '42P01' || error.message.includes('does not exist')) {
        return {
          profile: null,
          error: 'Veritabanında profiles tablosu henüz oluşturulmamış.',
        };
      }
      return {
        profile: null,
        error: `Profil bilgileri alınamadı (${error.code || error.message}).`,
      };
    }

    return { profile: data as unknown as ProfileRecord | null, error: null };
  } catch (err) {
    logSupabaseError('fetchOwnProfile exception', err);
    return {
      profile: null,
      error: 'Profil bilgileri yüklenirken bağlantı hatası oluştu.',
    };
  }
}

export async function upsertOwnProfile(input: {
  id: string;
  username: string;
  display_name: string;
  about: string;
}): Promise<{ profile: ProfileRecord | null; error: string | null }> {
  if (!supabase) {
    return {
      profile: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  const usernameError = validateUsername(input.username);
  if (usernameError) {
    return { profile: null, error: usernameError };
  }

  const displayNameError = validateDisplayName(input.display_name);
  if (displayNameError) {
    return { profile: null, error: displayNameError };
  }

  const trimmedAbout = input.about.trim().slice(0, 160);

  try {
    const updatePayload = {
      username: input.username.trim(),
      display_name: input.display_name.trim(),
      about: trimmedAbout,
    };

    let result = await supabase
      .from('profiles')
      .update(updatePayload)
      .eq('id', input.id)
      .select(PROFILE_SELECT_FIELDS)
      .maybeSingle();

    if (result.error && isMissingProfileColumnError(result.error)) {
      result = await supabase
        .from('profiles')
        .update(updatePayload)
        .eq('id', input.id)
        .select(
          isMissingCosmeticColumnError(result.error)
            ? BASE_PROFILE_SELECT_FIELDS
            : LEGACY_PROFILE_SELECT_FIELDS
        )
        .maybeSingle();
      if (result.error && isMissingProfileColumnError(result.error)) {
        result = await supabase
          .from('profiles')
          .update(updatePayload)
          .eq('id', input.id)
          .select(LEGACY_PROFILE_SELECT_FIELDS)
          .maybeSingle();
      }
    }

    if (!result.error && !result.data) {
      const insertPayload = {
        id: input.id,
        ...updatePayload,
      };
      result = await supabase
        .from('profiles')
        .insert(insertPayload)
        .select(PROFILE_SELECT_FIELDS)
        .single();

      if (result.error && isMissingProfileColumnError(result.error)) {
        result = await supabase
          .from('profiles')
          .insert(insertPayload)
          .select(LEGACY_PROFILE_SELECT_FIELDS)
          .single();
      }
    }

    const { data, error } = result;

    if (error) {
      logSupabaseError('upsertOwnProfile', error);
      if (
        error.code === '23505' ||
        error.message.toLowerCase().includes('unique')
      ) {
        return {
          profile: null,
          error: 'Bu kullanıcı adı başka bir hesap tarafından kullanılıyor.',
        };
      }
      if (error.code === '42P01') {
        return {
          profile: null,
          error: 'Veritabanında profiles tablosu bulunamadı.',
        };
      }
      return {
        profile: null,
        error: `Profil kaydedilemedi: ${error.code ? `[${error.code}] ` : ''}${error.message}`,
      };
    }

    return { profile: data as unknown as ProfileRecord, error: null };
  } catch (err) {
    logSupabaseError('upsertOwnProfile exception', err);
    return {
      profile: null,
      error: 'Profil kaydedilirken bağlantı hatası oluştu.',
    };
  }
}

export async function fetchDirectoryProfiles(
  currentUserId: string
): Promise<{ users: UserDirectoryItem[]; error: string | null }> {
  if (!supabase) {
    return {
      users: [],
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  try {
    const rpcRes = await supabase.rpc('list_directory_profiles');
    if (!rpcRes.error) {
      const mapped =
        (rpcRes.data as ProfileRecord[] | null)?.map(
          mapProfileToDirectoryItem
        ) ?? [];
      return { users: mapped, error: null };
    }

    const rpcErrMsg = (rpcRes.error.message ?? '').toLowerCase();
    const isMissingRpc =
      rpcRes.error.code === '42883' ||
      rpcRes.error.code === 'PGRST202' ||
      rpcErrMsg.includes('could not find the function') ||
      rpcErrMsg.includes('does not exist');

    if (!isMissingRpc) {
      logSupabaseError('fetchDirectoryProfiles rpc', rpcRes.error);
      return {
        users: [],
        error: 'Kullanıcı listesi yüklenemedi.',
      };
    }

    let result = await supabase
      .from('profiles')
      .select(DIRECTORY_SELECT_FIELDS)
      .neq('id', currentUserId)
      .order('display_name', { ascending: true })
      .limit(100);

    if (result.error && isMissingProfileColumnError(result.error)) {
      result = await supabase
        .from('profiles')
        .select(
          isMissingCosmeticColumnError(result.error)
            ? BASE_DIRECTORY_SELECT_FIELDS
            : LEGACY_DIRECTORY_SELECT_FIELDS
        )
        .neq('id', currentUserId)
        .order('display_name', { ascending: true })
        .limit(100);
      if (result.error && isMissingProfileColumnError(result.error)) {
        result = await supabase
          .from('profiles')
          .select(LEGACY_DIRECTORY_SELECT_FIELDS)
          .neq('id', currentUserId)
          .order('display_name', { ascending: true })
          .limit(100);
      }
    }

    const { data, error } = result;

    if (error) {
      logSupabaseError('fetchDirectoryProfiles', error);
      return {
        users: [],
        error: 'Kullanıcı listesi yüklenemedi.',
      };
    }

    const mapped =
      (data as unknown as ProfileRecord[] | null)?.map(
        mapProfileToDirectoryItem
      ) ?? [];
    return { users: mapped, error: null };
  } catch (err) {
    logSupabaseError('fetchDirectoryProfiles exception', err);
    return {
      users: [],
      error: 'Kullanıcı listesi alınırken bağlantı hatası oluştu.',
    };
  }
}

export interface ProfileAvailability {
  exists: boolean;
  isBanned: boolean;
  isDeleted: boolean;
  checked: boolean;
}

function isMissingFunctionError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  const msg = (error.message ?? '').toLowerCase();
  return (
    error.code === '42883' ||
    error.code === 'PGRST202' ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist')
  );
}

async function getCurrentAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  try {
    const { data } = await supabase.auth.getSession();
    return data?.session?.access_token ?? null;
  } catch {
    return null;
  }
}

export async function fetchProfileAvailability(
  profileId: string
): Promise<ProfileAvailability> {
  if (!supabase || !profileId) {
    return {
      exists: false,
      isBanned: false,
      isDeleted: false,
      checked: false,
    };
  }

  try {
    const rpcRes = await supabase.rpc('get_profile_card_status', {
      p_profile_id: profileId,
    });

    if (!rpcRes.error) {
      const rawRow = (
        Array.isArray(rpcRes.data) ? rpcRes.data[0] : rpcRes.data
      ) as
        | {
            profile_exists?: boolean;
            is_banned?: boolean;
            is_deleted?: boolean;
          }
        | null
        | undefined;
      if (rawRow) {
        const isDeleted = Boolean(rawRow.is_deleted || !rawRow.profile_exists);
        return {
          exists: Boolean(rawRow.profile_exists && !isDeleted),
          isBanned: Boolean(rawRow.is_banned),
          isDeleted,
          checked: true,
        };
      }
    } else if (!isMissingFunctionError(rpcRes.error)) {
      logSupabaseError('get_profile_card_status', rpcRes.error);
    }
  } catch (err) {
    logSupabaseError('get_profile_card_status exception', err);
  }

  const token = await getCurrentAccessToken();
  if (!token) {
    return {
      exists: true,
      isBanned: false,
      isDeleted: false,
      checked: false,
    };
  }

  try {
    const res = await fetch(
      `/api/profiles/${encodeURIComponent(profileId)}/status`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );
    if (!res.ok) {
      return {
        exists: true,
        isBanned: false,
        isDeleted: false,
        checked: false,
      };
    }
    const payload = (await res.json()) as {
      exists?: boolean;
      isBanned?: boolean;
      isDeleted?: boolean;
    };
    const isDeleted = Boolean(payload.isDeleted || payload.exists === false);
    return {
      exists: !isDeleted,
      isBanned: Boolean(payload.isBanned),
      isDeleted,
      checked: true,
    };
  } catch {
    return {
      exists: true,
      isBanned: false,
      isDeleted: false,
      checked: false,
    };
  }
}

export async function fetchGroupMemberStatuses(
  conversationId: string
): Promise<Record<string, { isBanned: boolean; isDeleted: boolean }>> {
  if (!supabase || !conversationId) return {};
  const token = await getCurrentAccessToken();
  if (!token) return {};

  try {
    const res = await fetch('/api/profiles/status-batch', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ conversationId }),
    });
    if (!res.ok) return {};
    const payload = (await res.json()) as {
      statuses?: Record<string, { isBanned?: boolean; isDeleted?: boolean }>;
    };
    const result: Record<string, { isBanned: boolean; isDeleted: boolean }> =
      {};
    if (payload?.statuses && typeof payload.statuses === 'object') {
      for (const [id, st] of Object.entries(payload.statuses)) {
        result[id] = {
          isBanned: Boolean(st?.isBanned),
          isDeleted: Boolean(st?.isDeleted),
        };
      }
    }
    return result;
  } catch {
    return {};
  }
}

export async function fetchProfileById(profileId: string): Promise<{
  user: UserDirectoryItem | null;
  error: string | null;
  isBanned?: boolean;
  isDeleted?: boolean;
}> {
  if (!supabase) {
    return {
      user: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  try {
    const runProfileQuery = async () => {
      let result = await supabase!
        .from('profiles')
        .select(DIRECTORY_SELECT_FIELDS)
        .eq('id', profileId)
        .maybeSingle();

      if (result.error && isMissingProfileColumnError(result.error)) {
        result = await supabase!
          .from('profiles')
          .select(
            isMissingCosmeticColumnError(result.error)
              ? BASE_DIRECTORY_SELECT_FIELDS
              : LEGACY_DIRECTORY_SELECT_FIELDS
          )
          .eq('id', profileId)
          .maybeSingle();
        if (result.error && isMissingProfileColumnError(result.error)) {
          result = await supabase!
            .from('profiles')
            .select(LEGACY_DIRECTORY_SELECT_FIELDS)
            .eq('id', profileId)
            .maybeSingle();
        }
      }
      return result;
    };

    const [profileResult, availability] = await Promise.all([
      runProfileQuery(),
      fetchProfileAvailability(profileId),
    ]);

    const { data, error } = profileResult;

    if (availability.checked && availability.isDeleted) {
      return {
        user: null,
        error: 'Kullanıcı profili bulunamadı.',
        isBanned: availability.isBanned,
        isDeleted: true,
      };
    }

    if (error) {
      logSupabaseError('fetchProfileById', error);
      return {
        user: null,
        error: 'Profil bilgileri alınamadı.',
        isBanned: availability.checked ? availability.isBanned : undefined,
        isDeleted: availability.checked ? availability.isDeleted : undefined,
      };
    }

    if (!data) {
      return {
        user: null,
        error: 'Kullanıcı profili bulunamadı.',
        isBanned: availability.checked ? availability.isBanned : false,
        isDeleted: true,
      };
    }

    const mapped = mapProfileToDirectoryItem(data as unknown as ProfileRecord);
    if (availability.checked) {
      mapped.isBanned = availability.isBanned;
      mapped.isDeleted = availability.isDeleted;
    }

    return {
      user: mapped,
      error: null,
      isBanned: availability.checked ? availability.isBanned : false,
      isDeleted: availability.checked ? availability.isDeleted : false,
    };
  } catch (err) {
    logSupabaseError('fetchProfileById exception', err);
    return {
      user: null,
      error: 'Profil bilgileri yüklenirken bağlantı hatası oluştu.',
    };
  }
}

async function cleanupStaleAvatarFiles(
  userId: string,
  keepObjectPath?: string | null
): Promise<void> {
  if (!supabase) return;
  try {
    const { data: listed, error: listError } = await supabase.storage
      .from(AVATARS_BUCKET)
      .list(userId, { limit: 100 });

    if (listError) {
      logSupabaseError('cleanupStaleAvatarFiles list', listError);
      return;
    }

    const targets = (listed ?? [])
      .filter(
        (item) =>
          item.name &&
          item.name !== '.emptyFolderPlaceholder' &&
          !item.name.startsWith('group-')
      )
      .map((item) => `${userId}/${item.name}`)
      .filter((fullPath) => !keepObjectPath || fullPath !== keepObjectPath);

    if (targets.length === 0) return;

    const { error: removeError } = await supabase.storage
      .from(AVATARS_BUCKET)
      .remove(targets);

    if (removeError) {
      logSupabaseError('cleanupStaleAvatarFiles remove', removeError);
    }
  } catch (err) {
    logSupabaseError('cleanupStaleAvatarFiles exception', err);
  }
}

export async function uploadOwnAvatar(
  userId: string,
  file: File,
  previousAvatarUrl?: string | null
): Promise<{ profile: ProfileRecord | null; error: string | null }> {
  if (!supabase) {
    return {
      profile: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  const validation = validateImageFile(file);
  if (!validation.valid || !validation.mimeType || !validation.extension) {
    return {
      profile: null,
      error: validation.error || 'Geçersiz görsel dosyası.',
    };
  }

  const randomSuffix = Math.random().toString(36).slice(2, 8);
  const objectPath = `${userId}/avatar-${Date.now()}-${randomSuffix}.${validation.extension}`;

  try {
    const { error: uploadError } = await supabase.storage
      .from(AVATARS_BUCKET)
      .upload(objectPath, file, {
        contentType: validation.mimeType,
        cacheControl: '3600',
        upsert: false,
      });

    if (uploadError) {
      logSupabaseError('uploadOwnAvatar storage', uploadError);
      return {
        profile: null,
        error: mapStorageError(
          uploadError,
          'Profil fotoğrafı yüklenemedi.'
        ),
      };
    }

    const { data: urlData } = supabase.storage
      .from(AVATARS_BUCKET)
      .getPublicUrl(objectPath);

    const publicUrl = urlData.publicUrl;

    let updateResult = await supabase
      .from('profiles')
      .update({ avatar_url: publicUrl })
      .eq('id', userId)
      .select(PROFILE_SELECT_FIELDS)
      .single();

    if (updateResult.error && isMissingProfileColumnError(updateResult.error)) {
      updateResult = await supabase
        .from('profiles')
        .update({ avatar_url: publicUrl })
        .eq('id', userId)
        .select(LEGACY_PROFILE_SELECT_FIELDS)
        .single();
    }

    const { data: updatedProfile, error: updateError } = updateResult;

    if (updateError) {
      logSupabaseError('uploadOwnAvatar profile update', updateError);
      // Rollback uploaded file to prevent orphaned storage objects
      await supabase.storage.from(AVATARS_BUCKET).remove([objectPath]);
      return {
        profile: null,
        error: 'Profil fotoğrafı kaydedilirken veritabanı hatası oluştu.',
      };
    }

    // Clean up older avatar files in Storage
    const previousPath = extractStorageObjectPath(
      previousAvatarUrl,
      AVATARS_BUCKET
    );
    if (previousPath && previousPath !== objectPath) {
      await supabase.storage.from(AVATARS_BUCKET).remove([previousPath]);
    }
    await cleanupStaleAvatarFiles(userId, objectPath);

    return { profile: updatedProfile as unknown as ProfileRecord, error: null };
  } catch (err) {
    logSupabaseError('uploadOwnAvatar exception', err);
    return {
      profile: null,
      error: 'Profil fotoğrafı yüklenirken bağlantı hatası oluştu.',
    };
  }
}

export async function removeOwnAvatar(
  userId: string,
  previousAvatarUrl?: string | null
): Promise<{ profile: ProfileRecord | null; error: string | null }> {
  if (!supabase) {
    return {
      profile: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  try {
    let updateResult = await supabase
      .from('profiles')
      .update({ avatar_url: null })
      .eq('id', userId)
      .select(PROFILE_SELECT_FIELDS)
      .single();

    if (updateResult.error && isMissingProfileColumnError(updateResult.error)) {
      updateResult = await supabase
        .from('profiles')
        .update({ avatar_url: null })
        .eq('id', userId)
        .select(LEGACY_PROFILE_SELECT_FIELDS)
        .single();
    }

    const { data: updatedProfile, error: updateError } = updateResult;

    if (updateError) {
      logSupabaseError('removeOwnAvatar profile update', updateError);
      return {
        profile: null,
        error: 'Profil fotoğrafı kaldırılamadı.',
      };
    }

    const previousPath = extractStorageObjectPath(
      previousAvatarUrl,
      AVATARS_BUCKET
    );
    if (previousPath) {
      await supabase.storage.from(AVATARS_BUCKET).remove([previousPath]);
    }
    await cleanupStaleAvatarFiles(userId, null);

    return { profile: updatedProfile as unknown as ProfileRecord, error: null };
  } catch (err) {
    logSupabaseError('removeOwnAvatar exception', err);
    return {
      profile: null,
      error: 'Profil fotoğrafı kaldırılırken bağlantı hatası oluştu.',
    };
  }
}

export async function touchOwnLastSeen(): Promise<string | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.rpc('touch_last_seen');
    if (error) {
      logSupabaseError('touch_last_seen', error);
      return null;
    }
    return typeof data === 'string' ? data : null;
  } catch (err) {
    logSupabaseError('touchOwnLastSeen exception', err);
    return null;
  }
}

export function touchOwnLastSeenKeepalive(accessToken: string | null): void {
  if (!accessToken || !supabaseConfigStatus.configured) return;
  const key = getSupabasePublishableKey();
  if (!key) return;

  try {
    void fetch(`${supabaseConfigStatus.url}/rest/v1/rpc/touch_last_seen`, {
      method: 'POST',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        apikey: key,
        Authorization: `Bearer ${accessToken}`,
      },
      body: '{}',
    });
  } catch {
    // Ignore errors during page unload
  }
}
