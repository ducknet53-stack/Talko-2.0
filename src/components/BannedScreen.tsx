import React, { useState } from 'react';
import {
  Ban,
  CalendarClock,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import {
  formatModerationDateTime,
  formatModerationDuration,
} from '../lib/moderation';
import type { ActiveBanInfo } from '../types/talko';
import { TalkoLogo } from './TalkoLogo';

interface BannedScreenProps {
  ban: ActiveBanInfo;
  userEmail?: string | null;
  onRefreshStatus: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

export const BannedScreen: React.FC<BannedScreenProps> = ({
  ban,
  userEmail,
  onRefreshStatus,
  onSignOut,
}) => {
  const [refreshing, setRefreshing] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const isPermanentBan = ban.isPermanent || !ban.expiresAt;
  const durationLabel = isPermanentBan
    ? 'Kalıcı ban'
    : formatModerationDuration(ban.durationMinutes, false);

  const handleRefresh = async () => {
    if (refreshing || signingOut) return;
    setRefreshing(true);
    try {
      await onRefreshStatus();
    } finally {
      setRefreshing(false);
    }
  };

  const handleSignOut = async () => {
    if (signingOut || refreshing) return;
    setSigningOut(true);
    try {
      await onSignOut();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="min-h-dvh w-full bg-slate-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100 flex flex-col items-center justify-center p-4 sm:p-6 transition-colors">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-gray-900 border border-red-200/80 dark:border-red-900/50 shadow-xl overflow-hidden">
        <div className="px-6 py-5 bg-red-50/80 dark:bg-red-950/30 border-b border-red-100 dark:border-red-900/40 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-red-100 dark:bg-red-900/50 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
              <Ban className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-lg font-bold text-gray-900 dark:text-white">
                Hesabın Banlandı
              </h1>
              <p className="text-xs text-red-700 dark:text-red-300 truncate">
                Talko erişimin yönetici tarafından kısıtlandı
              </p>
            </div>
          </div>

          <TalkoLogo size={30} showWordmark={false} />
        </div>

        <div className="p-6 space-y-4">
          {userEmail && (
            <p className="text-xs text-gray-500 dark:text-gray-400 break-words">
              Oturum hesabı:{' '}
              <span className="font-semibold text-gray-800 dark:text-gray-200">
                {userEmail}
              </span>
            </p>
          )}

          <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/80 dark:bg-gray-800/50 p-4 space-y-3 text-sm">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                  Ban Nedeni
                </p>
                <p className="text-sm font-medium text-gray-900 dark:text-gray-100 mt-0.5 break-words [overflow-wrap:anywhere]">
                  {ban.reason}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-gray-200/70 dark:border-gray-700/60">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                  Ban Süresi
                </p>
                <p className="text-xs font-semibold text-red-600 dark:text-red-400 mt-0.5">
                  {durationLabel}
                </p>
              </div>

              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                  İşlem Tarihi
                </p>
                <p className="text-xs font-medium text-gray-700 dark:text-gray-300 mt-0.5">
                  {formatModerationDateTime(ban.createdAt)}
                </p>
              </div>
            </div>

            <div className="pt-2 border-t border-gray-200/70 dark:border-gray-700/60 flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
              <CalendarClock className="w-4 h-4 text-[#0066FF] dark:text-blue-400 shrink-0" />
              {isPermanentBan ? (
                <span>
                  Bitiş tarihi:{' '}
                  <strong className="font-semibold text-red-600 dark:text-red-400">
                    Kalıcı ban
                  </strong>
                </span>
              ) : (
                <span>
                  Bitiş tarihi:{' '}
                  <strong className="font-semibold text-gray-900 dark:text-white">
                    {formatModerationDateTime(ban.expiresAt)}
                  </strong>
                </span>
              )}
            </div>
          </div>

          <p className="text-xs leading-relaxed text-gray-500 dark:text-gray-400">
            Ban süren dolduğunda veya yönetici tarafından banın kaldırıldığında
            “Durumu Yenile” butonuna basarak Talko’ya yeniden erişebilirsin.
          </p>

          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <button
              type="button"
              disabled={refreshing || signingOut}
              onClick={() => void handleRefresh()}
              className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
            >
              {refreshing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
              <span>Durumu Yenile</span>
            </button>

            <button
              type="button"
              disabled={signingOut || refreshing}
              onClick={() => void handleSignOut()}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 text-sm font-semibold text-gray-700 dark:text-gray-200 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
            >
              {signingOut ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <LogOut className="w-4 h-4" />
              )}
              <span>Çıkış Yap</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
