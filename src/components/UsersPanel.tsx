import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ChevronRight,
  Loader2,
  Megaphone,
  Search,
  Shield,
  ShieldCheck,
  Snowflake,
  UserSearch,
  UserX,
  X,
} from 'lucide-react';
import { formatLastSeenStatus } from '../lib/presence';
import type {
  ProfileRecord,
  UserDirectoryItem,
  UserRole,
} from '../types/talko';
import { OfficialBadge } from './OfficialBadge';
import { PresenceDot } from './PresenceDot';
import { TalkoLogo } from './TalkoLogo';
import { UserAvatar } from './UserAvatar';
import { VerifiedBadge } from './VerifiedBadge';
import {
  CosmeticAvatarFrame,
  CosmeticProfileBadge,
} from './WinterCosmeticDecor';

interface UsersPanelProps {
  users: UserDirectoryItem[];
  ownProfile: ProfileRecord | null;
  userRole?: UserRole;
  canSendAnnouncements?: boolean;
  verifiedBadgeUrl?: string | null;
  onlineUserIds?: Set<string>;
  loading: boolean;
  error: string | null;
  hasPublicWinterFestival?: boolean;
  onOpenWinterFestival?: () => void;
  onOpenOwnProfile: () => void;
  onOpenStaffPanel?: () => void;
  onOpenAnnouncementPanel?: () => void;
  onSelectUserProfile: (user: UserDirectoryItem) => void;
}

