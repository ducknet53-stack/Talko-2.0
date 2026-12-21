import { formatFileSize } from './media';
import { supabase } from './supabase';

export const VOICE_MESSAGES_BUCKET = 'voice-messages';
export const VOICE_MAX_DURATION_MS = 120_000; // 2 dakika
export const VOICE_MIN_DURATION_MS = 400; // Yanlışlıkla çok kısa dokunuşları filtrele
export const VOICE_TARGET_BITRATE_BPS = 24_000; // 24 kbps konuşma için optimize
export const VOICE_MAX_SIZE_BYTES = 1_500_000; // İstemci tarafı güvenli üst sınır (~1.43 MB)
export const VOICE_SIGNED_URL_TTL_SECONDS = 300; // 5 dk kısa ömürlü imzalı URL

const VOICE_SIGNED_URL_CACHE_MS = 4 * 60 * 1000;

export const ALLOWED_VOICE_MIME_TYPES = [
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/aac',
] as const;

export interface VoiceFormatSelection {
  recorderMimeType: string;
  baseMimeType: (typeof ALLOWED_VOICE_MIME_TYPES)[number];
  extension: 'webm' | 'ogg' | 'm4a' | 'mp3' | 'aac';
}

const VOICE_FORMAT_CANDIDATES: VoiceFormatSelection[] = [
  {
    recorderMimeType: 'audio/webm;codecs=opus',
    baseMimeType: 'audio/webm',
    extension: 'webm',
  },
  {
    recorderMimeType: 'audio/webm',
    baseMimeType: 'audio/webm',
    extension: 'webm',
  },
  {
    recorderMimeType: 'audio/ogg;codecs=opus',
    baseMimeType: 'audio/ogg',
    extension: 'ogg',
  },
  {
    recorderMimeType: 'audio/mp4;codecs=mp4a.40.2',
    baseMimeType: 'audio/mp4',
    extension: 'm4a',
  },
  {
    recorderMimeType: 'audio/mp4',
    baseMimeType: 'audio/mp4',
    extension: 'm4a',
  },
];

const EXTENSION_BY_BASE_MIME: Record<
  (typeof ALLOWED_VOICE_MIME_TYPES)[number],
  'webm' | 'ogg' | 'm4a' | 'mp3' | 'aac'
> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/aac': 'aac',
};

const voiceSignedUrlCache = new Map<
  string,
  { url: string; expiresAtMs: number }
>();

export function evictVoiceSignedUrlCache(mediaPath?: string | null): void {
  const trimmed = mediaPath?.trim();
  if (trimmed) {
    voiceSignedUrlCache.delete(trimmed);
  } else if (mediaPath === undefined) {
    voiceSignedUrlCache.clear();
  }
}

export function normalizeVoiceBaseMime(
  rawMime?: string | null
): (typeof ALLOWED_VOICE_MIME_TYPES)[number] | null {
  if (!rawMime) return null;
  const base = rawMime.split(';')[0]?.trim().toLowerCase() ?? '';
  if (base === 'audio/x-m4a' || base === 'audio/m4a') return 'audio/mp4';
  if (
    ALLOWED_VOICE_MIME_TYPES.includes(
      base as (typeof ALLOWED_VOICE_MIME_TYPES)[number]
    )
  ) {
    return base as (typeof ALLOWED_VOICE_MIME_TYPES)[number];
  }
  return null;
}

export function detectSupportedVoiceFormat(): VoiceFormatSelection | null {
  if (
    typeof window === 'undefined' ||
    typeof MediaRecorder === 'undefined' ||
    !navigator.mediaDevices?.getUserMedia
  ) {
    return null;
  }

  for (const candidate of VOICE_FORMAT_CANDIDATES) {
    try {
      if (
        typeof MediaRecorder.isTypeSupported === 'function' &&
        MediaRecorder.isTypeSupported(candidate.recorderMimeType)
      ) {
        return candidate;
      }
    } catch {
      // Ignore individual browser probe failures
    }
  }

  return null;
}

export function isVoiceRecordingSupported(): boolean {
  return detectSupportedVoiceFormat() !== null;
}

