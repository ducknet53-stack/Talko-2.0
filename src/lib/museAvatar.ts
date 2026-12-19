import { supabase } from './supabase';

export const MUSE_EMAIL = 'muse@gmail.com';
export const MUSE_IDLE_AVATAR_GIF =
  '/assets/aistudio/02-PORTRAIT_META-MUSE-CHARM_6a5ca4d3.gif';
export const MUSE_TYPING_AVATAR_GIF =
  '/assets/aistudio/hvyrrXrjDhGG8DxWN62_f4e5b7a7.gif';

const RESERVED_ASSET_FILENAMES = [
  '02-portrait_meta-muse-charm_6a5ca4d3.gif',
  'hvyrrxrjdhgg8dxwn62_f4e5b7a7.gif',
  'jolly_profil_gif_da74bd09.gif',
  'jolly_laptopun__n_nde_yaz_yor_9527d24f.gif',
];

let gifsPreloaded = false;

/**
 * Prevents non-Muse users from spoofing Muse's reserved animated GIF assets
 * via arbitrary profile avatar URLs.
 */
export function isMuseReservedAssetUrl(url?: string | null): boolean {
  if (!url) return false;
  const normalized = url.trim().toLowerCase();
  if (!normalized) return false;
  return RESERVED_ASSET_FILENAMES.some((name) => normalized.includes(name));
}

function isMissingLookupRpcError(err: {
  code?: string;
  message?: string;
}): boolean {
  const code = (err.code ?? '').toUpperCase();
  const message = (err.message ?? '').toLowerCase();
  return (
    code === '42883' ||
    code === 'PGRST202' ||
    message.includes('get_muse_account_user_id') &&
      (message.includes('does not exist') ||
        message.includes('could not find the function'))
  );
}

/**
 * Resolves Muse's user UUID via a lightweight read-only RPC so no email
 * addresses are ever leaked to clients.
 */
export async function fetchMuseAccountUserId(): Promise<string | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.rpc('get_muse_account_user_id');
    if (error) {
      if (!isMissingLookupRpcError(error)) {
        console.warn('[Talko] Muse account lookup error:', error.message);
      }
      return null;
    }
    return typeof data === 'string' && data.trim().length > 0
      ? data.trim()
      : null;
  } catch {
    return null;
  }
}

/**
 * Warms the browser cache for both Muse GIFs once Muse's identity is confirmed
 * so idle -> typing transitions feel instantaneous without flicker.
 */
export function preloadMuseAvatarGifs(): void {
  if (gifsPreloaded || typeof window === 'undefined') return;
  gifsPreloaded = true;
  for (const src of [MUSE_IDLE_AVATAR_GIF, MUSE_TYPING_AVATAR_GIF]) {
    const img = new window.Image();
    img.decoding = 'async';
    img.src = src;
  }
}
