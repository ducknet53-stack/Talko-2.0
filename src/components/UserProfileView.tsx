import React from 'react';
import { ArrowLeft, MessageSquarePlus } from 'lucide-react';
import type { UserDirectoryItem } from '../types/talko';
import { UserAvatar } from './UserAvatar';
import {
  CosmeticAvatarFrame,
  CosmeticProfileBadge,
  CosmeticProfileCover,
} from './WinterCosmeticDecor';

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
            <CosmeticProfileCover
              profileTheme={user?.equippedProfileTheme}
              heightClass="h-24"
            />

            <div className="px-5 pb-6">
              <div className="-mt-12 mb-4">
                <CosmeticAvatarFrame
                  size="2xl"
                  avatarFrame={user?.equippedAvatarFrame}
                  avatarEffect={user?.equippedAvatarEffect}
                  innerClassName="bg-blue-100 dark:bg-gray-800 border-4 border-white dark:border-gray-900 text-[#0066FF] dark:text-blue-400 shadow-sm"
                >
                  <UserAvatar
                    src={user?.avatarUrl}
                    alt={displayName}
                    iconClassName="w-10 h-10"
                    iconStrokeWidth={1.75}
                  />
                </CosmeticAvatarFrame>
              </div>

              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <h3 className="font-display text-xl font-bold text-gray-900 dark:text-white break-words [overflow-wrap:anywhere]">
                    {displayName}
                  </h3>
                  <CosmeticProfileBadge
                    profileBadge={user?.equippedProfileBadge}
                    size="md"
                  />
                </div>
                <p className="text-sm font-medium text-[#0066FF] dark:text-blue-400 break-words [overflow-wrap:anywhere]">
                  @{username}
                </p>
                <p className="text-sm text-gray-600 dark:text-gray-400 pt-2 leading-relaxed break-words [overflow-wrap:anywhere]">
                  {about}
                </p>
              </div>

              <div className="pt-5">
                <button
                  type="button"
                  onClick={() => onStartChat(user)}
                  className="w-full min-h-[46px] px-5 py-2.5 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] active:scale-[0.99] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066FF]"
                >
                  <MessageSquarePlus className="w-4 h-4 shrink-0" />
                  <span>Sohbet Başlat</span>
                </button>
              </div>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
};
