export const AVATARS_BUCKET = 'avatars';
export const CHAT_MEDIA_BUCKET = 'chat-media';
export const BRAND_ASSETS_BUCKET = 'brand-assets';

export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_IMAGE_SIZE_LABEL = '5 MB';
export const MAX_BADGE_PNG_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_BADGE_PNG_SIZE_LABEL = '2 MB';

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export const ALLOWED_IMAGE_ACCEPT = '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp';

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function validatePngBadgeFile(file: File): {
  valid: boolean;
  error: string | null;
} {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const mime = file.type.toLowerCase();

  if (mime !== 'image/png' && !(mime === '' && ext === 'png')) {
    return {
      valid: false,
      error: 'Mavi tik rozeti için yalnızca PNG (.png) dosyası yüklenebilir.',
    };
  }

  if (file.size <= 0) {
    return {
      valid: false,
      error: 'Seçilen PNG dosyası boş görünüyor.',
    };
  }

  if (file.size > MAX_BADGE_PNG_SIZE_BYTES) {
    return {
      valid: false,
      error: `PNG dosyası en fazla ${MAX_BADGE_PNG_SIZE_LABEL} olabilir.`,
    };
  }

  return { valid: true, error: null };
}

export function validateImageFile(file: File): {
  valid: boolean;
  mimeType: string | null;
  extension: string | null;
  error: string | null;
} {
  const fileExt = file.name.split('.').pop()?.toLowerCase() ?? '';
  const rawMime = file.type.toLowerCase();

  let resolvedMime = rawMime;
  if (!resolvedMime && fileExt in MIME_BY_EXT) {
    resolvedMime = MIME_BY_EXT[fileExt];
  } else if (resolvedMime === 'image/jpg') {
    resolvedMime = 'image/jpeg';
  }

  if (
    !ALLOWED_IMAGE_MIME_TYPES.includes(
      resolvedMime as (typeof ALLOWED_IMAGE_MIME_TYPES)[number]
    )
  ) {
    return {
      valid: false,
      mimeType: null,
      extension: null,
      error: 'Yalnızca JPG, JPEG, PNG ve WEBP görselleri desteklenir.',
    };
  }

  if (file.size <= 0) {
    return {
      valid: false,
      mimeType: null,
      extension: null,
      error: 'Seçilen dosya boş görünüyor. Lütfen başka bir görsel seçin.',
    };
  }

  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    return {
      valid: false,
      mimeType: null,
      extension: null,
      error: `Dosya boyutu en fazla ${MAX_IMAGE_SIZE_LABEL} olabilir (seçilen dosya: ${formatFileSize(file.size)}).`,
    };
  }

  const extension = EXT_BY_MIME[resolvedMime] ?? 'jpg';
  return {
    valid: true,
    mimeType: resolvedMime,
    extension,
    error: null,
  };
}

export function extractStorageObjectPath(
  publicOrSignedUrl: string | null | undefined,
  bucketName: string
): string | null {
  if (!publicOrSignedUrl) return null;
  const trimmed = publicOrSignedUrl.trim();
  if (!trimmed) return null;

  try {
    const url = new URL(trimmed);
    const markers = [
      `/storage/v1/object/public/${bucketName}/`,
      `/storage/v1/object/sign/${bucketName}/`,
      `/storage/v1/object/authenticated/${bucketName}/`,
    ];
    for (const marker of markers) {
      const idx = url.pathname.indexOf(marker);
      if (idx !== -1) {
        return decodeURIComponent(url.pathname.slice(idx + marker.length));
      }
    }
  } catch {
    // If already stored as a relative storage path
    if (!trimmed.startsWith('http')) {
      return trimmed;
    }
  }

  return null;
}

export function mapStorageError(
  error: { message?: string; statusCode?: string | number },
  fallback: string
): string {
  const msg = (error.message ?? '').toLowerCase();
  const status = String(error.statusCode ?? '');

  if (
    msg.includes('bucket not found') ||
    (msg.includes('not found') && status === '404')
  ) {
    return 'Görsel yükleme alanı veritabanında henüz kurulmamış. Lütfen güncel schema.sql betiğini çalıştırın.';
  }

  if (
    msg.includes('row-level security') ||
    msg.includes('permission') ||
    msg.includes('unauthorized') ||
    status === '403'
  ) {
    return 'Bu işlem için dosya yükleme izniniz doğrulanamadı.';
  }

  if (msg.includes('payload too large') || msg.includes('maximum allowed size')) {
    return `Dosya boyutu ${MAX_IMAGE_SIZE_LABEL} sınırını aşıyor.`;
  }

  if (msg.includes('mime') || msg.includes('content type')) {
    return 'Yalnızca JPG, JPEG, PNG ve WEBP görselleri yüklenebilir.';
  }

  return error.message ? `${fallback} (${error.message})` : fallback;
}
