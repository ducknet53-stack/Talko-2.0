import React, { useMemo } from 'react';
import {
  AlertCircle,
  ChevronRight,
  Loader2,
  Megaphone,
  MessageCircle,
  MessageSquarePlus,
  Plus,
  Search,
  Shield,
  ShieldCheck,
  Snowflake,
  Sparkles,
  X,
} from 'lucide-react';
import { sortChatsByLatest } from '../lib/messages';
import type {
  ChatSummary,
  ProfileRecord,
  UserDirectoryItem,
  UserRole,
} from '../types/talko';
import { AvatarWithPresence } from './AvatarWithPresence';
import { OfficialBadge } from './OfficialBadge';
import { TalkoAiAvatar } from './TalkoAiAvatar';
import { TalkoLogo } from './TalkoLogo';
import { UserAvatar } from './UserAvatar';
import { VerifiedBadge } from './VerifiedBadge';
import {
  CosmeticAvatarFrame,
  CosmeticProfileBadge,
} from './WinterCosmeticDecor';

interface ChatsPanelProps {
  chats: ChatSummary[];
  selectedChatId?: string | null;
  museTypingChatId?: string | null;
  onlineUserIds?: Set<string>;
  loading?: boolean;
  error?: string | null;
  ownProfile: ProfileRecord | null;
  userRole?: UserRole;
  canSendAnnouncements?: boolean;
  verifiedBadgeUrl?: string | null;
  usersById?: Record<string, UserDirectoryItem>;
  hasPublicWinterFestival?: boolean;
  onOpenWinterFestival?: () => void;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  onOpenUsers: () => void;
  onOpenNewGroup: () => void;
  onOpenOwnProfile: () => void;
  onOpenStaffPanel?: () => void;
  onOpenAnnouncementPanel?: () => void;
  onSelectChat: (chat: ChatSummary) => void;
  isTalkoAiSelected?: boolean;
  onSelectTalkoAi?: () => void;
  isTalkoAiFounder?: boolean;
  onOpenFounderAiPanel?: () => void;
}

