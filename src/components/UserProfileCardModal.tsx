import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  MessageSquarePlus,
  X,
} from 'lucide-react';
import { fetchUserPublicGiftShowcase } from '../lib/gifts';
import { formatLastSeenStatus } from '../lib/presence';
import { fetchProfileById } from '../lib/profiles';
import type {
  PublicGiftShowcaseItem,
  UserDirectoryItem,
} from '../types/talko';
import { ProfileGiftShowcase } from './ProfileGiftShowcase';
import {
  formatTalkoJoinedDate,
  TalkoProfileShowcase,
} from './TalkoProfileShowcase';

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
  const [isBanned, setIsBanned] = useState(Boolean(user?.isBanned));
  const [isDeleted, setIsDeleted] = useState(Boolean(user?.isDeleted));
  const [showcaseItems, setShowcaseItems] = useState<PublicGiftShowcaseItem[]>(
    []
  );
  const [nowTick, setNowTick] = useState(() => new Date());
  const onProfileRefreshedRef = useRef(onProfileRefreshed);
  const onProfileUnavailableRef = useRef(onProfileUnavailable);

  onProfileRefreshedRef.current = onProfileRefreshed;
  onProfileUnavailableRef.current = onProfileUnavailable;

  const lastUserIdRef = useRef<string | null>(user?.id ?? null);

  useEffect(() => {
    const nextUserId = user?.id ?? null;
    const isDifferentUser = lastUserIdRef.current !== nextUserId;
    lastUserIdRef.current = nextUserId;

    setLiveUser(user);
    setFetchError(null);
    setIsBanned(Boolean(user?.isBanned));
    setIsDeleted(Boolean(user?.isDeleted));
    if (isDifferentUser || user?.isBanned || user?.isDeleted) {
      setShowcaseItems([]);
    }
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
    setIsBanned(Boolean(user.isBanned));
    setIsDeleted(Boolean(user.isDeleted));

    void (async () => {
      try {
        const [res, showcase] = await Promise.all([
          fetchProfileById(targetUserId),
          user.isBanned || user.isDeleted
            ? Promise.resolve<PublicGiftShowcaseItem[]>([])
            : fetchUserPublicGiftShowcase(targetUserId),
        ]);
        if (!active) return;

        if (res.user) {
          const bannedNow = Boolean(res.isBanned ?? res.user.isBanned);
          const deletedNow = Boolean(res.isDeleted ?? res.user.isDeleted);
          const enriched: UserDirectoryItem = {
            ...res.user,
            isBanned: bannedNow,
            isDeleted: deletedNow,
          };
          setLiveUser(enriched);
          setIsBanned(bannedNow);
          setIsDeleted(deletedNow);
          setShowcaseItems(bannedNow || deletedNow ? [] : showcase);
          onProfileRefreshedRef.current?.(enriched);
          if (deletedNow) {
            onProfileUnavailableRef.current?.(targetUserId);
          }
        } else if (res.error) {
          setFetchError(res.error);
          const deletedNow = Boolean(
            res.isDeleted || res.error === 'Kullanıcı profili bulunamadı.'
          );
          const bannedNow = Boolean(res.isBanned);
          setIsDeleted(deletedNow);
          setIsBanned(bannedNow);
          setShowcaseItems([]);
          if (deletedNow) {
            onProfileUnavailableRef.current?.(targetUserId);
          }
        }
      } catch {
        if (!active) return;
        setFetchError('Profil bilgileri yüklenirken bağlantı hatası oluştu.');
        setShowcaseItems([]);
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [open, user?.id, user?.isBanned, user?.isDeleted]);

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
  const joinedDateLabel = formatTalkoJoinedDate(liveUser.createdAt);
  const unavailable = isBanned || isDeleted;
  const dmButtonDisabled = unavailable || loading;
  const statusInfo = formatLastSeenStatus({
    isOnline: unavailable ? false : isOnline,
    lastSeenAt: unavailable ? null : liveUser.lastSeenAt,
    now: nowTick,
  });

  const warningMessage = isDeleted
    ? 'Bu kullanıcı hesabı silinmiş veya artık kullanılamıyor. Özel sohbet başlatılamaz.'
    : isBanned
      ? 'Bu kullanıcı banlandığı için özel sohbet başlatılamaz ve mesaj gönderilemez.'
      : null;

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
          <TalkoProfileShowcase
            variant="card"
            displayName={trimmedDisplayName || trimmedUsername || 'Kullanıcı'}
            showDisplayName={Boolean(trimmedDisplayName)}
            username={trimmedUsername}
            about={trimmedAbout}
            avatarUrl={isDeleted ? null : liveUser.avatarUrl}
            userId={liveUser.id}
            isOfficial={isOfficial}
            isVerified={unavailable ? false : liveUser.isVerified}
            verifiedBadgeUrl={verifiedBadgeUrl}
            role={unavailable ? null : liveUser.role ?? null}
            cosmetics={{
              avatarFrame: liveUser.equippedAvatarFrame ?? null,
              profileBadge: liveUser.equippedProfileBadge ?? null,
              avatarEffect: liveUser.equippedAvatarEffect ?? null,
              profileTheme: liveUser.equippedProfileTheme ?? null,
            }}
            isOnline={statusInfo.isOnline}
            statusLabel={statusInfo.label}
            joinedDateLabel={joinedDateLabel}
            showPresence={!unavailable}
            belowAvatarSlot={
              fetchError && !trimmedDisplayName && !warningMessage ? (
                <div
                  role="alert"
                  className="mb-4 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-3 flex items-start gap-2 text-xs text-red-700 dark:text-red-300"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{fetchError}</span>
                </div>
              ) : undefined
            }
          >
            {warningMessage && (
              <div
                role="alert"
                className="mt-4 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-3 flex items-start gap-2 text-xs text-red-700 dark:text-red-300"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{warningMessage}</span>
              </div>
            )}

            {!unavailable && showcaseItems.length > 0 && (
              <ProfileGiftShowcase items={showcaseItems} />
            )}

            <div className="pt-6 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <button
                type="button"
                disabled={dmButtonDisabled}
                onClick={() => {
                  if (dmButtonDisabled) return;
                  onOpenDirectChat({
                    ...liveUser,
                    isBanned,
                    isDeleted,
                  });
                }}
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
          </TalkoProfileShowcase>
        </div>
      </div>
    </div>
  );
};
