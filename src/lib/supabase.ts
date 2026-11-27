import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const DEFAULT_SUPABASE_URL = 'https://igtxvxfjoibznhthutmd.supabase.co';

export interface SupabaseConfigStatus {
  configured: boolean;
  url: string;
  errorMessage: string | null;
}

export interface SupabaseConnectionResult {
  ok: boolean;
  message: string;
}

function resolveSupabaseUrl(): { url: string; error: string | null } {
  const rawUrl = (
    import.meta.env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL
  ).trim();

  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return {
        url: rawUrl,
        error: 'Geçersiz Supabase proje adresi protokolü.',
      };
    }
    return { url: parsed.origin, error: null };
  } catch {
    return {
      url: rawUrl,
      error: 'Geçersiz Supabase proje adresi (VITE_SUPABASE_URL).',
    };
  }
}

function resolvePublishableKey(): { key: string; error: string | null } {
  const rawKey = (
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    import.meta.env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim();

  if (!rawKey) {
    return {
      key: '',
      error:
        'Supabase publishable key (VITE_SUPABASE_PUBLISHABLE_KEY) henüz tanımlanmadı.',
    };
  }

  if (rawKey.startsWith('sb_secret_') || rawKey.includes('service_role')) {
    return {
      key: '',
      error:
        'Güvenlik nedeniyle istemci tarafında secret key kullanılamaz. Yalnızca publishable key kullanın.',
    };
  }

  return { key: rawKey, error: null };
}

function initializeSupabaseClient(): {
  client: SupabaseClient | null;
  status: SupabaseConfigStatus;
} {
  const { url, error: urlError } = resolveSupabaseUrl();
  if (urlError) {
    return {
      client: null,
      status: {
        configured: false,
        url,
        errorMessage: urlError,
      },
    };
  }

  const { key, error: keyError } = resolvePublishableKey();
  if (keyError) {
    return {
      client: null,
      status: {
        configured: false,
        url,
        errorMessage: keyError,
      },
    };
  }

  try {
    const client = createClient(url, key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });

    return {
      client,
      status: {
        configured: true,
        url,
        errorMessage: null,
      },
    };
  } catch {
    return {
      client: null,
      status: {
        configured: false,
        url,
        errorMessage: 'Supabase istemcisi başlatılırken bir yapılandırma hatası oluştu.',
      },
    };
  }
}

const initialized = initializeSupabaseClient();

export const supabase: SupabaseClient | null = initialized.client;
export const supabaseConfigStatus: SupabaseConfigStatus = initialized.status;

export function getSupabasePublishableKey(): string {
  return resolvePublishableKey().key;
}

export function getSupabaseClient(): SupabaseClient {
  if (!supabase) {
    throw new Error(
      supabaseConfigStatus.errorMessage ||
        'Supabase istemcisi henüz yapılandırılmadı.'
    );
  }
  return supabase;
}

export async function verifySupabaseConnection(): Promise<SupabaseConnectionResult> {
  if (!supabase || !supabaseConfigStatus.configured) {
    return {
      ok: false,
      message:
        supabaseConfigStatus.errorMessage ||
        'Supabase bağlantısı yapılandırılmamış.',
    };
  }

  const { key } = resolvePublishableKey();

  try {
    const response = await fetch(
      `${supabaseConfigStatus.url}/auth/v1/settings`,
      {
        method: 'GET',
        headers: {
          apikey: key,
        },
        signal: AbortSignal.timeout(8000),
      }
    );

    if (response.ok) {
      return {
        ok: true,
        message: 'Supabase bağlantısı başarıyla doğrulandı.',
      };
    }

    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        message:
          'Supabase publishable key doğrulanamadı. Lütfen anahtar değerini kontrol edin.',
      };
    }

    return {
      ok: false,
      message: `Supabase sunucusu beklenmeyen bir yanıt döndürdü (${response.status}).`,
    };
  } catch {
    return {
      ok: false,
      message:
        'Supabase sunucusuna ulaşılamadı. Ağ bağlantısını ve proje adresini kontrol edin.',
    };
  }
}
