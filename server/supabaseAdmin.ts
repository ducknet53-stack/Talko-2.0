import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import type { Request } from 'express';
import crypto from 'node:crypto';

const DEFAULT_FOUNDER_EMAIL = 'yapayzekaatolyesi4@gmail.com';
const DEFAULT_SUPABASE_URL = 'https://igtxvxfjoibznhthutmd.supabase.co';

let cachedAdminClient: SupabaseClient | null = null;

export function getServerSupabaseUrl(): string {
  return (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    DEFAULT_SUPABASE_URL
  ).trim();
}

export function getSupabaseAdmin(): SupabaseClient | null {
  if (cachedAdminClient) return cachedAdminClient;
  const url = getServerSupabaseUrl();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !serviceKey) {
    return null;
  }
  cachedAdminClient = createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  return cachedAdminClient;
}

export function isServerSupabaseConfigured(): boolean {
  return Boolean(getSupabaseAdmin());
}

export function isFounderUser(user: Pick<User, 'id' | 'email'> | null | undefined): boolean {
  if (!user) return false;
  const configuredUserId = (process.env.TALKO_FOUNDER_USER_ID || '').trim();
  if (configuredUserId && user.id === configuredUserId) {
    return true;
  }
  const configuredEmail = (
    process.env.TALKO_FOUNDER_EMAIL || DEFAULT_FOUNDER_EMAIL
  )
    .trim()
    .toLowerCase();
  const userEmail = (user.email || '').trim().toLowerCase();
  if (configuredEmail && userEmail && userEmail === configuredEmail) {
    return true;
  }
  return false;
}

export interface AuthCheckResult {
  user: User | null;
  token: string | null;
  error: string | null;
  status: number;
}

export async function requireAuthenticatedUser(
  req: Request
): Promise<AuthCheckResult> {
  const admin = getSupabaseAdmin();
  if (!admin) {
    return {
      user: null,
      token: null,
      error:
        'Sunucu Supabase bağlantısı yapılandırılmadı (SUPABASE_SERVICE_ROLE_KEY eksik).',
      status: 503,
    };
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return {
      user: null,
      token: null,
      error: 'Oturum anahtarı eksik. Lütfen yeniden giriş yapın.',
      status: 401,
    };
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || token.length < 20) {
    return {
      user: null,
      token: null,
      error: 'Geçersiz oturum anahtarı.',
      status: 401,
    };
  }

  try {
    const { data, error } = await admin.auth.getUser(token);
    if (error || !data?.user) {
      return {
        user: null,
        token: null,
        error: 'Oturum doğrulanamadı veya süresi doldu.',
        status: 401,
      };
    }

    const { data: isBanned } = await admin.rpc('is_user_banned', {
      check_user_id: data.user.id,
    });
    if (isBanned === true) {
      return {
        user: null,
        token: null,
        error: 'Hesabınız banlı olduğu için Talko Spark kullanılamaz.',
        status: 403,
      };
    }

    return {
      user: data.user,
      token,
      error: null,
      status: 200,
    };
  } catch {
    return {
      user: null,
      token: null,
      error: 'Kimlik doğrulama sırasında beklenmeyen bir hata oluştu.',
      status: 500,
    };
  }
}

export async function isConversationMember(
  admin: SupabaseClient,
  conversationId: string,
  userId: string
): Promise<boolean> {
  const { data, error } = await admin
    .from('conversation_participants')
    .select('user_id')
    .eq('conversation_id', conversationId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error || !data) return false;
  return true;
}

export interface StaffAuthCheckResult extends AuthCheckResult {
  role: 'moderator' | 'admin' | null;
}

