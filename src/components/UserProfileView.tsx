import React, { useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, MessageSquarePlus } from 'lucide-react';
import { fetchUserPublicGiftShowcase } from '../lib/gifts';
import type {
  PublicGiftShowcaseItem,
  UserDirectoryItem,
} from '../types/talko';
import { ProfileGiftShowcase } from './ProfileGiftShowcase';
import { TalkoProfileShowcase } from './TalkoProfileShowcase';

interface UserProfileViewProps {
  user: UserDirectoryItem | null;
  onBack: () => void;
  onStartChat: (user: UserDirectoryItem | null) => void;
}

export const UserProfileView: React.FC<UserProfileViewProps> = ({
  user,
  onBack,
  onStartChat,
}) => {
  const displayName = user?.displayName ?? 'Kullanıcı Adı';
  const username = user?.username ?? 'kullanici_adi';
  const about = user?.about ?? 'Merhaba! Talko kullanıyorum.';
  const isBanned = Boolean(user?.isBanned);
  const isDeleted = Boolean(user?.isDeleted);
  const chatDisabled = isBanned || isDeleted;
  const targetUserId = user?.id ?? null;

  const [showcaseItems, setShowcaseItems] = useState<PublicGiftShowcaseItem[]>(
    []
  );

  useEffect(() => {
    if (!targetUserId || chatDisabled) {
      setShowcaseItems([]);
      return;
    }

    let active = true;
    setShowcaseItems([]);

    void fetchUserPublicGiftShowcase(targetUserId).then((items) => {
      if (active) {
        setShowcaseItems(items);
      }
    });

    return () => {
      active = false;
    };
  }, [targetUserId, chatDisabled]);

  return (
    <section
      aria-label="Kullanıcı Profili"
      className="flex flex-col h-full min-h-0 min-w-0 bg-slate-50 dark:bg-gray-950 transition-colors"
    >
      <header className="h-14 shrink-0 px-3 sm:px-5 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Geri dön"
          className="min-w-[44px] min-h-[44px] -ml-1.5 flex items-center justify-center rounded-full text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>

        <h2 className="font-display text-base font-semibold text-gray-900 dark:text-white truncate">
          Kullanıcı Profili
        </h2>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto talko-scroll px-4 sm:px-6 py-6">
        <div className="max-w-lg mx-auto space-y-4">
          <article className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 overflow-hidden shadow-xs">
            <TalkoProfileShowcase
              variant="card"
              displayName={displayName}
              username={username}
              about={about}
              avatarUrl={user?.avatarUrl}
              userId={user?.id}
              isOfficial={Boolean(
                user?.isOfficial || user?.accountType === 'official'
              )}
              isVerified={user?.isVerified}
              role={user?.role ?? null}
              showPresence={false}
              cosmetics={{
                avatarFrame: user?.equippedAvatarFrame ?? null,
                profileBadge: user?.equippedProfileBadge ?? null,
                avatarEffect: user?.equippedAvatarEffect ?? null,
                profileTheme: user?.equippedProfileTheme ?? null,
              }}
            >
              {chatDisabled && (
                <div
                  role="alert"
                  className="mt-4 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-3 flex items-start gap-2 text-xs text-red-700 dark:text-red-300"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    {isDeleted
                      ? 'Bu kullanıcı hesabı silinmiş veya artık kullanılamıyor. Özel sohbet başlatılamaz.'
                      : 'Bu kullanıcı banlandığı için özel sohbet başlatılamaz ve mesaj gönderilemez.'}
                  </span>
                </div>
              )}

              {!chatDisabled && showcaseItems.length > 0 && (
                <ProfileGiftShowcase
                  items={showcaseItems}
                  title="Profil Vitrini"
                />
              )}

              <div className="pt-5">
                <button
                  type="button"
                  disabled={chatDisabled}
                  onClick={() => {
                    if (chatDisabled) return;
                    onStartChat(user);
                  }}
                  className="w-full min-h-[46px] px-5 py-2.5 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] active:scale-[0.99] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066FF]"
                >
                  <MessageSquarePlus className="w-4 h-4 shrink-0" />
                  <span>Özel Sohbeti Aç</span>
                </button>
              </div>
            </TalkoProfileShowcase>
          </article>
        </div>
      </div>
    </section>
  );
};