export const UsersPanel: React.FC<UsersPanelProps> = React.memo(
  ({
    users,
    ownProfile,
    userRole = 'user',
    canSendAnnouncements = false,
    verifiedBadgeUrl = null,
    onlineUserIds,
    loading,
    error,
    hasPublicWinterFestival = false,
    onOpenWinterFestival,
    onOpenOwnProfile,
    onOpenStaffPanel,
    onOpenAnnouncementPanel,
    onSelectUserProfile,
  }) => {
    const [query, setQuery] = useState('');
    const [nowTick, setNowTick] = useState(() => new Date());
    const normalizedQuery = query.trim().toLocaleLowerCase('tr-TR');

    useEffect(() => {
      const timer = window.setInterval(() => {
        setNowTick(new Date());
      }, 60_000);
      return () => window.clearInterval(timer);
    }, []);

    const filteredUsers = useMemo(() => {
      if (!normalizedQuery) return users;
      return users.filter(
        (user) =>
          user.displayName.toLocaleLowerCase('tr-TR').includes(normalizedQuery) ||
          user.username.toLocaleLowerCase('tr-TR').includes(normalizedQuery)
      );
    }, [users, normalizedQuery]);

    const isStaff = userRole === 'admin' || userRole === 'moderator';

    return (
      <section
        aria-label="Kullanıcılar"
        className="flex flex-col h-full min-h-0 bg-white dark:bg-gray-900 transition-colors"
      >
        <header className="h-14 shrink-0 px-3 sm:px-4 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between gap-1.5">
          <TalkoLogo size={28} showWordmark />

          <div className="flex items-center gap-1.5 shrink-0">
            {canSendAnnouncements && onOpenAnnouncementPanel && (
              <button
                type="button"
                onClick={onOpenAnnouncementPanel}
                aria-label="Duyuru Gönderme Paneli"
                title="Duyuru Gönderme Paneli"
                className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Megaphone className="w-3.5 h-3.5 shrink-0" />
                <span>Duyuru</span>
              </button>
            )}

            {isStaff && onOpenStaffPanel && (
              <button
                type="button"
                onClick={onOpenStaffPanel}
                aria-label={
                  userRole === 'admin' ? 'Yönetici Paneli' : 'Moderatör Paneli'
                }
                title={
                  userRole === 'admin' ? 'Yönetici Paneli' : 'Moderatör Paneli'
                }
                className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-gray-900 hover:bg-gray-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
              >
                {userRole === 'admin' ? (
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Shield className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{userRole === 'admin' ? 'Yönetim' : 'Mod'}</span>
              </button>
            )}

            {hasPublicWinterFestival && onOpenWinterFestival && (
              <button
                type="button"
                onClick={onOpenWinterFestival}
                aria-label="Kar Festivali"
                title="❄️ Kar Festivali"
                className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 hover:brightness-105 text-white text-xs font-semibold inline-flex items-center gap-1 shadow-2xs transition-all cursor-pointer whitespace-nowrap"
              >
                <Snowflake className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden min-[380px]:inline">Festival</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenOwnProfile}
              aria-label="Profilim ve tema ayarları"
              title={ownProfile?.display_name || 'Profilim'}
              className="rounded-full transition-opacity hover:opacity-90 cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066FF]"
            >
              <CosmeticAvatarFrame
                size="sm"
                avatarFrame={ownProfile?.equipped_avatar_frame}
                avatarEffect={ownProfile?.equipped_avatar_effect}
                innerClassName="bg-blue-100 dark:bg-blue-900/40 text-[#0066FF] dark:text-blue-400"
              >
                <UserAvatar
                  src={ownProfile?.avatar_url}
                  alt={ownProfile?.display_name || 'Profilim'}
                  iconClassName="w-5 h-5"
                />
              </CosmeticAvatarFrame>
            </button>
          </div>
        </header>

        <div className="px-4 pt-3.5 pb-3 space-y-2.5 shrink-0 border-b border-gray-100 dark:border-gray-800">
          <div className="flex items-baseline justify-between gap-2">
            <h1 className="font-display text-lg font-bold tracking-tight text-gray-900 dark:text-white">
              Kullanıcılar
            </h1>
            <span className="text-xs text-gray-500 dark:text-gray-400 tabular-nums">
              {filteredUsers.length} kişi
            </span>
          </div>

          <div className="relative flex items-center">
            <Search
              className="w-4 h-4 text-gray-400 dark:text-gray-500 absolute left-3.5 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Kullanıcı ara..."
              aria-label="Kullanıcı ara"
              className="w-full h-11 pl-10 pr-10 rounded-xl bg-gray-50 dark:bg-gray-800 border border-transparent text-sm text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:outline-none focus:bg-white dark:focus:bg-gray-900 focus:ring-2 focus:ring-[#0066FF] transition-all"
            />
            {query.length > 0 && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Aramayı temizle"
                className="min-w-[44px] min-h-[44px] absolute right-0 flex items-center justify-center text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto talko-scroll p-2.5 space-y-3">
          {loading ? (
            <div className="py-10 flex flex-col items-center justify-center gap-2 text-gray-500 dark:text-gray-400">
              <Loader2 className="w-5 h-5 animate-spin text-[#0066FF] dark:text-blue-400" />
              <span className="text-xs">Kullanıcılar yükleniyor...</span>
            </div>
          ) : error ? (
            <div className="rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 p-4 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-300 mx-1">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          ) : filteredUsers.length > 0 ? (
            <div className="space-y-1.5">
              {filteredUsers.map((user) => {
                const isOfficial = Boolean(user.isOfficial);
                const statusInfo = formatLastSeenStatus({
                  isOnline: Boolean(onlineUserIds?.has(user.id)),
                  lastSeenAt: user.lastSeenAt,
                  now: nowTick,
                });

                return (
                  <button
                    key={user.id}
                    type="button"
                    onClick={() => onSelectUserProfile(user)}
                    className="w-full flex items-center gap-3 p-3 rounded-xl border border-gray-100 dark:border-gray-800 hover:bg-blue-50/70 dark:hover:bg-blue-950/30 hover:border-blue-200 dark:hover:border-blue-900/50 transition-colors text-left min-w-0 cursor-pointer"
                  >
                    <div className="relative shrink-0">
                      <CosmeticAvatarFrame
                        size="md"
                        avatarFrame={user.equippedAvatarFrame}
                        avatarEffect={user.equippedAvatarEffect}
                        innerClassName="bg-blue-100 dark:bg-blue-900/30 text-[#0066FF] dark:text-blue-400"
                      >
                        <UserAvatar
                          src={user.avatarUrl}
                          alt={user.displayName}
                          iconClassName="w-5 h-5"
                        />
                      </CosmeticAvatarFrame>
                      {!isOfficial && (
                        <PresenceDot
                          isOnline={statusInfo.isOnline}
                          size="sm"
                          className="absolute -bottom-0.5 -right-0.5 z-10"
                        />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1 min-w-0">
                        <p className="font-semibold text-sm text-gray-900 dark:text-gray-100 truncate">
                          {user.displayName}
                        </p>
                        {isOfficial ? (
                          <OfficialBadge isOfficial size="xs" />
                        ) : (
                          <VerifiedBadge
                            isVerified={user.isVerified}
                            badgeUrl={verifiedBadgeUrl}
                            size="xs"
                          />
                        )}
                        <CosmeticProfileBadge
                          profileBadge={user.equippedProfileBadge}
                          size="xs"
                        />
                      </div>
                      <p className="text-xs text-[#0066FF] dark:text-blue-400 truncate">
                        @{user.username}
                      </p>
                      <p
                        className={`text-[11px] font-medium truncate mt-0.5 ${
                          isOfficial
                            ? 'text-[#0066FF] dark:text-blue-400'
                            : statusInfo.isOnline
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-gray-500 dark:text-gray-400'
                        }`}
                      >
                        {isOfficial ? 'Resmî Hesap' : statusInfo.label}
                      </p>
                    </div>
                    <ChevronRight className="w-4 h-4 text-gray-400 shrink-0" />
                  </button>
                );
              })}
            </div>
          ) : normalizedQuery ? (
            <div className="rounded-2xl border border-gray-100 dark:border-gray-800 bg-gray-50 dark:bg-gray-800/40 p-6 text-center space-y-2 mx-1">
              <div className="w-11 h-11 rounded-2xl bg-blue-100 dark:bg-blue-900/30 text-[#0066FF] dark:text-blue-400 flex items-center justify-center mx-auto">
                <UserX className="w-5 h-5" />
              </div>
              <p className="font-display text-sm font-semibold text-gray-900 dark:text-white">
                Kullanıcı bulunamadı
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400 break-words [overflow-wrap:anywhere]">
                “{query.trim()}” ile eşleşen bir kullanıcı yok.
              </p>
            </div>
          ) : (
            <div className="rounded-2xl border border-gray-100 dark:border-gray-800 bg-gray-50 dark:bg-gray-800/40 p-5 text-center space-y-2 mx-1">
              <div className="w-11 h-11 rounded-2xl bg-blue-100 dark:bg-blue-900/30 text-[#0066FF] dark:text-blue-400 flex items-center justify-center mx-auto">
                <UserSearch className="w-5 h-5" />
              </div>
              <p className="font-display text-sm font-semibold text-gray-900 dark:text-white">
                Kayıtlı başka kullanıcı bulunmuyor
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400 max-w-[28ch] mx-auto">
                Yeni kullanıcılar kayıt olduğunda profilleri burada görünür.
              </p>
            </div>
          )}
        </div>
      </section>
    );
  }
);

UsersPanel.displayName = 'UsersPanel';
