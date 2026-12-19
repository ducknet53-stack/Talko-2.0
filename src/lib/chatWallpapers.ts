import type {
  ChatWallpaperSettings,
  ConversationWallpaper,
} from '../types/talko';
import { mapStorageError } from './media';
import { logSupabaseError } from './profiles';
import { supabase } from './supabase';

export const CHAT_WALLPAPERS_BUCKET = 'chat-wallpapers';
export const MAX_WALLPAPER_INPUT_BYTES = 15 * 1024 * 1024; // 15 MB galeri seçimi (yükleme öncesi sıkıştırılır)
export const MAX_WALLPAPER_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB Supabase kovası limiti
export const MAX_WALLPAPER_DIMENSION_PX = 1440;
export const WALLPAPER_CROP_ASPECT = 9 / 16; // Mobil sohbet oranına uygun dikey/esnek kırpma

const SIGNED_URL_TTL_SECONDS = 60 * 60; // 1 saat
const SIGNED_URL_CACHE_MS = 50 * 60 * 1000; // 50 dk istemci önbelleği

export const DEFAULT_WALLPAPER_SETTINGS: ChatWallpaperSettings = {
  dim: 28,
  zoom: 1,
  posX: 50,
  posY: 50,
};

interface CachedSignedUrl {
  url: string;
  expiresAtMs: number;
}

const signedUrlCache = new Map<string, CachedSignedUrl>();
const pendingSignedUrlRequests = new Map<string, Promise<string | null>>();

export function normalizeWallpaperSettings(
  raw?: Partial<ChatWallpaperSettings> | Record<string, unknown> | null
): ChatWallpaperSettings {
  const num = (value: unknown, fallback: number): number => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  };
  const clamp = (val: number, min: number, max: number) =>
    Math.min(max, Math.max(min, val));

  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    dim: Math.round(clamp(num(obj.dim, DEFAULT_WALLPAPER_SETTINGS.dim), 0, 80)),
    zoom: Number(clamp(num(obj.zoom, DEFAULT_WALLPAPER_SETTINGS.zoom), 1, 3).toFixed(2)),
    posX: Number(clamp(num(obj.posX, DEFAULT_WALLPAPER_SETTINGS.posX), 0, 100).toFixed(2)),
    posY: Number(clamp(num(obj.posY, DEFAULT_WALLPAPER_SETTINGS.posY), 0, 100).toFixed(2)),
  };
}

export function isWallpaperSchemaMissing(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  const lower = (error.message ?? '').toLowerCase();
  return (
    error.code === '42883' ||
    error.code === 'PGRST202' ||
    error.code === '42P01' ||
    error.code === '42703' ||
    lower.includes('does not exist') ||
    lower.includes('could not find the function') ||
    lower.includes('bucket not found')
  );
}

function mapWallpaperError(
  error: { code?: string; message?: string } | null | undefined,
  fallback: string
): string {
  if (isWallpaperSchemaMissing(error)) {
    return 'Sohbet arka planı veritabanı güncellemesi henüz uygulanmamış. Lütfen supabase/migrations/20261219_chat_wallpaper_support.sql ve 20261219_shared_chat_wallpaper_sync.sql dosyalarını Supabase SQL Editor üzerinden çalıştırın.';
  }
  const msg = (error?.message ?? '').trim();
  return msg || fallback;
}

export function validateWallpaperInputFile(file: File): {
  valid: boolean;
  error: string | null;
} {
  const mime = (file.type || '').toLowerCase();
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const isImageMime = mime.startsWith('image/');
  const isImageExt = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'bmp'].includes(ext);

  if (!isImageMime && !isImageExt) {
    return {
      valid: false,
      error: 'Lütfen galeriden geçerli bir fotoğraf dosyası seçin (JPG, PNG, WEBP).',
    };
  }

  if (file.size <= 0) {
    return {
      valid: false,
      error: 'Seçilen fotoğraf boş görünüyor.',
    };
  }

  if (file.size > MAX_WALLPAPER_INPUT_BYTES) {
    return {
      valid: false,
      error: 'Seçilen fotoğraf çok büyük (en fazla 15 MB).',
    };
  }

  return { valid: true, error: null };
}

function loadImageElementFromUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(
        new Error(
          'Fotoğraf tarayıcıda işlenemedi. iOS/Android cihazlarda JPG veya PNG formatını deneyin.'
        )
      );
    img.src = url;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

/**
 * Computes exact source crop rect matching CSS `object-cover` + zoom + panX/panY
 * inside a target container aspect ratio.
 */