export async function requireStaffUser(
  req: Request
): Promise<StaffAuthCheckResult> {
  const auth = await requireAuthenticatedUser(req);
  if (!auth.user) {
    return {
      ...auth,
      role: null,
    };
  }

  const admin = getSupabaseAdmin();
  if (!admin) {
    return {
      user: null,
      token: null,
      role: null,
      error: 'Sunucu Supabase bağlantısı yapılandırılmadı.',
      status: 503,
    };
  }

  try {
    const { data: profile, error } = await admin
      .from('profiles')
      .select('role')
      .eq('id', auth.user.id)
      .maybeSingle();

    if (error || !profile) {
      return {
        user: null,
        token: null,
        role: null,
        error: 'Kullanıcı yetkisi doğrulanamadı.',
        status: 403,
      };
    }

    const role = profile.role;
    if (role !== 'moderator' && role !== 'admin') {
      return {
        user: null,
        token: null,
        role: null,
        error: 'Bu işlem için moderatör veya yönetici yetkisi gerekir.',
        status: 403,
      };
    }

    return {
      user: auth.user,
      token: auth.token,
      role,
      error: null,
      status: 200,
    };
  } catch {
    return {
      user: null,
      token: null,
      role: null,
      error: 'Yetki kontrolü sırasında beklenmeyen bir hata oluştu.',
      status: 500,
    };
  }
}

export interface SparkInternalAuthResult {
  authorized: boolean;
  mode: 'internal_key' | 'admin_jwt' | null;
  userId: string | null;
  error: string | null;
  status: number;
}

function timingSafeSecretEquals(provided: string, expected: string): boolean {
  const providedHash = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const expectedHash = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(providedHash, expectedHash);
}

/**
 * Strictly restricts internal Spark Data & Eval endpoints to either:
 * 1) A valid `x-spark-internal-key` matching process.env.SPARK_INTERNAL_API_KEY
 *    using constant-time digest comparison, OR
 * 2) An authenticated Supabase JWT whose user is the configured founder or has
 *    profiles.role === 'admin' (moderators and regular users are rejected).
 */
export async function requireSparkAdminOrInternal(
  req: Request
): Promise<SparkInternalAuthResult> {
  const configuredKey = (process.env.SPARK_INTERNAL_API_KEY || '').trim();
  const rawHeader = req.headers['x-spark-internal-key'];
  const providedKey = typeof rawHeader === 'string' ? rawHeader.trim() : '';

  if (providedKey) {
    if (!configuredKey) {
      return {
        authorized: false,
        mode: null,
        userId: null,
        error: 'İç servis anahtarı sunucuda yapılandırılmadı.',
        status: 403,
      };
    }
    if (timingSafeSecretEquals(providedKey, configuredKey)) {
      return {
        authorized: true,
        mode: 'internal_key',
        userId: null,
        error: null,
        status: 200,
      };
    }
    return {
      authorized: false,
      mode: null,
      userId: null,
      error: 'Geçersiz iç servis anahtarı.',
      status: 403,
    };
  }

  const auth = await requireAuthenticatedUser(req);
  if (!auth.user) {
    return {
      authorized: false,
      mode: null,
      userId: null,
      error: auth.error || 'Yetkisiz erişim.',
      status: auth.status,
    };
  }

  if (isFounderUser(auth.user)) {
    return {
      authorized: true,
      mode: 'admin_jwt',
      userId: auth.user.id,
      error: null,
      status: 200,
    };
  }

  const admin = getSupabaseAdmin();
  if (!admin) {
    return {
      authorized: false,
      mode: null,
      userId: null,
      error: 'Sunucu Supabase bağlantısı yapılandırılmadı.',
      status: 503,
    };
  }

  try {
    const { data: profile, error } = await admin
      .from('profiles')
      .select('role')
      .eq('id', auth.user.id)
      .maybeSingle();

    if (error || !profile || profile.role !== 'admin') {
      return {
        authorized: false,
        mode: null,
        userId: null,
        error: 'Bu işlem için yalnızca yönetici yetkisi veya iç servis anahtarı gerekir.',
        status: 403,
      };
    }

    return {
      authorized: true,
      mode: 'admin_jwt',
      userId: auth.user.id,
      error: null,
      status: 200,
    };
  } catch {
    return {
      authorized: false,
      mode: null,
      userId: null,
      error: 'Yetki kontrolü sırasında beklenmeyen bir hata oluştu.',
      status: 500,
    };
  }
}