export function formatVoiceDuration(durationMs?: number | null): string {
  if (!durationMs || !Number.isFinite(durationMs) || durationMs <= 0) {
    return '0:00';
  }
  const totalSeconds = Math.max(0, Math.round(durationMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function formatVoiceConversationPreview(
  durationMs?: number | null
): string {
  return `🎤 Sesli mesaj (${formatVoiceDuration(durationMs)})`;
}

export function validateVoiceRecording(params: {
  blob: Blob;
  durationMs: number;
  mimeType: string;
}): {
  valid: boolean;
  baseMimeType: (typeof ALLOWED_VOICE_MIME_TYPES)[number] | null;
  extension: 'webm' | 'ogg' | 'm4a' | 'mp3' | 'aac' | null;
  error: string | null;
} {
  const baseMimeType = normalizeVoiceBaseMime(
    params.mimeType || params.blob.type
  );
  if (!baseMimeType) {
    return {
      valid: false,
      baseMimeType: null,
      extension: null,
      error: 'Tarayıcının ürettiği ses biçimi desteklenmiyor.',
    };
  }

  if (params.blob.size <= 0) {
    return {
      valid: false,
      baseMimeType: null,
      extension: null,
      error: 'Ses kaydı boş görünüyor. Lütfen tekrar kaydedin.',
    };
  }

  if (params.blob.size > VOICE_MAX_SIZE_BYTES) {
    return {
      valid: false,
      baseMimeType: null,
      extension: null,
      error: `Ses dosyası sınırı aşıyor (${formatFileSize(params.blob.size)} / en fazla ${formatFileSize(VOICE_MAX_SIZE_BYTES)}).`,
    };
  }

  if (
    !Number.isFinite(params.durationMs) ||
    params.durationMs < VOICE_MIN_DURATION_MS
  ) {
    return {
      valid: false,
      baseMimeType: null,
      extension: null,
      error: 'Ses kaydı çok kısa. Lütfen en az 1 saniye konuşun.',
    };
  }

  if (params.durationMs > VOICE_MAX_DURATION_MS + 5_000) {
    return {
      valid: false,
      baseMimeType: null,
      extension: null,
      error: 'Sesli mesaj en fazla 2 dakika olabilir.',
    };
  }

  return {
    valid: true,
    baseMimeType,
    extension: EXTENSION_BY_BASE_MIME[baseMimeType],
    error: null,
  };
}

export function mapVoiceStorageError(
  error: { message?: string; statusCode?: string | number },
  fallback: string
): string {
  const msg = (error.message ?? '').toLowerCase();
  const status = String(error.statusCode ?? '');

  if (
    msg.includes('bucket not found') ||
    (msg.includes('not found') && status === '404')
  ) {
    return 'Sesli mesaj depolama alanı henüz kurulmamış. Lütfen voice-messages migration betiğini Supabase SQL Editor’de çalıştırın.';
  }

  if (
    msg.includes('row-level security') ||
    msg.includes('permission') ||
    msg.includes('unauthorized') ||
    status === '403'
  ) {
    return 'Bu sesli mesaja erişim yetkiniz doğrulanamadı.';
  }

  if (msg.includes('payload too large') || msg.includes('maximum allowed size')) {
    return 'Ses dosyası sunucu boyut sınırını (2 MB) aşıyor.';
  }

  if (msg.includes('mime') || msg.includes('content type')) {
    return 'Bu ses biçimi sunucu tarafından desteklenmiyor.';
  }

  return error.message ? `${fallback} (${error.message})` : fallback;
}

export async function resolveVoiceMessageSignedUrl(
  mediaPath: string | null | undefined,
  options?: { forceRefresh?: boolean }
): Promise<{ url: string | null; error: string | null }> {
  const path = mediaPath?.trim();
  if (!supabase || !path) {
    return { url: null, error: 'Ses dosyası yolu bulunamadı.' };
  }

  if (options?.forceRefresh) {
    voiceSignedUrlCache.delete(path);
  } else {
    const cached = voiceSignedUrlCache.get(path);
    if (cached && cached.expiresAtMs > Date.now()) {
      return { url: cached.url, error: null };
    }
  }

  try {
    const { data, error } = await supabase.storage
      .from(VOICE_MESSAGES_BUCKET)
      .createSignedUrl(path, VOICE_SIGNED_URL_TTL_SECONDS);

    if (error || !data?.signedUrl) {
      return {
        url: null,
        error: mapVoiceStorageError(
          error ?? {},
          'Ses dosyası yükleme bağlantısı oluşturulamadı.'
        ),
      };
    }

    voiceSignedUrlCache.set(path, {
      url: data.signedUrl,
      expiresAtMs: Date.now() + VOICE_SIGNED_URL_CACHE_MS,
    });
    return { url: data.signedUrl, error: null };
  } catch {
    return { url: null, error: 'Ses bağlantısı alınırken hata oluştu.' };
  }
}

export function getFriendlyMicError(err: unknown): string {
  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name?: unknown }).name ?? '')
      : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Mikrofon izni reddedildi. Tarayıcı ayarlarından mikrofon erişimine izin verin.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'Kullanılabilir bir mikrofon bulunamadı.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Mikrofon başka bir uygulama tarafından kullanılıyor olabilir.';
  }
  if (name === 'SecurityError') {
    return 'Mikrofon yalnızca güvenli (HTTPS) bağlantılarda kullanılabilir.';
  }
  return 'Mikrofon başlatılamadı. Lütfen tekrar deneyin.';
}