export function computeWallpaperCropRect(params: {
  sourceWidth: number;
  sourceHeight: number;
  targetAspect: number;
  zoom: number;
  posX: number; // 0..100
  posY: number; // 0..100
}): { sx: number; sy: number; sw: number; sh: number } {
  const { sourceWidth, sourceHeight, targetAspect, zoom, posX, posY } = params;
  const safeZoom = Math.min(3, Math.max(1, zoom));
  const safeX = Math.min(100, Math.max(0, posX)) / 100;
  const safeY = Math.min(100, Math.max(0, posY)) / 100;

  const sourceAspect = sourceWidth / sourceHeight;
  let baseSw = sourceWidth;
  let baseSh = sourceHeight;

  if (sourceAspect > targetAspect) {
    // Wider than target: crop left/right
    baseSh = sourceHeight;
    baseSw = sourceHeight * targetAspect;
  } else {
    // Taller than target: crop top/bottom
    baseSw = sourceWidth;
    baseSh = sourceWidth / targetAspect;
  }

  const sw = baseSw / safeZoom;
  const sh = baseSh / safeZoom;
  const maxSx = Math.max(0, sourceWidth - sw);
  const maxSy = Math.max(0, sourceHeight - sh);

  return {
    sx: maxSx * safeX,
    sy: maxSy * safeY,
    sw,
    sh,
  };
}

/**
 * Compresses and crops the selected photo cleanly on the client for fast mobile
 * loading and strictly enforces the 2 MB private storage limit.
 */
