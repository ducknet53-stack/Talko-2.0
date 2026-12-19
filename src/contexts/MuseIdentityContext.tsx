import { createContext, useContext } from 'react';

/**
 * Verified UUID of the Muse account (muse@gmail.com), resolved strictly via
 * the read-only get_muse_account_user_id() RPC (or Muse's own JWT session).
 */
export const MuseIdentityContext = createContext<string | null>(null);

export function useMuseUserId(): string | null {
  return useContext(MuseIdentityContext);
}