export const ChatsPanel: React.FC<ChatsPanelProps> = React.memo(
  ({
    chats,
    selectedChatId,
    museTypingChatId = null,
    onlineUserIds,
    loading = false,
    error = null,
    ownProfile,
    userRole = 'user',
    canSendAnnouncements = false,
    verifiedBadgeUrl = null,
    usersById,
    hasPublicWinterFestival = false,
    onOpenWinterFestival,
    searchQuery,
    onSearchChange,
    onOpenUsers,
    onOpenNewGroup,
    onOpenOwnProfile,
    onOpenStaffPanel,
    onOpenAnnouncementPanel,
    onSelectChat,
    isTalkoAiSelected = false,
    onSelectTalkoAi,
    isTalkoAiFounder = false,
    onOpenFounderAiPanel,
  }) => {
    const normalizedQuery = searchQuery.trim().toLocaleLowerCase('tr-TR');
    const sortedChats = useMemo(() => sortChatsByLatest(chats), [chats]);
    const filteredChats = useMemo(
      () =>
        normalizedQuery
          ? sortedChats.filter(
              (chat) =>
                chat.displayName
                  .toLocaleLowerCase('tr-TR')
                  .includes(normalizedQuery) ||
                (chat.username ?? '')
                  .toLocaleLowerCase('tr-TR')
                  .includes(normalizedQuery) ||
                (chat.lastMessagePreview ?? '')
                  .toLocaleLowerCase('tr-TR')
                  .includes(normalizedQuery)
            )
          : sortedChats,
      [normalizedQuery, sortedChats]
    );

    const isStaff = userRole === 'admin' || userRole === 'moderator';

    return (
      <section
        aria-label="Sohbetler"
        className="flex flex-col h-full min-h-0 bg-white dark:bg-gray-900 transition-colors"
      >
        {/* Header */}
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

            {!isStaff && isTalkoAiFounder && onOpenFounderAiPanel && (
              <button
                type="button"
                onClick={onOpenFounderAiPanel}
                aria-label="Talko Spark Görünümü"
                title="Talko Spark Görünümü"
                className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>Spark</span>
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
              onClick={onOpenNewGroup}
              aria-label="Yeni grup"
              title="Yeni grup"
              className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/50 dark:hover:bg-blue-900/50 text-[#0066FF] dark:text-blue-400 text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Yeni Grup</span>
            </button>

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
                  userId={ownProfile?.id}
                  iconClassName="w-5 h-5"
                />
              </CosmeticAvatarFrame>
            </button>
          </div>
        </header>

        {/* Title & Search */}
        <div className="px-4 pt-3.5 pb-3 space-y-2.5 shrink-0 border-b border-gray-100 dark:border-gray-800">
          <div className="flex items-center justify-between gap-2">
            <h1 className="font-display text-lg font-bold tracking-tight text-gray-900 dark:text-white">
              Sohbetler
            </h1>
            <button
              type="button"
              onClick={onOpenUsers}
              className="min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-semibold text-[#0066FF] dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
            >
              <MessageSquarePlus className="w-3.5 h-3.5 shrink-0" />
              <span>Sohbet Başlat</span>
            </button>
          </div>

          <div className="relative flex items-center">
            <Search
              className="w-4 h-4 text-gray-400 dark:text-gray-500 absolute left-3.5 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Sohbetlerde ara..."
              aria-label="Sohbetlerde ara"
              className="w-full h-11 pl-10 pr-10 rounded-xl bg-gray-50 dark:bg-gray-800 border border-transparent text-sm text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:outline-none focus:bg-white dark:focus:bg-gray-900 focus:ring-2 focus:ring-[#0066FF] transition-all"
            />
            {searchQuery.length > 0 && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Aramayı temizle"
                className="min-w-[44px] min-h-[44px] absolute right-0 flex items-center justify-center text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Dedicated Talko Spark Entry Area (separate from the chat list) */}
        {onSelectTalkoAi && (
          <div className="px-4 py-2.5 shrink-0 border-b border-gray-100 dark:border-gray-800 bg-white dark:bg-gray-900">
            <button
              type="button"
              onClick={onSelectTalkoAi}
              aria-label="Talko Spark sohbetini aç"
              className={`w-full flex items-center gap-3 p-2.5 rounded-2xl border transition-all text-left min-w-0 cursor-pointer group ${
                isTalkoAiSelected
                  ? 'bg-blue-50 dark:bg-blue-950/50 border-[#0066FF]/40 shadow-2xs'
                  : 'bg-slate-50/90 dark:bg-gray-800/50 border-gray-200/80 dark:border-gray-700/70 hover:bg-blue-50/70 dark:hover:bg-blue-950/30 hover:border-[#0066FF]/30'
              }`}
            >
              <TalkoAiAvatar
                size="md"
                className="ring-2 ring-[#0066FF]/20 dark:ring-blue-400/25 group-hover:scale-[1.03] transition-transform"
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={`font-display font-semibold text-sm truncate ${
                      isTalkoAiSelected
                        ? 'text-[#0066FF] dark:text-blue-300'
                        : 'text-gray-900 dark:text-white'
                    }`}
                  >
                    Talko Spark
                  </span>
                  <OfficialBadge isOfficial size="xs" />
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400 truncate mt-0.5">
                  Resmî Asistan · Sohbeti başlat
                </p>
              </div>
              <ChevronRight
                className={`w-4 h-4 shrink-0 transition-transform group-hover:translate-x-0.5 ${
                  isTalkoAiSelected
                    ? 'text-[#0066FF] dark:text-blue-300'
                    : 'text-gray-400 dark:text-gray-500'
                }`}
                aria-hidden="true"
              />
            </button>
          </div>
        )}

        {/* Scrollable Chat List */}
        <div className="flex-1 min-h-0 overflow-y-auto talko-scroll p-2.5 space-y-2">
          {loading && chats.length === 0 ? (
            <div className="py-10 flex flex-col items-center justify-center gap-2 text-gray-500 dark:text-gray-400">
              <Loader2 className="w-5 h-5 animate-spin text-[#0066FF] dark:text-blue-400" />
              <span className="text-xs">Sohbetler yükleniyor...</span>
            </div>
          ) : error && chats.length === 0 ? (
            <div className="rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 p-4 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-300 mx-1">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          ) : filteredChats.length > 0 ? (
            <div className="space-y-1">
              {error && (
                <div className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 p-2.5 mb-2 flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}
              {filteredChats.map((chat) => {
                const isSelected = !isTalkoAiSelected && selectedChatId === chat.id;
                const isMuseTyping =
                  !chat.isGroup &&
                  Boolean(chat.otherUserId) &&
                  !chat.otherIsBanned &&
                  chat.id === museTypingChatId;
                const otherCosmetics =
                  !chat.isGroup && chat.otherUserId && !chat.otherIsBanned
                    ? usersById?.[chat.otherUserId]
                    : undefined;
                return (
                  <button
                    key={chat.id}
                    type="button"
                    onClick={() => onSelectChat(chat)}
                    className={`w-full flex items-center gap-3 p-3 rounded-xl transition-colors text-left min-w-0 cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50 dark:bg-blue-950/40'
                        : 'hover:bg-gray-50 dark:hover:bg-gray-800/40'
                    }`}
                  >
                    <AvatarWithPresence
                      src={chat.avatarUrl}
                      alt={chat.displayName}
                      size="lg"
                      userId={!chat.isGroup ? chat.otherUserId : null}
                      isGroup={chat.isGroup}
                      isMuseTyping={isMuseTyping}
                      avatarFrame={otherCosmetics?.equippedAvatarFrame}
                      avatarEffect={otherCosmetics?.equippedAvatarEffect}
                      showPresence={
                        !chat.isGroup &&
                        Boolean(chat.otherUserId) &&
                        !chat.otherIsBanned &&
                        !chat.otherIsOfficial
                      }
                      isOnline={
                        chat.otherUserId
                          ? Boolean(onlineUserIds?.has(chat.otherUserId))
                          : false
                      }
                      iconClassName="w-5 h-5"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between mb-0.5 min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p
                            className={`font-semibold text-sm truncate ${
                              isSelected
                                ? 'text-[#0066FF] dark:text-blue-300'
                                : 'text-gray-900 dark:text-gray-100'
                            }`}
                          >
                            {chat.displayName}
                          </p>
                          {!chat.isGroup &&
                            !chat.otherIsBanned &&
                            (chat.otherIsOfficial ? (
                              <OfficialBadge isOfficial size="xs" />
                            ) : (
                              <VerifiedBadge
                                isVerified={chat.otherIsVerified}
                                badgeUrl={verifiedBadgeUrl}
                                size="xs"
                              />
                            ))}
                          {!chat.isGroup && !chat.otherIsBanned && (
                            <CosmeticProfileBadge
                              profileBadge={otherCosmetics?.equippedProfileBadge}
                              size="xs"
                            />
                          )}
                          {!chat.isGroup && chat.otherIsBanned && (
                            <span className="text-[11px] font-semibold text-red-600 dark:text-red-400 shrink-0">
                              • Banlı
                            </span>
                          )}
                        </div>
                        <span
                          className={`text-xs whitespace-nowrap ml-2 shrink-0 tabular-nums ${
                            chat.unreadCount > 0
                              ? 'text-[#0066FF] dark:text-blue-400 font-semibold'
                              : 'text-gray-400 dark:text-gray-500'
                          }`}
                        >
                          {chat.lastMessageAt ?? ''}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <p
                          className={`text-xs truncate min-w-0 ${
                            isMuseTyping
                              ? 'text-[#0066FF] dark:text-blue-400 font-medium'
                              : chat.unreadCount > 0
                                ? 'text-gray-800 dark:text-gray-200 font-medium'
                                : 'text-gray-500 dark:text-gray-400'
                          }`}
                        >
                          {isMuseTyping
                            ? 'Yazıyor…'
                            : (chat.lastMessagePreview ??
                              (chat.isGroup ? 'Henüz mesaj yok' : ''))}
                        </p>
                        {chat.unreadCount > 0 && (
                          <span
                            aria-label={`${chat.unreadCount} okunmamış mesaj`}
                            className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#0066FF] dark:bg-blue-500 text-white text-[11px] font-bold inline-flex items-center justify-center text-center leading-none tabular-nums shrink-0"
                          >
                            {chat.unreadCount > 99 ? '99+' : chat.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="space-y-3 px-1">
              <div className="rounded-2xl border border-gray-100 dark:border-gray-800 bg-gray-50 dark:bg-gray-800/40 p-5 text-center space-y-3">
                <div className="w-11 h-11 rounded-2xl bg-blue-100 dark:bg-blue-900/30 text-[#0066FF] dark:text-blue-400 flex items-center justify-center mx-auto">
                  <MessageCircle className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h2 className="font-display text-sm font-semibold text-gray-900 dark:text-white">
                    {normalizedQuery ? 'Sohbet bulunamadı.' : 'Henüz sohbet yok'}
                  </h2>
                  <p className="text-xs leading-relaxed text-gray-500 dark:text-gray-400 max-w-[28ch] mx-auto">
                    {normalizedQuery
                      ? 'Farklı bir ifade ile aramayı deneyin.'
                      : 'Özel ve grup sohbetleriniz burada listelenir.'}
                  </p>
                </div>
                {!normalizedQuery && (
                  <button
                    type="button"
                    onClick={onOpenUsers}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <MessageSquarePlus className="w-4 h-4" />
                    <span>Kullanıcı Bul</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </section>
    );
  }
);

ChatsPanel.displayName = 'ChatsPanel';