export async function compressAndCropWallpaper(params: {
  file: File;
  zoom: number;
  posX: number;
  posY: number;
  targetAspect?: number;
}): Promise<{
  blob: Blob;
  mimeType: string;
  extension: string;
}> {
  const objectUrl = URL.createObjectURL(params.file);
  try {
    const img = await loadImageElementFromUrl(objectUrl);
    const sourceWidth = img.naturalWidth || img.width;
    const sourceHeight = img.naturalHeight || img.height;

    if (!sourceWidth || !sourceHeight) {
      throw new Error('Fotoğraf boyutları okunamadı.');
    }

    const targetAspect = params.targetAspect ?? WALLPAPER_CROP_ASPECT;
    const { sx, sy, sw, sh } = computeWallpaperCropRect({
      sourceWidth,
      sourceHeight,
      targetAspect,
      zoom: params.zoom,
      posX: params.posX,
      posY: params.posY,
    });

    const outHeight = Math.min(MAX_WALLPAPER_DIMENSION_PX, Math.max(640, Math.round(sh)));
    const outWidth = Math.round(outHeight * targetAspect);
    const maxScale =
      outWidth > MAX_WALLPAPER_DIMENSION_PX
        ? MAX_WALLPAPER_DIMENSION_PX / outWidth
        : 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(320, Math.round(outWidth * maxScale));
    canvas.height = Math.max(320, Math.round(outHeight * maxScale));

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Görsel işleme tuvali oluşturulamadı.');
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);

    // Prefer WebP for smaller mobile payloads, fall back to JPEG cleanly
    const qualitySteps = [0.84, 0.72, 0.6];
    let bestBlob: Blob | null = null;
    let bestMime = 'image/webp';
    let bestExt = 'webp';

    for (const q of qualitySteps) {
      const webpBlob = await canvasToBlob(canvas, 'image/webp', q);
      if (webpBlob && webpBlob.type === 'image/webp' && webpBlob.size > 0) {
        bestBlob = webpBlob;
        bestMime = 'image/webp';
        bestExt = 'webp';
        if (webpBlob.size <= MAX_WALLPAPER_UPLOAD_BYTES) break;
      } else {
        const jpgBlob = await canvasToBlob(canvas, 'image/jpeg', q);
        if (jpgBlob && jpgBlob.size > 0) {
          bestBlob = jpgBlob;
          bestMime = 'image/jpeg';
          bestExt = 'jpg';
          if (jpgBlob.size <= MAX_WALLPAPER_UPLOAD_BYTES) break;
        }
      }
    }

    if (!bestBlob) {
      throw new Error('Fotoğraf sıkıştırılırken hata oluştu.');
    }

    if (bestBlob.size > MAX_WALLPAPER_UPLOAD_BYTES) {
      // One more downscale pass to guarantee upload under 2 MB
      const smaller = document.createElement('canvas');
      smaller.width = Math.round(canvas.width * 0.7);
      smaller.height = Math.round(canvas.height * 0.7);
      const sctx = smaller.getContext('2d');
      if (sctx) {
        sctx.imageSmoothingEnabled = true;
        sctx.imageSmoothingQuality = 'high';
        sctx.drawImage(canvas, 0, 0, smaller.width, smaller.height);
        const fallbackJpg = await canvasToBlob(smaller, 'image/jpeg', 0.7);
        if (fallbackJpg && fallbackJpg.size <= MAX_WALLPAPER_UPLOAD_BYTES) {
          bestBlob = fallbackJpg;
          bestMime = 'image/jpeg';
          bestExt = 'jpg';
        }
      }
    }

    if (bestBlob.size > MAX_WALLPAPER_UPLOAD_BYTES) {
      throw new Error('Fotoğraf sıkıştırıldıktan sonra bile 2 MB sınırını aşıyor.');
    }

    return { blob: bestBlob, mimeType: bestMime, extension: bestExt };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function clearWallpaperSignedUrlCache(path?: string | null): void {
  if (!path) {
    signedUrlCache.clear();
    pendingSignedUrlRequests.clear();
    return;
  }
  signedUrlCache.delete(path);
  pendingSignedUrlRequests.delete(path);
}

export async function resolveChatWallpaperSignedUrl(
  wallpaperPath: string | null | undefined,
  options?: { forceRefresh?: boolean }
): Promise<string | null> {
  const path = wallpaperPath?.trim();
  if (!supabase || !path) return null;

  if (options?.forceRefresh) {
    signedUrlCache.delete(path);
  } else {
    const cached = signedUrlCache.get(path);
    if (cached && cached.expiresAtMs > Date.now()) {
      return cached.url;
    }
    const pending = pendingSignedUrlRequests.get(path);
    if (pending) return pending;
  }

  const client = supabase;
  let request: Promise<string | null> | null = null;
  request = (async () => {
    try {
      const { data, error } = await client.storage
        .from(CHAT_WALLPAPERS_BUCKET)
        .createSignedUrl(path, SIGNED_URL_TTL_SECONDS);

      if (error) {
        if (!isWallpaperSchemaMissing(error)) {
          logSupabaseError('resolveChatWallpaperSignedUrl', error);
        }
        return null;
      }

      const signedUrl = data?.signedUrl ?? null;
      if (signedUrl) {
        signedUrlCache.set(path, {
          url: signedUrl,
          expiresAtMs: Date.now() + SIGNED_URL_CACHE_MS,
        });
      }
      return signedUrl;
    } catch (err) {
      logSupabaseError('resolveChatWallpaperSignedUrl exception', err);
      return null;
    } finally {
      if (pendingSignedUrlRequests.get(path) === request) {
        pendingSignedUrlRequests.delete(path);
      }
    }
  })();

  pendingSignedUrlRequests.set(path, request);
  return request;
}

export async function fetchMyConversationWallpapers(): Promise<
  Record<string, ConversationWallpaper>
> {
  if (!supabase) return {};
  try {
    const { data, error } = await supabase.rpc('get_my_conversation_wallpapers');
    if (error) {
      if (!isWallpaperSchemaMissing(error)) {
        logSupabaseError('get_my_conversation_wallpapers', error);
      }
      return {};
    }

    const map: Record<string, ConversationWallpaper> = {};
    for (const row of (data as Array<{
      conversation_id: string;
      chat_wallpaper_path: string | null;
      chat_wallpaper_settings: Record<string, unknown> | null;
    }> | null) ?? []) {
      if (row.conversation_id && row.chat_wallpaper_path) {
        map[row.conversation_id] = {
          path: row.chat_wallpaper_path,
          settings: normalizeWallpaperSettings(row.chat_wallpaper_settings),
        };
      }
    }
    return map;
  } catch {
    return {};
  }
}

function generateWallpaperFileId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function uploadAndSaveChatWallpaper(params: {
  userId: string;
  conversationId: string;
  file: File;
  settings: ChatWallpaperSettings;
  cropAspect?: number;
}): Promise<{
  wallpaper: ConversationWallpaper | null;
  signedUrl: string | null;
  error: string | null;
}> {
  if (!supabase) {
    return {
      wallpaper: null,
      signedUrl: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  let compressed: { blob: Blob; mimeType: string; extension: string };
  try {
    compressed = await compressAndCropWallpaper({
      file: params.file,
      zoom: params.settings.zoom,
      posX: params.settings.posX,
      posY: params.settings.posY,
      targetAspect: params.cropAspect,
    });
  } catch (err) {
    return {
      wallpaper: null,
      signedUrl: null,
      error:
        err instanceof Error
          ? err.message
          : 'Fotoğraf işlenirken beklenmeyen bir hata oluştu.',
    };
  }

  const objectPath = `${params.userId}/${params.conversationId}/${generateWallpaperFileId()}.${compressed.extension}`;
  const { error: uploadError } = await supabase.storage
    .from(CHAT_WALLPAPERS_BUCKET)
    .upload(objectPath, compressed.blob, {
      contentType: compressed.mimeType,
      upsert: false,
      cacheControl: '3600',
    });

  if (uploadError) {
    logSupabaseError('uploadChatWallpaper', uploadError);
    return {
      wallpaper: null,
      signedUrl: null,
      error: isWallpaperSchemaMissing(uploadError)
        ? mapWallpaperError(uploadError, 'Fotoğraf yüklenemedi.')
        : mapStorageError(uploadError, 'Arka plan fotoğrafı yüklenemedi.'),
    };
  }

  // Image is already cropped & framed to match user selection, so persist neutral zoom/pos
  // alongside the user's chosen brightness/dimming level.
  const persistedSettings = normalizeWallpaperSettings({
    dim: params.settings.dim,
    zoom: 1,
    posX: 50,
    posY: 50,
  });

  const { data, error: rpcError } = await supabase.rpc(
    'set_conversation_chat_wallpaper',
    {
      p_conversation_id: params.conversationId,
      p_wallpaper_path: objectPath,
      p_settings: persistedSettings,
    }
  );

  if (rpcError) {
    logSupabaseError('set_conversation_chat_wallpaper', rpcError);
    await supabase.storage.from(CHAT_WALLPAPERS_BUCKET).remove([objectPath]);
    return {
      wallpaper: null,
      signedUrl: null,
      error: mapWallpaperError(rpcError, 'Arka plan ayarı kaydedilemedi.'),
    };
  }

  const row = Array.isArray(data) ? data[0] : data;
  const previousPath =
    row && typeof row === 'object' && 'previous_path' in row
      ? (row.previous_path as string | null)
      : null;

  if (previousPath && previousPath !== objectPath) {
    clearWallpaperSignedUrlCache(previousPath);
    void supabase.storage.from(CHAT_WALLPAPERS_BUCKET).remove([previousPath]);
  }

  const signedUrl = await resolveChatWallpaperSignedUrl(objectPath, {
    forceRefresh: true,
  });

  return {
    wallpaper: {
      path: objectPath,
      settings: persistedSettings,
    },
    signedUrl,
    error: null,
  };
}

export async function updateConversationWallpaperSettings(params: {
  conversationId: string;
  wallpaperPath: string;
  settings: ChatWallpaperSettings;
}): Promise<{
  wallpaper: ConversationWallpaper | null;
  error: string | null;
}> {
  if (!supabase) {
    return {
      wallpaper: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  const normalized = normalizeWallpaperSettings(params.settings);
  const { error } = await supabase.rpc('set_conversation_chat_wallpaper', {
    p_conversation_id: params.conversationId,
    p_wallpaper_path: params.wallpaperPath,
    p_settings: normalized,
  });

  if (error) {
    logSupabaseError('updateConversationWallpaperSettings', error);
    return {
      wallpaper: null,
      error: mapWallpaperError(error, 'Arka plan ayarları güncellenemedi.'),
    };
  }

  return {
    wallpaper: {
      path: params.wallpaperPath,
      settings: normalized,
    },
    error: null,
  };
}

export async function removeConversationChatWallpaper(params: {
  conversationId: string;
  currentPath?: string | null;
}): Promise<{ error: string | null }> {
  if (!supabase) {
    return { error: 'Supabase bağlantısı henüz yapılandırılmadı.' };
  }

  const { data, error } = await supabase.rpc(
    'set_conversation_chat_wallpaper',
    {
      p_conversation_id: params.conversationId,
      p_wallpaper_path: null,
      p_settings: DEFAULT_WALLPAPER_SETTINGS,
    }
  );

  if (error) {
    logSupabaseError('removeConversationChatWallpaper', error);
    return {
      error: mapWallpaperError(error, 'Arka plan fotoğrafı kaldırılamadı.'),
    };
  }

  const row = Array.isArray(data) ? data[0] : data;
  const previousPath =
    (row && typeof row === 'object' && 'previous_path' in row
      ? (row.previous_path as string | null)
      : null) ?? params.currentPath;

  if (previousPath) {
    clearWallpaperSignedUrlCache(previousPath);
    void supabase.storage.from(CHAT_WALLPAPERS_BUCKET).remove([previousPath]);
  }

  return { error: null };
}
