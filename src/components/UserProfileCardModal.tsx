import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  MessageSquarePlus,
  Shield,
  ShieldCheck,
  X,
} from 'lucide-react';
import { formatLastSeenStatus } from '../lib/presence';
import { fetchProfileById } from '../lib/profiles';
import type { UserDirectoryItem } from '../types/talko';
import { OfficialBadge } from './OfficialBadge';
import { PresenceDot } from './PresenceDot';
import { UserAvatar } from './UserAvatar';
import { VerifiedBadge } from './VerifiedBadge';
import {
  CosmeticAvatarFrame,
  CosmeticProfileBadge,
  CosmeticProfileCover,
} from './WinterCosmeticDecor';

interface UserProfileCardModalProps {
  open: boolean;
  user: UserDirectoryItem | null;
  isOnline?: boolean;
  verifiedBadgeUrl?: string | null;
  onClose: () => void;
  onOpenDirectChat: (user: UserDirectoryItem) => void;
  onProfileRefreshed?: (user: UserDirectoryItem) => void;
  onProfileUnavailable?: (userId: string) => void;
}

function formatJoinedDate(isoDate?: string | null): string | null {
  if (!isoDate) return null;
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export const UserProfileCardModal: React.FC<UserProfileCardModalProps> = ({
  open,
  user,
  isOnline = false,
  verifiedBadgeUrl = null,
  onClose,
  onOpenDirectChat,
  onProfileRefreshed,
  onProfileUnavailable,
}) => {
  const [liveUser, setLiveUser] = useState<UserDirectoryItem | null>(user);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [nowTick, setNowTick] = useState(() => new Date());
  const onProfileRefreshedRef = useRef(onProfileRefreshed);
  const onProfileUnavailableRef = useRef(onProfileUnavailable);

  onProfileRefreshedRef.current = onProfileRefreshed;
  onProfileUnavailableRef.current = onProfileUnavailable;

  useEffect(() => {
    setLiveUser(user);
    setFetchError(null);
    setUnavailable(false);
  }, [user]);

  useEffect(() => {
    if (!open || isOnline) return;
    setNowTick(new Date());
    const timer = window.setInterval(() => {
      setNowTick(new Date());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [open, isOnline]);

  useEffect(() => {
    if (!open || !user?.id) {
      setLoading(false);
      return;
    }

    let active = true;
    const targetUserId = user.id;
    setLoading(true);
    setFetchError(null);
    setUnavailable(false);

    void (async () => {
      try {
        const res = await fetchProfileById(targetUserId);
        if (!active) return;

        if (res.user) {
          setLiveUser(res.user);
          setUnavailable(false);
          onProfileRefreshedRef.current?.(res.user);
        } else if (res.error) {
          setFetchError(res.error);
          if (res.error === 'Kullanıcı profili bulunamadı.') {
            setUnavailable(true);
            onProfileUnavailableRef.current?.(targetUserId);
          }
        }
      } catch {
        if (!active) return;
        setFetchError('Profil bilgileri yüklenirken bağlantı hatası oluştu.');
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [open, user?.id]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open || !liveUser) return null;

  const isOfficial = Boolean(
    liveUser.isOfficial || liveUser.accountType === 'official'
  );
  const trimmedDisplayName = liveUser.displayName?.trim() || '';
  const trimmedUsername = liveUser.username?.trim() || '';
  const trimmedAbout = liveUser.about?.trim() || '';
  const joinedDateLabel = formatJoinedDate(liveUser.createdAt);
  const statusInfo = formatLastSeenStatus({
    isOnline,
    lastSeenAt: liveUser.lastSeenAt,
    now: nowTick,
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-profile-card-title"
    >
      <div
        className="w-full sm:max-w-md max-h-[90dvh] flex flex-col bg-white dark:bg-gray-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-gray-100 dark:border-gray-800 overflow-hidden transition-colors"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-100 dark:border-gray-800 shrink-0">
          <div className="flex items-center gap-2">
            <h2
              id="user-profile-card-title"
              className="font-display text-base font-semibold text-gray-900 dark:text-white"
            >
              Profil Kartı
            </h2>
            {loading && (
              <Loader2
                aria-label="Profil bilgileri yenileniyor"
                className="w-3.5 h-3.5 animate-spin text-[#0066FF] dark:text-blue-400"
              />
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Profil kartını kapat"
            className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-full text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Card Body */}
        <div className="overflow-y-auto talko-scroll">
          <CosmeticProfileCover
            profileTheme={liveUser.equippedProfileTheme}
            heightClass="h-24"
          />

          <div className="px-5 pb-6">
            <div className="-mt-12 mb-4">
              <div className="relative inline-block">
                <CosmeticAvatarFrame
                  size="2xl"
                  avatarFrame={liveUser.equippedAvatarFrame}
                  avatarEffect={liveUser.equippedAvatarEffect}
                  innerClassName="bg-blue-100 dark:bg-gray-800 border-4 border-white dark:border-gray-900 text-[#0066FF] dark:text-blue-400 shadow-sm"
                >
                  <UserAvatar
                    src={liveUser.avatarUrl}
                    alt={trimmedDisplayName || trimmedUsername || 'Kullanıcı'}
                    iconClassName="w-10 h-10"
                    iconStrokeWidth={1.75}
                  />
                </CosmeticAvatarFrame>
                {!isOfficial && (
                  <PresenceDot
                    isOnline={statusInfo.isOnline}
                    size="lg"
                    className="absolute bottom-0.5 right-0.5 z-10"
                  />
                )}
              </div>
            </div>

            {fetchError && !trimmedDisplayName && (
              <div
                role="alert"
                className="mb-4 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-3 flex items-start gap-2 text-xs text-red-700 dark:text-red-300"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{fetchError}</span>
              </div>
            )}

            <div className="space-y-1.5 min-w-0">
              {trimmedDisplayName && (
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <h3 className="font-display text-xl font-bold text-gray-900 dark:text-white break-words [overflow-wrap:anywhere]">
                    {trimmedDisplayName}
                  </h3>
                  {isOfficial ? (
                    <OfficialBadge isOfficial size="md" />
                  ) : (
                    <VerifiedBadge
                      isVerified={liveUser.isVerified}
                      badgeUrl={verifiedBadgeUrl}
                      size="md"
                    />
                  )}
                  <CosmeticProfileBadge
                    profileBadge={liveUser.equippedProfileBadge}
                    size="md"
                  />
                  {liveUser.role === 'admin' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-gray-900 text-white dark:bg-blue-600">
                      <ShieldCheck className="w-3 h-3" />
                      Yönetici
                    </span>
                  )}
                  {liveUser.role === 'moderator' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-100 text-[#0066FF] dark:bg-blue-950/60 dark:text-blue-300">
                      <Shield className="w-3 h-3" />
                      Moderatör
                    </span>
                  )}
                </div>
              )}

              {trimmedUsername && (
                <p className="text-sm font-medium text-[#0066FF] dark:text-blue-400 break-words [overflow-wrap:anywhere]">
                  @{trimmedUsername}
                </p>
              )}

              {isOfficial ? (
                <div className="pt-0.5">
                  <p className="text-xs font-semibold text-[#0066FF] dark:text-blue-400 inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>Resmî Hesap</span>
                  </p>
                </div>
              ) : (
                <p
                  className={`text-xs font-medium inline-flex items-center gap-1.5 ${
                    statusInfo.isOnline
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-gray-500 dark:text-gray-400'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      statusInfo.isOnline
                        ? 'bg-emerald-500'
                        : 'bg-gray-400 dark:bg-gray-500'
                    }`}
                  />
                  <span>{statusInfo.label}</span>
                </p>
              )}

              {joinedDateLabel && (
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Talko’ya katıldı: {joinedDateLabel}
                </p>
              )}

              {trimmedAbout && (
                <div className="pt-3 mt-3 border-t border-gray-100 dark:border-gray-800 space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                    Biyografi
                  </p>
                  <p className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                    {trimmedAbout}
                  </p>
                </div>
              )}
            </div>

            {unavailable && (
              <div
                role="alert"
                className="mt-4 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-3 flex items-start gap-2 text-xs text-red-700 dark:text-red-300"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Bu kullanıcı hesabı banlanmış veya şu anda kullanılamıyor. Özel
                  sohbet başlatılamaz.
                </span>
              </div>
            )}

            <div className="pt-6 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <button
                type="button"
                disabled={unavailable}
                onClick={() => onOpenDirectChat(liveUser)}
                className="flex-1 min-h-[46px] px-5 py-2.5 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] active:scale-[0.99] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066FF]"
              >
                <MessageSquarePlus className="w-4 h-4 shrink-0" />
                <span>Özel Sohbeti Aç</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="min-h-[46px] px-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 text-sm font-semibold text-gray-700 dark:text-gray-200 transition-colors cursor-pointer"
              >
                Kapat
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
