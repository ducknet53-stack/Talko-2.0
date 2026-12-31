import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RealtimeChannel, Session } from '@supabase/supabase-js';
import { Loader2 } from 'lucide-react';
import { ActionSheetModal } from './components/ActionSheetModal';
import { AdminPanel } from './components/AdminPanel';
import { AuthScreen } from './components/AuthScreen';
import { BannedScreen } from './components/BannedScreen';
import { ChatsPanel } from './components/ChatsPanel';
import { ChatWorkspace } from './components/ChatWorkspace';
import { GroupInfoModal } from './components/GroupInfoModal';
import { ModeratorPanel } from './components/ModeratorPanel';
import { MobileBottomNav, SidebarTabSwitcher } from './components/Navigation';
import { OfficialAnnouncementPanel } from './components/OfficialAnnouncementPanel';
import { OwnProfileModal } from './components/OwnProfileModal';
import { TalkoAiWorkspace } from './components/TalkoAiWorkspace';
import { TalkoLogo } from './components/TalkoLogo';
import { UserProfileCardModal } from './components/UserProfileCardModal';
import { UsersPanel } from './components/UsersPanel';
import { WinterFestivalModal } from './components/WinterFestivalModal';
import { MuseIdentityContext } from './contexts/MuseIdentityContext';
import { TalkoAiProvider } from './contexts/TalkoAiContext';
import { isVerifiedOfficialSession } from './lib/announcements';
import {
  MUSE_EMAIL,
  fetchMuseAccountUserId,
  preloadMuseAvatarGifs,
} from './lib/museAvatar';
import {
  formatGiftConversationPreview,
  hydrateGiftAndRewardRecords,
  mapGiftDeliveryRow,
  openOfficialGift,
} from './lib/gifts';
import {
  createGroupConversation,
  deleteMessageForEveryone,
  editMessage,
  fetchConversationMessages,
  fetchConversationParticipants,
  fetchGroupDetails,
  fetchMyConversations,
  findDirectConversation,
  formatChatListTime,
  formatMessageTime,
  mapMessageRecordToItem,
  markConversationRead,
  markConversationsDelivered,
  mergeAndSortMessages,
  resolveChatMediaSignedUrl,
  sendDirectImageMessage,
  sendPersistentMessage,
  sendVoiceMessage,
  sortChatsByLatest,
  type GroupDetails,
} from './lib/messages';
import {
  fetchMyModerationStatus,
  submitMessageReport,
} from './lib/moderation';
import {
  buildTypingChannelTopic,
  formatLastSeenStatus,
  formatTypingIndicator,
  type TypingUserInfo,
} from './lib/presence';
import {
  fetchDirectoryProfiles,
  fetchGroupMemberStatuses,
  fetchOwnProfile,
  mapProfileToDirectoryItem,
  touchOwnLastSeen,
  touchOwnLastSeenKeepalive,
} from './lib/profiles';
import {
  getSoundPreferences,
  initMessageSoundSystem,
  markMessageIdsSeenForSound,
  notifyMessageReceivedSound,
  notifyMessageSentSound,
  resetMessageSoundSessionState,
  setSoundPreference,
  type SoundPreferences,
} from './lib/sound';
import { supabase } from './lib/supabase';
import {
  clearWallpaperSignedUrlCache,
  fetchMyConversationWallpapers,
  normalizeWallpaperSettings,
  removeConversationChatWallpaper,
  resolveChatWallpaperSignedUrl,
  updateConversationWallpaperSettings,
  uploadAndSaveChatWallpaper,
} from './lib/chatWallpapers';
import {
  fetchMyConversationThemes,
  fetchMyWinterFestivalState,
  isValidChatThemeKey,
  recordProfilePreferencePersonalization,
  setConversationChatTheme,
} from './lib/winterFestival';
import {
  clearAllVoiceCache,
  syncVoiceCacheSessionUser,
} from './lib/voiceCache';
import {
  evictVoiceSignedUrlCache,
  formatVoiceConversationPreview,
} from './lib/voiceMedia';
import { stopAllVoicePlayback } from './lib/voicePlaybackBus';
import {
  TALKO_SPARK_DM_CHAT_ID,
  fetchIsTalkoAiFounderRpc,
  fetchTalkoAiDmLatestSummary,
  fetchTalkoAiStatus,
  hasTalkoAiMention,
  invokeGroupTalkoAi,
  type TalkoAiDmLatestSummary,
} from './lib/talkoAi';
import type { VoiceDraftClip } from './components/VoiceRecorderControl';
import type {
  ActiveTab,
  ChatMessageItem,
  ChatSummary,
  ChatThemeKey,
  ChatWallpaperSettings,
  ConversationParticipantReceipt,
  ConversationWallpaper,
  EquippedWinterCosmetics,
  GroupAiStreamState,
  MessageRecord,
  ModalKind,
  MyModerationStatus,
  ProfileRecord,
  SendRewardToFriendResult,
  ThemeMode,
  UserDirectoryItem,
  UserRole,
  WinterFestivalUserState,
} from './types/talko';

const DEFAULT_MODERATION_STATUS: MyModerationStatus = {
  role: 'user',
  isVerified: false,
  isOfficial: false,
  accountType: 'standard',
  verifiedBadgeUrl: null,
  activeBan: null,
  activeMute: null,
};

function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = window.localStorage.getItem('talko-theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore storage access errors
  }
  return 'light';
}

function saveActiveChatSession(
  userId: string,
  conversationId: string | null,
  otherUserId: string | null
) {
  try {
    const key = `talko-active-chat:${userId}`;
    if (!conversationId && !otherUserId) {
      window.sessionStorage.removeItem(key);
      return;
    }
    window.sessionStorage.setItem(
      key,
      JSON.stringify({ conversationId, otherUserId })
    );
  } catch {
    // Ignore storage access errors
  }
}

function readActiveChatSession(
  userId: string
): { conversationId: string | null; otherUserId: string | null } | null {
  try {
    const raw = window.sessionStorage.getItem(`talko-active-chat:${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      conversationId?: unknown;
      otherUserId?: unknown;
    };
    return {
      conversationId:
        typeof parsed.conversationId === 'string' ? parsed.conversationId : null,
      otherUserId:
        typeof parsed.otherUserId === 'string' ? parsed.otherUserId : null,
    };
  } catch {
    return null;
  }
}

function getChatTargetKey(
  conversationId: string | null | undefined,
  recipientId: string | null | undefined
): string | null {
  if (conversationId) return `conv:${conversationId}`;
  if (recipientId) return `user:${recipientId}`;
  return null;
}

function mergeFetchedHistory(
  prev: ChatMessageItem[],
  fetched: ChatMessageItem[],
  conversationId: string,
  options?: { prependOlder?: boolean }
): ChatMessageItem[] {
  const prevMediaUrlById = new Map<string, string>();
  for (const m of prev) {
    if (!m.deletedAt && m.mediaUrl) {
      prevMediaUrlById.set(m.id, m.mediaUrl);
    }
  }
  const normalizedFetched = fetched.map((m) =>
    !m.deletedAt && !m.mediaUrl && prevMediaUrlById.has(m.id)
      ? { ...m, mediaUrl: prevMediaUrlById.get(m.id)! }
      : m
  );

  if (options?.prependOlder) {
    return mergeAndSortMessages([...normalizedFetched, ...prev]);
  }

  const fetchedTimes = normalizedFetched
    .map((m) => (m.createdAt ? Date.parse(m.createdAt) : Number.NaN))
    .filter((ms) => Number.isFinite(ms));
  const minFetchedMs =
    fetchedTimes.length > 0 ? Math.min(...fetchedTimes) : null;
  const maxFetchedMs =
    fetchedTimes.length > 0 ? Math.max(...fetchedTimes) : null;

  const preserved = prev.filter((m) => {
    if (m.conversationId && m.conversationId !== conversationId) {
      return false;
    }
    const isTemp =
      m.id.startsWith('temp-') ||
      m.status === 'sending' ||
      m.status === 'failed';
    if (isTemp) return true;

    const ms = m.createdAt ? Date.parse(m.createdAt) : Number.NaN;
    if (!Number.isFinite(ms)) return false;

    if (minFetchedMs === null || maxFetchedMs === null) {
      return true;
    }

    return ms < minFetchedMs || ms >= maxFetchedMs;
  });

  return mergeAndSortMessages([...preserved, ...normalizedFetched]);
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [soundPrefs, setSoundPrefs] = useState<SoundPreferences>(() =>
    getSoundPreferences()
  );
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  const [ownProfile, setOwnProfile] = useState<ProfileRecord | null>(null);
  const [ownProfileError, setOwnProfileError] = useState<string | null>(null);
  const [directoryUsers, setDirectoryUsers] = useState<UserDirectoryItem[]>([]);
  const [directoryLoading, setDirectoryLoading] = useState(false);
  const [directoryError, setDirectoryError] = useState<string | null>(null);

  const [conversations, setConversations] = useState<ChatSummary[]>([]);
  const [conversationsLoading, setConversationsLoading] = useState(false);
  const [conversationsError, setConversationsError] = useState<string | null>(
    null
  );

  const [activeTab, setActiveTab] = useState<ActiveTab>('chats');
  const [chatSearch, setChatSearch] = useState('');
  const [workspaceMode, setWorkspaceMode] = useState<'chat' | 'group'>('chat');
  const [selectedUser, setSelectedUser] = useState<UserDirectoryItem | null>(
    null
  );
  const [profileCardUser, setProfileCardUser] =
    useState<UserDirectoryItem | null>(null);
  const [groupParticipants, setGroupParticipants] = useState<
    UserDirectoryItem[]
  >([]);
  const [participantReceipts, setParticipantReceipts] = useState<
    ConversationParticipantReceipt[]
  >([]);
  const [activeGroupDetails, setActiveGroupDetails] =
    useState<GroupDetails | null>(null);
  const [groupInfoModalOpen, setGroupInfoModalOpen] = useState(false);
  const [activeConversationId, setActiveConversationId] = useState<
    string | null
  >(null);
  const [activeMessages, setActiveMessages] = useState<ChatMessageItem[]>([]);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [sendingMessage, setSendingMessage] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const [mobileRightOpen, setMobileRightOpen] = useState(false);
  const [ownProfileOpen, setOwnProfileOpen] = useState(false);
  const [activeModal, setActiveModal] = useState<ModalKind>(null);
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(
    () => new Set()
  );
  const [typingUsersById, setTypingUsersById] = useState<
    Record<string, { displayName: string; expiresAt: number }>
  >({});
  const [museUserId, setMuseUserId] = useState<string | null>(null);
  const [museDmTypingExpiresAt, setMuseDmTypingExpiresAt] = useState<
    number | null
  >(null);
  const [talkoAiOpen, setTalkoAiOpen] = useState(false);
  const [talkoAiLatest, setTalkoAiLatest] =
    useState<TalkoAiDmLatestSummary | null>(null);
  const [isTalkoAiFounder, setIsTalkoAiFounder] = useState(false);
  const [groupAiStreamsByConv, setGroupAiStreamsByConv] = useState<
    Record<string, GroupAiStreamState>
  >({});
  const [nowTick, setNowTick] = useState(() => new Date());

  const [moderationStatus, setModerationStatus] =
    useState<MyModerationStatus>(DEFAULT_MODERATION_STATUS);
  const [moderationSchemaReady, setModerationSchemaReady] = useState(false);
  const [moderationLoading, setModerationLoading] = useState(false);
  const [moderationResolvedUserId, setModerationResolvedUserId] = useState<
    string | null
  >(null);
  const [staffPanelOpen, setStaffPanelOpen] = useState(false);
  const [announcementPanelOpen, setAnnouncementPanelOpen] = useState(false);
  const [winterFestivalState, setWinterFestivalState] =
    useState<WinterFestivalUserState | null>(null);
  const [winterFestivalOpen, setWinterFestivalOpen] = useState(false);
  const [winterFestivalTargetEventId, setWinterFestivalTargetEventId] =
    useState<string | null>(null);
  const [conversationThemes, setConversationThemes] = useState<
    Record<string, ChatThemeKey>
  >({});
  const [conversationWallpapers, setConversationWallpapers] = useState<
    Record<string, ConversationWallpaper>
  >({});
  const [wallpaperSignedUrls, setWallpaperSignedUrls] = useState<
    Record<string, string>
  >({});

  const activeConversationIdRef = useRef<string | null>(null);
  const currentUserIdRef = useRef<string | null>(null);
  const selectedUserRef = useRef<UserDirectoryItem | null>(null);
  const workspaceModeRef = useRef<'chat' | 'group'>('chat');
  const mobileRightOpenRef = useRef(false);
  const groupParticipantsRef = useRef<UserDirectoryItem[]>([]);
  const conversationsRef = useRef<ChatSummary[]>([]);
  const conversationWallpapersRef = useRef<
    Record<string, ConversationWallpaper>
  >({});
  const wallpaperRetryRef = useRef<Set<string>>(new Set());
  const accessTokenRef = useRef<string | null>(null);
  const presenceChannelRef = useRef<RealtimeChannel | null>(null);
  const typingChannelRef = useRef<RealtimeChannel | null>(null);
  const typingChannelConversationIdRef = useRef<string | null>(null);
  const refreshSeqRef = useRef(0);
  const historyLoadSeqRef = useRef(0);
  const olderLoadSeqRef = useRef(0);
  const chatSelectionSeqRef = useRef(0);
  const userSelectedChatRef = useRef(false);
  const failedMessagesByTargetRef = useRef<Record<string, ChatMessageItem[]>>(
    {}
  );
  const failedImageFilesByIdRef = useRef<
    Map<string, { file: File; previewUrl: string }>
  >(new Map());
  const wasBannedRef = useRef(false);

  useEffect(() => {
    activeConversationIdRef.current = activeConversationId;
  }, [activeConversationId]);

  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  useEffect(() => {
    conversationWallpapersRef.current = conversationWallpapers;
  }, [conversationWallpapers]);

  useEffect(() => {
    currentUserIdRef.current = session?.user?.id ?? null;
    accessTokenRef.current = session?.access_token ?? null;
    void syncVoiceCacheSessionUser(session?.user?.id ?? null);
  }, [session?.user?.id, session?.access_token]);

  useEffect(() => {
    selectedUserRef.current = selectedUser;
  }, [selectedUser]);

  useEffect(() => {
    workspaceModeRef.current = workspaceMode;
  }, [workspaceMode]);

  useEffect(() => {
    mobileRightOpenRef.current = mobileRightOpen;
  }, [mobileRightOpen]);

  useEffect(() => {
    groupParticipantsRef.current = groupParticipants;
    setTypingUsersById((prev) => {
      const keys = Object.keys(prev);
      if (keys.length === 0 || workspaceModeRef.current !== 'group') {
        return prev;
      }
      const allowedIds = new Set(groupParticipants.map((m) => m.id));
      let changed = false;
      const next: typeof prev = {};
      for (const [id, info] of Object.entries(prev)) {
        if (allowedIds.has(id)) {
          next[id] = info;
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [groupParticipants]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem('talko-theme', theme);
    } catch {
      // Ignore storage access errors
    }
  }, [theme]);

  useEffect(() => {
    return initMessageSoundSystem();
  }, []);

  const handleToggleSentSound = useCallback((enabled: boolean) => {
    setSoundPrefs(setSoundPreference('sent', enabled));
    if (currentUserIdRef.current) {
      void recordProfilePreferencePersonalization('sent_sound');
    }
  }, []);

  const handleToggleReceivedSound = useCallback((enabled: boolean) => {
    setSoundPrefs(setSoundPreference('received', enabled));
    if (currentUserIdRef.current) {
      void recordProfilePreferencePersonalization('received_sound');
    }
  }, []);

  const handleThemeChange = useCallback((nextTheme: ThemeMode) => {
    setTheme(nextTheme);
    if (currentUserIdRef.current) {
      void recordProfilePreferencePersonalization('theme_mode');
    }
  }, []);

  // Persist & listen to real Supabase Auth session
  useEffect(() => {
    if (!supabase) {
      setAuthLoading(false);
      return;
    }

    let mounted = true;

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!mounted) return;
        setSession(data.session ?? null);
        setAuthLoading(false);
      })
      .catch(() => {
        if (!mounted) return;
        setSession(null);
        setAuthLoading(false);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession ?? null);
      if (!nextSession) {
        resetMessageSoundSessionState();
        historyLoadSeqRef.current += 1;
        olderLoadSeqRef.current += 1;
        chatSelectionSeqRef.current += 1;
        userSelectedChatRef.current = false;
        failedMessagesByTargetRef.current = {};
        activeConversationIdRef.current = null;
        selectedUserRef.current = null;
        setOwnProfile(null);
        setOwnProfileError(null);
        setDirectoryUsers([]);
        setDirectoryError(null);
        setConversations([]);
        setConversationsError(null);
        setActiveConversationId(null);
        setActiveMessages([]);
        setHasMoreMessages(false);
        setLoadingOlderMessages(false);
        setMessagesLoading(false);
        setMessagesError(null);
        setSendError(null);
        setOwnProfileOpen(false);
        setProfileCardUser(null);
        setGroupParticipants([]);
        setParticipantReceipts([]);
        setActiveGroupDetails(null);
        setGroupInfoModalOpen(false);
        setSelectedUser(null);
        setMobileRightOpen(false);
        setOnlineUserIds(new Set());
        setTypingUsersById({});
        setModerationStatus(DEFAULT_MODERATION_STATUS);
        setModerationSchemaReady(false);
        setModerationLoading(false);
        setModerationResolvedUserId(null);
        setStaffPanelOpen(false);
        setAnnouncementPanelOpen(false);
        setWinterFestivalState(null);
        setWinterFestivalOpen(false);
        setWinterFestivalTargetEventId(null);
        setConversationThemes({});
        setConversationWallpapers({});
        setWallpaperSignedUrls({});
        clearWallpaperSignedUrlCache();
        wasBannedRef.current = false;
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const exitRemovedOrLeftGroup = useCallback((conversationId: string) => {
    const userId = currentUserIdRef.current;
    delete failedMessagesByTargetRef.current[`conv:${conversationId}`];
    if (activeConversationIdRef.current === conversationId) {
      historyLoadSeqRef.current += 1;
      olderLoadSeqRef.current += 1;
      activeConversationIdRef.current = null;
      setActiveConversationId(null);
      setActiveGroupDetails(null);
      setGroupParticipants([]);
      setParticipantReceipts([]);
      setGroupInfoModalOpen(false);
      setActiveMessages([]);
      setHasMoreMessages(false);
      setLoadingOlderMessages(false);
      setMessagesLoading(false);
      setMessagesError(null);
      setSendError(null);
      setMobileRightOpen(false);
      if (userId) {
        saveActiveChatSession(userId, null, null);
      }
    }
    setConversations((prev) => prev.filter((c) => c.id !== conversationId));
  }, []);

  const loadGroupDetails = useCallback(
    async (conversationId: string) => {
      const res = await fetchGroupDetails(conversationId);
      if (activeConversationIdRef.current !== conversationId) {
        return;
      }
      if (res.group) {
        setActiveGroupDetails(res.group);
        return;
      }
      if (
        res.error === 'Grup bulunamadı veya artık bu grubun üyesi değilsiniz.'
      ) {
        exitRemovedOrLeftGroup(conversationId);
      }
    },
    [exitRemovedOrLeftGroup]
  );

  const refreshConversations = useCallback(async () => {
    const seq = ++refreshSeqRef.current;
    const res = await fetchMyConversations();
    if (seq !== refreshSeqRef.current) {
      return res.chats;
    }
    setConversations(res.chats);
    setConversationsError(res.error);

    if (!res.error && res.chats.length > 0) {
      void markConversationsDelivered(res.chats.map((c) => c.id));
    }

    const activeConvId = activeConversationIdRef.current;
    if (
      !res.error &&
      activeConvId &&
      workspaceModeRef.current === 'group' &&
      !res.chats.some((c) => c.id === activeConvId)
    ) {
      void loadGroupDetails(activeConvId);
    }

    return res.chats;
  }, [loadGroupDetails]);

  const loadConversationHistory = useCallback(
    async (
      conversationId: string,
      userId: string,
      markRead = true,
      options?: { silent?: boolean }
    ) => {
      const seq = ++historyLoadSeqRef.current;
      const silent = Boolean(options?.silent);
      if (!silent) {
        setMessagesLoading(true);
        setMessagesError(null);
      }

      const res = await fetchConversationMessages(conversationId, userId, {
        limit: 200,
      });

      // Guard against stale or superseded responses
      if (
        activeConversationIdRef.current !== conversationId ||
        seq !== historyLoadSeqRef.current ||
        currentUserIdRef.current !== userId
      ) {
        return;
      }

      if (res.error) {
        if (!silent) {
          setMessagesError(res.error);
          setMessagesLoading(false);
        }
        return;
      }

      markMessageIdsSeenForSound(res.messages.map((m) => m.id));
      setActiveMessages((prev) =>
        mergeFetchedHistory(prev, res.messages, conversationId)
      );
      setHasMoreMessages((prev) => (silent ? prev || res.hasMore : res.hasMore));
      setMessagesError(null);
      if (!silent) {
        setMessagesLoading(false);
      }

      const isPageVisible =
        typeof document === 'undefined' ||
        document.visibilityState === 'visible';
      if (markRead && isPageVisible) {
        setConversations((prev) =>
          prev.map((c) =>
            c.id === conversationId ? { ...c, unreadCount: 0 } : c
          )
        );
        await markConversationRead(conversationId, userId);
      } else {
        void markConversationsDelivered([conversationId]);
      }
    },
    []
  );

  const handleLoadOlderMessages = useCallback(async () => {
    const convId = activeConversationIdRef.current;
    const userId = currentUserIdRef.current;
    if (!convId || !userId || loadingOlderMessages) return;

    const oldestPersisted = activeMessages.find(
      (m) =>
        m.createdAt &&
        !m.id.startsWith('temp-') &&
        m.status !== 'sending' &&
        m.status !== 'failed'
    );
    if (!oldestPersisted?.createdAt) {
      setHasMoreMessages(false);
      return;
    }

    const seq = ++olderLoadSeqRef.current;
    setLoadingOlderMessages(true);

    const res = await fetchConversationMessages(convId, userId, {
      limit: 200,
      beforeCreatedAt: oldestPersisted.createdAt,
    });

    if (
      activeConversationIdRef.current !== convId ||
      seq !== olderLoadSeqRef.current ||
      currentUserIdRef.current !== userId
    ) {
      setLoadingOlderMessages(false);
      return;
    }

    setLoadingOlderMessages(false);

    if (res.error) {
      setSendError(res.error);
      return;
    }

    markMessageIdsSeenForSound(res.messages.map((m) => m.id));
    setActiveMessages((prev) =>
      mergeFetchedHistory(prev, res.messages, convId, { prependOlder: true })
    );
    setHasMoreMessages(res.hasMore);
  }, [activeMessages, loadingOlderMessages]);

  const loadConversationParticipants = useCallback(
    async (conversationId: string) => {
      const res = await fetchConversationParticipants(conversationId);
      if (activeConversationIdRef.current !== conversationId) {
        return;
      }
      if (!res.error) {
        setParticipantReceipts(res.receipts);
        if (workspaceModeRef.current === 'group') {
          setGroupParticipants(res.members);
          void fetchGroupMemberStatuses(conversationId).then((statuses) => {
            if (
              activeConversationIdRef.current !== conversationId ||
              workspaceModeRef.current !== 'group' ||
              Object.keys(statuses).length === 0
            ) {
              return;
            }
            setGroupParticipants((prev) =>
              prev.map((member) => {
                const st = statuses[member.id];
                if (!st) return member;
                return {
                  ...member,
                  isBanned: st.isBanned,
                  isDeleted: st.isDeleted,
                };
              })
            );
          });
        }
      }
    },
    []
  );

  // Load signed-in user's moderation status, profile, real user directory, and persisted conversations
  const loadUserContext = useCallback(
    async (userId: string) => {
      setModerationLoading(true);
      setDirectoryLoading(true);
      setConversationsLoading(true);

      const modRes = await fetchMyModerationStatus();
      if (currentUserIdRef.current !== userId) return;

      setModerationSchemaReady(modRes.schemaReady);
      if (!modRes.error) {
        setModerationStatus(modRes.status);
        wasBannedRef.current = Boolean(modRes.status.activeBan);
      }
      setModerationResolvedUserId(userId);
      setModerationLoading(false);

      if (!modRes.error && modRes.status.activeBan) {
        historyLoadSeqRef.current += 1;
        olderLoadSeqRef.current += 1;
        chatSelectionSeqRef.current += 1;
        userSelectedChatRef.current = false;
        failedMessagesByTargetRef.current = {};
        activeConversationIdRef.current = null;
        selectedUserRef.current = null;
        setOwnProfile(null);
        setOwnProfileError(null);
        setStaffPanelOpen(false);
        setOwnProfileOpen(false);
        setProfileCardUser(null);
        setGroupInfoModalOpen(false);
        setActiveModal(null);
        setWinterFestivalOpen(false);
        setWinterFestivalState(null);
        setWinterFestivalTargetEventId(null);
        setConversationThemes({});
        setConversationWallpapers({});
        setWallpaperSignedUrls({});
        clearWallpaperSignedUrlCache();
        setActiveConversationId(null);
        setActiveMessages([]);
        setHasMoreMessages(false);
        setLoadingOlderMessages(false);
        setMessagesLoading(false);
        setSelectedUser(null);
        setGroupParticipants([]);
        setParticipantReceipts([]);
        setActiveGroupDetails(null);
        setMobileRightOpen(false);
        setOnlineUserIds(new Set());
        setTypingUsersById({});
        setDirectoryUsers([]);
        setConversations([]);
        setDirectoryLoading(false);
        setConversationsLoading(false);
        return;
      }

      const [ownRes, dirRes, convRes, festivalRes, chatThemesMap, wallpapersMap] =
        await Promise.all([
          fetchOwnProfile(userId),
          fetchDirectoryProfiles(userId),
          fetchMyConversations(),
          fetchMyWinterFestivalState(),
          fetchMyConversationThemes(),
          fetchMyConversationWallpapers(),
        ]);

      if (currentUserIdRef.current !== userId) return;

      setOwnProfile(ownRes.profile);
      setOwnProfileError(ownRes.error);
      setDirectoryUsers(dirRes.users);
      setDirectoryError(dirRes.error);
      setDirectoryLoading(false);

      setConversations(convRes.chats);
      setConversationsError(convRes.error);
      setConversationsLoading(false);

      if (!festivalRes.error) {
        setWinterFestivalState(festivalRes.state);
      }
      setConversationThemes(chatThemesMap);
      setConversationWallpapers(wallpapersMap);

      if (!convRes.error && convRes.chats.length > 0) {
        void markConversationsDelivered(convRes.chats.map((c) => c.id));
      }

      // Restore active conversation after refresh only if user has not already picked a chat
      if (
        !userSelectedChatRef.current &&
        !activeConversationIdRef.current &&
        !selectedUserRef.current
      ) {
        const saved = readActiveChatSession(userId);
        if (saved?.conversationId) {
          const matchedChat = convRes.chats.find(
            (c) => c.id === saved.conversationId
          );
          if (matchedChat) {
            const matchedUser = matchedChat.otherIsBanned
              ? null
              : (dirRes.users.find((u) => u.id === matchedChat.otherUserId) ??
                (matchedChat.otherUserId
                  ? {
                      id: matchedChat.otherUserId,
                      displayName: matchedChat.displayName,
                      username: matchedChat.username ?? '',
                      avatarUrl: matchedChat.avatarUrl,
                      about: matchedChat.otherAbout,
                      lastSeenAt: matchedChat.otherLastSeenAt ?? null,
                      role: 'user' as const,
                      isVerified: matchedChat.otherIsVerified ?? false,
                      isOfficial: matchedChat.otherIsOfficial ?? false,
                      accountType:
                        matchedChat.otherAccountType ??
                        (matchedChat.otherIsOfficial ? 'official' : 'standard'),
                    }
                  : null));
            selectedUserRef.current = matchedUser;
            setSelectedUser(matchedUser);
            workspaceModeRef.current = matchedChat.isGroup ? 'group' : 'chat';
            setWorkspaceMode(matchedChat.isGroup ? 'group' : 'chat');
            setGroupParticipants([]);
            setParticipantReceipts([]);
            setActiveGroupDetails(
              matchedChat.isGroup
                ? {
                    id: matchedChat.id,
                    title: matchedChat.displayName,
                    avatarUrl: matchedChat.avatarUrl,
                    createdBy: null,
                  }
                : null
            );
            activeConversationIdRef.current = matchedChat.id;
            setActiveConversationId(matchedChat.id);
            setHasMoreMessages(false);
            setLoadingOlderMessages(false);
            void loadConversationHistory(matchedChat.id, userId, true);
            void loadConversationParticipants(matchedChat.id);
            if (matchedChat.isGroup) {
              void loadGroupDetails(matchedChat.id);
            }
          }
        }
      }
    },
    [
      loadConversationHistory,
      loadConversationParticipants,
      loadGroupDetails,
    ]
  );

  const refreshModerationStatus = useCallback(async () => {
    const userId = currentUserIdRef.current;
    if (!userId) return;

    const res = await fetchMyModerationStatus();
    if (currentUserIdRef.current !== userId) return;

    setModerationSchemaReady(res.schemaReady);
    if (res.error) return;

    const prevBanned = wasBannedRef.current;
    const nextBanned = Boolean(res.status.activeBan);
    wasBannedRef.current = nextBanned;
    setModerationStatus(res.status);
    setModerationResolvedUserId(userId);

    if (nextBanned) {
      historyLoadSeqRef.current += 1;
      olderLoadSeqRef.current += 1;
      chatSelectionSeqRef.current += 1;
      userSelectedChatRef.current = false;
      failedMessagesByTargetRef.current = {};
      activeConversationIdRef.current = null;
      selectedUserRef.current = null;
      setOwnProfile(null);
      setDirectoryUsers([]);
      setConversations([]);
      setActiveConversationId(null);
      setActiveMessages([]);
      setHasMoreMessages(false);
      setLoadingOlderMessages(false);
      setMessagesLoading(false);
      setSelectedUser(null);
      setGroupParticipants([]);
      setParticipantReceipts([]);
      setActiveGroupDetails(null);
      setMobileRightOpen(false);
      setOnlineUserIds(new Set());
      setStaffPanelOpen(false);
      setOwnProfileOpen(false);
      setProfileCardUser(null);
      setGroupInfoModalOpen(false);
      setActiveModal(null);
      setWinterFestivalOpen(false);
      setWinterFestivalState(null);
      setWinterFestivalTargetEventId(null);
      setConversationThemes({});
      setConversationWallpapers({});
      setWallpaperSignedUrls({});
      clearWallpaperSignedUrlCache();
      setTypingUsersById({});
    } else if (prevBanned && !nextBanned) {
      void loadUserContext(userId);
    }

    if (res.status.role === 'user') {
      setStaffPanelOpen(false);
    }
  }, [loadUserContext]);

  useEffect(() => {
    if (!session?.user?.id) return;
    void loadUserContext(session.user.id);
  }, [session?.user?.id, loadUserContext]);

  // Lightweight ban listener kept active even while on BannedScreen so unbans recover immediately
  useEffect(() => {
    const client = supabase;
    const userId = session?.user?.id;
    if (!client || !userId) return;

    const banChannel = client
      .channel(`talko-ban-sync-${userId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'user_bans',
          filter: `user_id=eq.${userId}`,
        },
        () => {
          void refreshModerationStatus();
        }
      )
      .subscribe();

    return () => {
      void client.removeChannel(banChannel);
    };
  }, [refreshModerationStatus, session?.user?.id]);

  // Auto-refresh when timed ban or timed mute expires
  useEffect(() => {
    const banExpiry = moderationStatus.activeBan?.expiresAt;
    const muteExpiry = moderationStatus.activeMute?.expiresAt;
    const timestamps = [banExpiry, muteExpiry]
      .filter((v): v is string => Boolean(v))
      .map((v) => new Date(v).getTime())
      .filter((ms) => !Number.isNaN(ms));

    if (timestamps.length === 0) return;

    const nextMs = Math.min(...timestamps) - Date.now();
    const delay = Math.max(500, Math.min(nextMs + 500, 2_147_483_647));
    const timer = window.setTimeout(() => {
      void refreshModerationStatus();
    }, delay);

    return () => window.clearTimeout(timer);
  }, [
    moderationStatus.activeBan?.expiresAt,
    moderationStatus.activeMute?.expiresAt,
    refreshModerationStatus,
  ]);

  // Real-time synchronization for incoming/outgoing messages, receipts, conversations, profile avatars, and moderation status
  useEffect(() => {
    const client = supabase;
    const userId = session?.user?.id;
    const isBanned = Boolean(moderationStatus.activeBan);
    if (!client || !userId || isBanned || moderationResolvedUserId !== userId) {
      return;
    }

    const isChatActivelyViewed = () =>
      document.visibilityState === 'visible' &&
      (typeof window === 'undefined' ||
        window.innerWidth >= 768 ||
        mobileRightOpenRef.current);

    const refreshConversationThemes = () => {
      void fetchMyConversationThemes().then((themesMap) => {
        if (currentUserIdRef.current === userId) {
          setConversationThemes(themesMap);
        }
      });
    };

    const evictWallpaperUrl = (stalePath: string | null) => {
      if (!stalePath) return;
      wallpaperRetryRef.current.delete(stalePath);
      clearWallpaperSignedUrlCache(stalePath);
      setWallpaperSignedUrls((prev) => {
        if (!(stalePath in prev)) return prev;
        const next = { ...prev };
        delete next[stalePath];
        return next;
      });
    };

    const refreshConversationWallpapers = () => {
      void fetchMyConversationWallpapers().then((wallpapersMap) => {
        if (currentUserIdRef.current !== userId) return;
        const prevMap = conversationWallpapersRef.current;
        for (const [convId, prevWp] of Object.entries(prevMap)) {
          const nextWp = wallpapersMap[convId];
          if (!nextWp || nextWp.path !== prevWp.path) {
            evictWallpaperUrl(prevWp.path);
          }
        }
        setConversationWallpapers(wallpapersMap);
      });
    };

    const applyRealtimeWallpaperRow = (
      convId: string,
      rawPath: string | null,
      rawSettings: Record<string, unknown> | null | undefined
    ) => {
      const prevWp = conversationWallpapersRef.current[convId] ?? null;
      const cleanPath = typeof rawPath === 'string' ? rawPath.trim() : '';

      if (!cleanPath) {
        if (prevWp) {
          evictWallpaperUrl(prevWp.path);
        }
        setConversationWallpapers((prev) => {
          if (!(convId in prev)) return prev;
          const next = { ...prev };
          delete next[convId];
          return next;
        });
        return;
      }

      const nextSettings = normalizeWallpaperSettings(rawSettings);
      if (prevWp && prevWp.path !== cleanPath) {
        evictWallpaperUrl(prevWp.path);
      }

      setConversationWallpapers((prev) => {
        const current = prev[convId];
        if (
          current &&
          current.path === cleanPath &&
          current.settings.dim === nextSettings.dim &&
          current.settings.zoom === nextSettings.zoom &&
          current.settings.posX === nextSettings.posX &&
          current.settings.posY === nextSettings.posY
        ) {
          return prev;
        }
        return {
          ...prev,
          [convId]: {
            path: cleanPath,
            settings: nextSettings,
          },
        };
      });
    };

    const syncActiveAndConversations = (silentMessages: boolean) => {
      void (async () => {
        const convId = activeConversationIdRef.current;
        if (convId && isChatActivelyViewed()) {
          setConversations((prev) =>
            prev.map((c) => (c.id === convId ? { ...c, unreadCount: 0 } : c))
          );
          await markConversationRead(convId, userId);
        }
        if (document.visibilityState === 'visible') {
          void refreshModerationStatus();
          void refreshConversations();
          refreshConversationThemes();
          refreshConversationWallpapers();
          if (silentMessages && convId) {
            void loadConversationHistory(
              convId,
              userId,
              isChatActivelyViewed(),
              { silent: true }
            );
            void loadConversationParticipants(convId);
          }
          void fetchDirectoryProfiles(userId).then((dirRes) => {
            if (currentUserIdRef.current === userId && !dirRes.error) {
              setDirectoryUsers(dirRes.users);
            }
          });
        }
      })();
    };

    const handleVisibilityReadSync = () => {
      syncActiveAndConversations(document.visibilityState === 'visible');
    };

    const handleOnlineResync = () => {
      syncActiveAndConversations(true);
    };

    document.addEventListener('visibilitychange', handleVisibilityReadSync);
    window.addEventListener('online', handleOnlineResync);

    let hasSubscribedOnce = false;
    const channel = client
      .channel(`talko-realtime-${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
        },
        (payload) => {
          void (async () => {
            const newRecord = payload.new as MessageRecord;
            if (!newRecord?.id || !newRecord?.conversation_id) return;

            let hydratedRecord = newRecord;
            if (
              newRecord.message_type !== 'voice' &&
              (newRecord.message_type === 'image' || newRecord.media_path) &&
              newRecord.media_path &&
              !newRecord.media_url
            ) {
              const signedUrl = await resolveChatMediaSignedUrl(
                newRecord.media_path
              );
              if (signedUrl) {
                hydratedRecord = { ...newRecord, media_url: signedUrl };
              }
            }

            if (
              !hydratedRecord.deleted_at &&
              (hydratedRecord.gift_delivery_id || hydratedRecord.reward_share_id)
            ) {
              const hydratedGifts = await hydrateGiftAndRewardRecords([
                hydratedRecord,
              ]);
              hydratedRecord = hydratedGifts[0] ?? hydratedRecord;
            }

            if (
              currentUserIdRef.current === userId &&
              hydratedRecord.sender_id &&
              hydratedRecord.sender_id !== userId &&
              !hydratedRecord.deleted_at &&
              hydratedRecord.message_type !== 'system'
            ) {
              notifyMessageReceivedSound({
                messageId: hydratedRecord.id,
                senderId: hydratedRecord.sender_id,
                currentUserId: userId,
                isDeleted: Boolean(hydratedRecord.deleted_at),
              });
            }

            if (
              hydratedRecord.is_ai_message &&
              hydratedRecord.ai_request_id
            ) {
              setGroupAiStreamsByConv((prev) => {
                const current = prev[hydratedRecord.conversation_id];
                if (!current || current.requestId !== hydratedRecord.ai_request_id) {
                  return prev;
                }
                const next = { ...prev };
                delete next[hydratedRecord.conversation_id];
                return next;
              });
            }

            if (activeConversationIdRef.current === hydratedRecord.conversation_id) {
              const incomingItem = mapMessageRecordToItem(
                hydratedRecord,
                userId
              );
              setActiveMessages((prev) =>
                mergeAndSortMessages([...prev, incomingItem])
              );

              const previewText = formatGiftConversationPreview(hydratedRecord);
              const isActivelyViewing =
                activeConversationIdRef.current ===
                  hydratedRecord.conversation_id && isChatActivelyViewed();

              setConversations((prev) => {
                if (
                  !prev.some((c) => c.id === hydratedRecord.conversation_id)
                ) {
                  return prev;
                }
                return sortChatsByLatest(
                  prev.map((c) =>
                    c.id === hydratedRecord.conversation_id
                      ? {
                          ...c,
                          lastMessagePreview: previewText,
                          lastMessageAt: formatChatListTime(
                            hydratedRecord.created_at
                          ),
                          lastMessageAtIso: hydratedRecord.created_at,
                          unreadCount: isActivelyViewing ? 0 : c.unreadCount,
                        }
                      : c
                  )
                );
              });

              if (hydratedRecord.sender_id !== userId) {
                setTypingUsersById((prev) => {
                  if (!(hydratedRecord.sender_id in prev)) return prev;
                  const next = { ...prev };
                  delete next[hydratedRecord.sender_id];
                  return next;
                });

                if (isActivelyViewing) {
                  await markConversationRead(
                    hydratedRecord.conversation_id,
                    userId
                  );
                } else {
                  void markConversationsDelivered([
                    hydratedRecord.conversation_id,
                  ]);
                }
              }
            } else if (
              !activeConversationIdRef.current &&
              workspaceModeRef.current === 'chat' &&
              selectedUserRef.current &&
              hydratedRecord.sender_id === selectedUserRef.current.id
            ) {
              const targetUserId = selectedUserRef.current.id;
              const knownConv = conversationsRef.current.find(
                (c) => c.id === hydratedRecord.conversation_id
              );
              let isMatchingDirectChat = Boolean(
                knownConv &&
                  !knownConv.isGroup &&
                  knownConv.otherUserId === targetUserId
              );

              if (!knownConv) {
                const lookup = await findDirectConversation(targetUserId);
                isMatchingDirectChat =
                  lookup.conversationId === hydratedRecord.conversation_id;
              }

              if (
                isMatchingDirectChat &&
                !activeConversationIdRef.current &&
                workspaceModeRef.current === 'chat' &&
                selectedUserRef.current?.id === targetUserId &&
                currentUserIdRef.current === userId
              ) {
                const incomingItem = mapMessageRecordToItem(
                  hydratedRecord,
                  userId
                );
                setTypingUsersById((prev) => {
                  if (!(hydratedRecord.sender_id in prev)) return prev;
                  const next = { ...prev };
                  delete next[hydratedRecord.sender_id];
                  return next;
                });
                activeConversationIdRef.current = hydratedRecord.conversation_id;
                setActiveConversationId(hydratedRecord.conversation_id);
                setActiveMessages((prev) =>
                  mergeAndSortMessages([...prev, incomingItem])
                );
                saveActiveChatSession(
                  userId,
                  hydratedRecord.conversation_id,
                  targetUserId
                );
                void loadConversationHistory(
                  hydratedRecord.conversation_id,
                  userId,
                  isChatActivelyViewed(),
                  { silent: true }
                );
                void loadConversationParticipants(
                  hydratedRecord.conversation_id
                );
              } else if (hydratedRecord.sender_id !== userId) {
                void markConversationsDelivered([
                  hydratedRecord.conversation_id,
                ]);
              }
            } else {
              const previewText = formatGiftConversationPreview(hydratedRecord);

              setConversations((prev) => {
                if (
                  !prev.some((c) => c.id === hydratedRecord.conversation_id)
                ) {
                  return prev;
                }
                return sortChatsByLatest(
                  prev.map((c) =>
                    c.id === hydratedRecord.conversation_id
                      ? {
                          ...c,
                          lastMessagePreview: previewText,
                          lastMessageAt: formatChatListTime(
                            hydratedRecord.created_at
                          ),
                          lastMessageAtIso: hydratedRecord.created_at,
                        }
                      : c
                  )
                );
              });

              if (hydratedRecord.sender_id !== userId) {
                void markConversationsDelivered([
                  hydratedRecord.conversation_id,
                ]);
              }
            }

            void refreshConversations();
          })();
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'messages',
        },
        (payload) => {
          void (async () => {
            const updatedRecord = payload.new as MessageRecord;
            if (!updatedRecord?.id || !updatedRecord?.conversation_id) return;

            if (activeConversationIdRef.current === updatedRecord.conversation_id) {
              let hydratedRecord = updatedRecord;
              if (
                !updatedRecord.deleted_at &&
                updatedRecord.message_type !== 'voice' &&
                (updatedRecord.message_type === 'image' ||
                  updatedRecord.media_path) &&
                updatedRecord.media_path &&
                !updatedRecord.media_url
              ) {
                const signedUrl = await resolveChatMediaSignedUrl(
                  updatedRecord.media_path
                );
                if (signedUrl) {
                  hydratedRecord = { ...updatedRecord, media_url: signedUrl };
                }
              }

              if (
                !updatedRecord.deleted_at &&
                (updatedRecord.gift_delivery_id ||
                  updatedRecord.reward_share_id)
              ) {
                const hydratedGifts = await hydrateGiftAndRewardRecords([
                  hydratedRecord,
                ]);
                hydratedRecord = hydratedGifts[0] ?? hydratedRecord;
              }

              const mapped = mapMessageRecordToItem(hydratedRecord, userId);
              setActiveMessages((prev) =>
                prev.map((m) =>
                  m.id === mapped.id
                    ? {
                        ...mapped,
                        mediaUrl: mapped.deletedAt
                          ? null
                          : (mapped.mediaUrl || m.mediaUrl || null),
                        giftDelivery: mapped.deletedAt
                          ? null
                          : (mapped.giftDelivery ?? m.giftDelivery ?? null),
                        rewardShare: mapped.deletedAt
                          ? null
                          : (mapped.rewardShare ?? m.rewardShare ?? null),
                      }
                    : m
                )
              );
            }

            void refreshConversations();
          })();
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'official_gift_deliveries',
          filter: `recipient_id=eq.${userId}`,
        },
        (payload) => {
          const row = payload.new as Parameters<typeof mapGiftDeliveryRow>[0];
          if (!row?.id) return;
          const mappedDelivery = mapGiftDeliveryRow(row);
          setActiveMessages((prev) => {
            let changed = false;
            const next = prev.map((m) => {
              if (m.giftDeliveryId === mappedDelivery.id) {
                changed = true;
                return { ...m, giftDelivery: mappedDelivery };
              }
              return m;
            });
            return changed ? next : prev;
          });
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'conversation_participants',
        },
        (payload) => {
          const row = payload.new as {
            conversation_id?: string;
            user_id?: string;
            chat_theme?: string | null;
            chat_wallpaper_path?: string | null;
            chat_wallpaper_settings?: Record<string, unknown> | null;
          };
          if (
            row?.conversation_id &&
            row.conversation_id === activeConversationIdRef.current
          ) {
            void loadConversationParticipants(row.conversation_id);
          }
          if (row?.user_id === userId && row.conversation_id) {
            if (isValidChatThemeKey(row.chat_theme)) {
              const nextTheme = row.chat_theme;
              setConversationThemes((prev) =>
                prev[row.conversation_id!] === nextTheme
                  ? prev
                  : { ...prev, [row.conversation_id!]: nextTheme }
              );
            } else {
              refreshConversationThemes();
            }
            if ('chat_wallpaper_path' in row) {
              applyRealtimeWallpaperRow(
                row.conversation_id,
                row.chat_wallpaper_path ?? null,
                row.chat_wallpaper_settings
              );
            } else {
              refreshConversationWallpapers();
            }
          }
          void refreshConversations();
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'conversation_participants',
        },
        (payload) => {
          const row = payload.new as {
            conversation_id?: string;
            user_id?: string;
            group_role?: string | null;
            joined_at?: string | null;
            last_delivered_at?: string | null;
            last_read_at?: string | null;
            chat_theme?: string | null;
            chat_wallpaper_path?: string | null;
            chat_wallpaper_settings?: Record<string, unknown> | null;
          };
          if (row?.conversation_id && row?.user_id) {
            if (row.conversation_id === activeConversationIdRef.current) {
              setParticipantReceipts((prev) => {
                const idx = prev.findIndex((r) => r.userId === row.user_id);
                const nextGroupRole =
                  row.group_role === 'co_admin'
                    ? 'co_admin'
                    : row.group_role === 'member'
                      ? 'member'
                      : undefined;
                if (idx === -1) {
                  return [
                    ...prev,
                    {
                      userId: row.user_id!,
                      groupRole: nextGroupRole ?? 'member',
                      joinedAt: row.joined_at ?? null,
                      lastDeliveredAt:
                        row.last_delivered_at ?? row.last_read_at ?? null,
                      lastReadAt: row.last_read_at ?? null,
                    },
                  ];
                }
                const next = [...prev];
                const current = next[idx];
                next[idx] = {
                  ...current,
                  groupRole: nextGroupRole ?? current.groupRole ?? 'member',
                  joinedAt: row.joined_at ?? current.joinedAt,
                  lastDeliveredAt:
                    row.last_delivered_at ??
                    row.last_read_at ??
                    current.lastDeliveredAt,
                  lastReadAt: row.last_read_at ?? current.lastReadAt,
                };
                return next;
              });
            }
            if (row.user_id === userId) {
              if (isValidChatThemeKey(row.chat_theme)) {
                const nextTheme = row.chat_theme;
                setConversationThemes((prev) =>
                  prev[row.conversation_id!] === nextTheme
                    ? prev
                    : { ...prev, [row.conversation_id!]: nextTheme }
                );
              }
              if ('chat_wallpaper_path' in row) {
                applyRealtimeWallpaperRow(
                  row.conversation_id,
                  row.chat_wallpaper_path ?? null,
                  row.chat_wallpaper_settings
                );
              }
              void refreshConversations();
            }
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'conversation_participants',
        },
        (payload) => {
          const oldRow = payload.old as {
            conversation_id?: string;
            user_id?: string;
          };
          if (oldRow?.conversation_id) {
            if (oldRow.user_id === userId) {
              exitRemovedOrLeftGroup(oldRow.conversation_id);
            } else if (
              oldRow.conversation_id === activeConversationIdRef.current
            ) {
              void loadConversationParticipants(oldRow.conversation_id);
            }
          }
          void refreshConversations();
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'conversations',
        },
        (payload) => {
          const updatedConv = payload.new as {
            id?: string;
            is_group?: boolean;
            title?: string | null;
            avatar_url?: string | null;
            created_by?: string | null;
          };
          if (
            updatedConv?.id &&
            updatedConv.is_group &&
            updatedConv.id === activeConversationIdRef.current
          ) {
            setActiveGroupDetails({
              id: updatedConv.id,
              title: updatedConv.title?.trim() || 'Grup Sohbeti',
              avatarUrl: updatedConv.avatar_url ?? null,
              createdBy: updatedConv.created_by ?? null,
            });
            void loadConversationParticipants(updatedConv.id);
          }
          if (updatedConv && !updatedConv.is_group) {
            void fetchDirectoryProfiles(userId).then((dirRes) => {
              if (currentUserIdRef.current === userId && !dirRes.error) {
                setDirectoryUsers(dirRes.users);
              }
            });
          }
          void refreshConversations();
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'profiles',
        },
        (payload) => {
          const updatedProfile = payload.new as ProfileRecord;
          if (!updatedProfile?.id) return;

          if (updatedProfile.id === userId) {
            setOwnProfile(updatedProfile);
            void refreshModerationStatus();
            return;
          }

          const mappedUser = mapProfileToDirectoryItem(updatedProfile);
          setDirectoryUsers((prev) => {
            const exists = prev.some((u) => u.id === mappedUser.id);
            return exists
              ? prev.map((u) => (u.id === mappedUser.id ? mappedUser : u))
              : [...prev, mappedUser];
          });

          setSelectedUser((prev) =>
            prev && prev.id === mappedUser.id ? mappedUser : prev
          );

          setProfileCardUser((prev) =>
            prev && prev.id === mappedUser.id ? mappedUser : prev
          );

          setGroupParticipants((prev) =>
            prev.map((m) => (m.id === mappedUser.id ? mappedUser : m))
          );

          setConversations((prev) =>
            prev.map((chat) =>
              !chat.isGroup && chat.otherUserId === mappedUser.id
                ? {
                    ...chat,
                    displayName: mappedUser.displayName,
                    username: mappedUser.username,
                    avatarUrl: mappedUser.avatarUrl,
                    otherAbout: mappedUser.about ?? null,
                    otherLastSeenAt: mappedUser.lastSeenAt ?? null,
                    otherIsVerified: mappedUser.isVerified ?? false,
                    otherIsOfficial: mappedUser.isOfficial ?? false,
                    otherAccountType:
                      mappedUser.accountType ??
                      (mappedUser.isOfficial ? 'official' : 'standard'),
                  }
                : chat
            )
          );
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'app_settings',
        },
        () => {
          void refreshModerationStatus();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'user_mutes',
          filter: `user_id=eq.${userId}`,
        },
        () => {
          void refreshModerationStatus();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'winter_festival_events',
        },
        () => {
          void fetchMyWinterFestivalState().then((res) => {
            if (currentUserIdRef.current === userId && !res.error) {
              setWinterFestivalState(res.state);
            }
          });
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'winter_festival_participants',
          filter: `user_id=eq.${userId}`,
        },
        () => {
          void fetchMyWinterFestivalState().then((res) => {
            if (currentUserIdRef.current === userId && !res.error) {
              setWinterFestivalState(res.state);
            }
          });
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'winter_festival_user_missions',
          filter: `user_id=eq.${userId}`,
        },
        () => {
          void fetchMyWinterFestivalState().then((res) => {
            if (currentUserIdRef.current === userId && !res.error) {
              setWinterFestivalState(res.state);
            }
          });
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          if (hasSubscribedOnce) {
            void refreshConversations();
            void refreshModerationStatus();
            refreshConversationThemes();
            refreshConversationWallpapers();
            const convId = activeConversationIdRef.current;
            if (convId) {
              void loadConversationHistory(
                convId,
                userId,
                isChatActivelyViewed(),
                { silent: true }
              );
              void loadConversationParticipants(convId);
            }
          }
          hasSubscribedOnce = true;
        }
      });

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityReadSync);
      window.removeEventListener('online', handleOnlineResync);
      void client.removeChannel(channel);
    };
  }, [
    exitRemovedOrLeftGroup,
    loadConversationHistory,
    loadConversationParticipants,
    moderationResolvedUserId,
    moderationStatus.activeBan,
    refreshConversations,
    refreshModerationStatus,
    session?.user?.id,
  ]);

  // Real-time Presence (online/offline) & persisted last_seen_at lifecycle
  useEffect(() => {
    const client = supabase;
    const userId = session?.user?.id;
    const isBanned = Boolean(moderationStatus.activeBan);
    if (!client || !userId || isBanned) {
      setOnlineUserIds(new Set());
      return;
    }

    let active = true;
    const presenceChannel = client.channel('talko-presence:authenticated', {
      config: {
        presence: {
          key: userId,
        },
      },
    });
    presenceChannelRef.current = presenceChannel;

    const syncPresenceState = () => {
      if (!active) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setOnlineUserIds(new Set());
        return;
      }
      const state = presenceChannel.presenceState();
      const nextOnline = new Set<string>();
      for (const [key, metas] of Object.entries(state)) {
        if (Array.isArray(metas) && metas.length > 0) {
          nextOnline.add(key);
        }
      }
      setOnlineUserIds(nextOnline);
    };

    presenceChannel
      .on('presence', { event: 'sync' }, syncPresenceState)
      .on('presence', { event: 'join' }, syncPresenceState)
      .on('presence', { event: 'leave' }, syncPresenceState)
      .subscribe((status) => {
        if (!active) return;
        if (status === 'SUBSCRIBED') {
          if (typeof navigator === 'undefined' || navigator.onLine !== false) {
            void presenceChannel.track({
              user_id: userId,
              online_at: new Date().toISOString(),
            });
            void touchOwnLastSeen();
          }
        } else if (
          status === 'CLOSED' ||
          status === 'CHANNEL_ERROR' ||
          status === 'TIMED_OUT'
        ) {
          setOnlineUserIds(new Set());
        }
      });

    const heartbeatTimer = window.setInterval(() => {
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        void touchOwnLastSeen();
      }
    }, 60_000);

    const handleOnline = () => {
      if (presenceChannel.state === 'joined') {
        void presenceChannel.track({
          user_id: userId,
          online_at: new Date().toISOString(),
        });
        syncPresenceState();
      }
      void touchOwnLastSeen();
    };

    const handleOffline = () => {
      setOnlineUserIds(new Set());
      setTypingUsersById({});
      void presenceChannel.untrack();
    };

    const handleVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        (typeof navigator === 'undefined' || navigator.onLine !== false)
      ) {
        void touchOwnLastSeen();
      }
    };

    let unloadFlushed = false;
    const handlePageUnload = () => {
      if (unloadFlushed) return;
      unloadFlushed = true;
      if (accessTokenRef.current) {
        touchOwnLastSeenKeepalive(accessTokenRef.current);
      }
      void presenceChannel.untrack();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageUnload);
    window.addEventListener('beforeunload', handlePageUnload);

    return () => {
      active = false;
      window.clearInterval(heartbeatTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageUnload);
      window.removeEventListener('beforeunload', handlePageUnload);
      if (presenceChannelRef.current === presenceChannel) {
        presenceChannelRef.current = null;
      }
      void presenceChannel.untrack();
      void client.removeChannel(presenceChannel);
    };
  }, [moderationStatus.activeBan, session?.user?.id]);

  // Keep relative "Bugün / Dün" labels accurate across minute/midnight rollovers
  useEffect(() => {
    if (!session?.user?.id) return;
    const timer = window.setInterval(() => {
      setNowTick(new Date());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [session?.user?.id]);

  const activeChat = useMemo(
    () =>
      activeConversationId
        ? conversations.find((c) => c.id === activeConversationId) ?? null
        : null,
    [activeConversationId, conversations]
  );

  const effectiveIsOfficial = moderationSchemaReady
    ? moderationStatus.isOfficial
    : Boolean(ownProfile?.is_official || ownProfile?.account_type === 'official');

  const targetIsBanned =
    workspaceMode === 'chat' &&
    Boolean(activeChat?.otherIsBanned || selectedUser?.isBanned);

  const targetIsOfficial =
    workspaceMode === 'chat' &&
    !targetIsBanned &&
    Boolean(selectedUser?.isOfficial ?? activeChat?.otherIsOfficial);

  useEffect(() => {
    if (!targetIsBanned || !activeChat?.otherUserId) return;
    setSelectedUser((prev) =>
      prev && prev.id === activeChat.otherUserId ? null : prev
    );
    setProfileCardUser((prev) =>
      prev && prev.id === activeChat.otherUserId
        ? { ...prev, isBanned: true }
        : prev
    );
  }, [activeChat?.otherUserId, targetIsBanned]);

  const typingTopic = useMemo(() => {
    const userId = session?.user?.id;
    if (
      !userId ||
      moderationStatus.activeBan ||
      targetIsBanned ||
      (targetIsOfficial && !effectiveIsOfficial)
    ) {
      return null;
    }
    return buildTypingChannelTopic({
      mode: workspaceMode,
      currentUserId: userId,
      otherUserId: selectedUser?.id ?? null,
      conversationId: activeConversationId,
    });
  }, [
    activeConversationId,
    effectiveIsOfficial,
    moderationStatus.activeBan,
    selectedUser?.id,
    session?.user?.id,
    targetIsBanned,
    targetIsOfficial,
    workspaceMode,
  ]);

  // Ephemeral DM & Group typing indicator channel (strictly scoped to active chat / group members)
  useEffect(() => {
    const client = supabase;
    const userId = session?.user?.id;
    setTypingUsersById({});

    if (!client || !userId || !typingTopic) {
      typingChannelRef.current = null;
      typingChannelConversationIdRef.current = null;
      return;
    }

    let active = true;
    const typingChannel = client.channel(typingTopic, {
      config: {
        broadcast: { self: false },
      },
    });
    typingChannelRef.current = typingChannel;
    typingChannelConversationIdRef.current = activeConversationId;

    typingChannel
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        if (!active || !payload || typeof payload !== 'object') return;
        const data = payload as {
          senderId?: unknown;
          conversationId?: unknown;
          isTyping?: unknown;
        };
        const senderId =
          typeof data.senderId === 'string' ? data.senderId : null;
        const isTyping = data.isTyping === true;
        if (!senderId || senderId === userId) return;

        if (workspaceMode === 'chat') {
          if (senderId !== selectedUserRef.current?.id) return;
          if (!isTyping) {
            setTypingUsersById((prev) => {
              if (!(senderId in prev)) return prev;
              const next = { ...prev };
              delete next[senderId];
              return next;
            });
            return;
          }
          const displayName =
            selectedUserRef.current?.displayName || 'Kullanıcı';
          setTypingUsersById((prev) => ({
            ...prev,
            [senderId]: {
              displayName,
              expiresAt: Date.now() + 4000,
            },
          }));
          return;
        }

        if (
          !activeConversationIdRef.current ||
          (typeof data.conversationId === 'string' &&
            data.conversationId !== activeConversationIdRef.current)
        ) {
          return;
        }

        const member = groupParticipantsRef.current.find(
          (m) => m.id === senderId
        );
        if (!member) return;

        if (!isTyping) {
          setTypingUsersById((prev) => {
            if (!(senderId in prev)) return prev;
            const next = { ...prev };
            delete next[senderId];
            return next;
          });
          return;
        }

        setTypingUsersById((prev) => ({
          ...prev,
          [senderId]: {
            displayName: member.displayName || `@${member.username}`,
            expiresAt: Date.now() + 4000,
          },
        }));
      })
      .subscribe((status) => {
        if (!active) return;
        if (
          status === 'CLOSED' ||
          status === 'CHANNEL_ERROR' ||
          status === 'TIMED_OUT'
        ) {
          setTypingUsersById({});
        }
      });

    return () => {
      active = false;
      if (typingChannelRef.current === typingChannel) {
        typingChannelRef.current = null;
        typingChannelConversationIdRef.current = null;
      }
      setTypingUsersById({});
      void client.removeChannel(typingChannel);
    };
  }, [session?.user?.id, workspaceMode, typingTopic]);

  // Auto-expire remote typing state if sender disconnects mid-typing
  useEffect(() => {
    const entries = Object.entries(typingUsersById);
    if (entries.length === 0) return;

    const nextExpiryMs = Math.max(
      150,
      Math.min(...entries.map(([, v]) => v.expiresAt)) - Date.now()
    );

    const timer = window.setTimeout(() => {
      const now = Date.now();
      setTypingUsersById((prev) => {
        let changed = false;
        const next: typeof prev = {};
        for (const [id, info] of Object.entries(prev)) {
          if (info.expiresAt > now) {
            next[id] = info;
          } else {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, nextExpiryMs);

    return () => window.clearTimeout(timer);
  }, [typingUsersById]);

  // Resolve single-founder Talko AI appearance permission (enforced again server/DB-side)
  useEffect(() => {
    const userId = session?.user?.id ?? null;
    if (!userId) {
      setIsTalkoAiFounder(false);
      return;
    }
    let active = true;
    void (async () => {
      const [rpcFounder, apiStatus] = await Promise.all([
        fetchIsTalkoAiFounderRpc(),
        fetchTalkoAiStatus(),
      ]);
      if (!active) return;
      setIsTalkoAiFounder(Boolean(rpcFounder || apiStatus?.isFounder));
    })();
    return () => {
      active = false;
    };
  }, [session?.user?.id]);

  // Load latest Talko Spark DM message so the chat appears normally in Sohbetler once used
  useEffect(() => {
    const userId = session?.user?.id ?? null;
    if (!userId) {
      setTalkoAiLatest(null);
      return;
    }
    let active = true;
    void fetchTalkoAiDmLatestSummary(userId).then((latest) => {
      if (active) setTalkoAiLatest(latest);
    });
    return () => {
      active = false;
    };
  }, [session?.user?.id]);

  const chatsWithTalkoSpark = useMemo<ChatSummary[]>(() => {
    if (!talkoAiLatest) return conversations;
    const cleanPreview = talkoAiLatest.body
      .replace(/```[\s\S]*?```/g, '[Kod]')
      .replace(/[*_~`>#]+/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const preview =
      talkoAiLatest.role === 'user'
        ? `Sen: ${cleanPreview || 'Görsel'}`
        : cleanPreview || 'Yanıt';
    const sparkSummary: ChatSummary = {
      id: TALKO_SPARK_DM_CHAT_ID,
      displayName: 'Talko Spark',
      username: 'talkospark',
      otherUserId: null,
      otherIsOfficial: true,
      avatarUrl: null,
      lastMessagePreview: preview,
      lastMessageAt: formatChatListTime(talkoAiLatest.createdAt),
      lastMessageAtIso: talkoAiLatest.createdAt,
      unreadCount: 0,
      isGroup: false,
    };
    return sortChatsByLatest([...conversations, sparkSummary]);
  }, [conversations, talkoAiLatest]);

  // Subscribe to isolated Talko AI group Realtime Broadcast stream (3-phase live typing + deltas)
  useEffect(() => {
    const userId = session?.user?.id ?? null;
    if (
      !supabase ||
      !userId ||
      workspaceMode !== 'group' ||
      !activeConversationId
    ) {
      return;
    }

    const client = supabase;
    const convId = activeConversationId;
    const streamChannel = client.channel(`talko-ai-stream:${convId}`);

    streamChannel
      .on('broadcast', { event: 'ai_stream' }, ({ payload }) => {
        const data = payload as {
          conversationId?: string;
          requestId?: string;
          phase?: 'preparing' | 'delta' | 'completed' | 'error';
          seq?: number;
          delta?: string;
          error?: string;
          message?: MessageRecord | null;
        } | null;

        if (!data || !data.requestId || data.conversationId !== convId) {
          return;
        }

        const requestId = data.requestId;

        if (data.phase === 'preparing') {
          setGroupAiStreamsByConv((prev) => ({
            ...prev,
            [convId]: {
              conversationId: convId,
              requestId,
              phase: 'preparing',
              text: '',
              lastSeq: 0,
              updatedAt: Date.now(),
            },
          }));
          return;
        }

        if (data.phase === 'delta') {
          const seq = Number(data.seq ?? 0);
          const delta = typeof data.delta === 'string' ? data.delta : '';
          if (!delta) return;
          setGroupAiStreamsByConv((prev) => {
            const current = prev[convId];
            if (current && current.requestId === requestId && seq <= current.lastSeq) {
              return prev;
            }
            const baseText =
              current && current.requestId === requestId ? current.text : '';
            return {
              ...prev,
              [convId]: {
                conversationId: convId,
                requestId,
                phase: 'streaming',
                text: baseText + delta,
                lastSeq: seq,
                updatedAt: Date.now(),
              },
            };
          });
          return;
        }

        if (data.phase === 'completed') {
          if (data.message && data.message.id) {
            const completedItem = mapMessageRecordToItem(data.message, userId);
            if (activeConversationIdRef.current === convId) {
              setActiveMessages((prev) =>
                mergeAndSortMessages([...prev, completedItem])
              );
            }
            const previewText = formatGiftConversationPreview(data.message);
            setConversations((prev) =>
              sortChatsByLatest(
                prev.map((c) =>
                  c.id === convId
                    ? {
                        ...c,
                        lastMessagePreview: previewText,
                        lastMessageAt: formatChatListTime(
                          data.message!.created_at
                        ),
                        lastMessageAtIso: data.message!.created_at,
                      }
                    : c
                )
              )
            );
          }
          setGroupAiStreamsByConv((prev) => {
            const current = prev[convId];
            if (
              !current ||
              (current.requestId !== requestId &&
                !current.requestId.startsWith('pending-'))
            ) {
              return prev;
            }
            const next = { ...prev };
            delete next[convId];
            return next;
          });
          return;
        }

        if (data.phase === 'error') {
          setGroupAiStreamsByConv((prev) => ({
            ...prev,
            [convId]: {
              conversationId: convId,
              requestId,
              phase: 'error',
              text: '',
              lastSeq: prev[convId]?.lastSeq ?? 0,
              error: data.error || 'Talko Spark yanıtı üretilirken hata oluştu.',
              updatedAt: Date.now(),
            },
          }));
        }
      })
      .subscribe();

    return () => {
      void client.removeChannel(streamChannel);
    };
  }, [activeConversationId, session?.user?.id, workspaceMode]);

  // Resolve verified Muse account UUID via read-only RPC (no email leak)
  useEffect(() => {
    const userId = session?.user?.id ?? null;
    if (!userId) {
      setMuseUserId(null);
      setMuseDmTypingExpiresAt(null);
      setIsTalkoAiFounder(false);
      setTalkoAiOpen(false);
      setGroupAiStreamsByConv({});
      return;
    }

    const ownEmail = session?.user?.email?.trim().toLowerCase() ?? '';
    const ownFallbackId = ownEmail === MUSE_EMAIL ? userId : null;
    if (ownFallbackId) {
      setMuseUserId(ownFallbackId);
      preloadMuseAvatarGifs();
    }

    let active = true;
    void (async () => {
      const resolvedId = await fetchMuseAccountUserId();
      if (!active) return;
      const nextId = resolvedId ?? ownFallbackId;
      setMuseUserId(nextId);
      if (nextId) {
        preloadMuseAvatarGifs();
      }
    })();

    return () => {
      active = false;
    };
  }, [session?.user?.id, session?.user?.email]);

  const museDirectChat = useMemo(() => {
    const userId = session?.user?.id;
    if (!userId || !museUserId || userId === museUserId) return null;
    return (
      conversations.find(
        (chat) =>
          !chat.isGroup &&
          chat.otherUserId === museUserId &&
          !chat.otherIsBanned
      ) ?? null
    );
  }, [conversations, museUserId, session?.user?.id]);

  const museDmTopic = useMemo(() => {
    const userId = session?.user?.id;
    if (
      !userId ||
      !museUserId ||
      userId === museUserId ||
      !museDirectChat ||
      moderationStatus.activeBan
    ) {
      return null;
    }
    return buildTypingChannelTopic({
      mode: 'chat',
      currentUserId: userId,
      otherUserId: museUserId,
    });
  }, [
    moderationStatus.activeBan,
    museDirectChat,
    museUserId,
    session?.user?.id,
  ]);

  // Background 1:1 DM typing listener so the Chats list row swaps to Muse's
  // typing GIF even when another chat or list view is active. Strictly scoped
  // to this user's own DM pair topic; never subscribes when DM is already open.
  useEffect(() => {
    const client = supabase;
    const userId = session?.user?.id;
    setMuseDmTypingExpiresAt(null);

    if (
      !client ||
      !userId ||
      !museUserId ||
      userId === museUserId ||
      !museDmTopic ||
      typingTopic === museDmTopic
    ) {
      return;
    }

    let active = true;
    const bgChannel = client.channel(museDmTopic, {
      config: {
        broadcast: { self: false },
      },
    });

    bgChannel
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        if (!active || !payload || typeof payload !== 'object') return;
        const data = payload as {
          senderId?: unknown;
          isTyping?: unknown;
        };
        if (data.senderId !== museUserId) return;
        if (data.isTyping === true) {
          setMuseDmTypingExpiresAt(Date.now() + 4000);
        } else {
          setMuseDmTypingExpiresAt(null);
        }
      })
      .subscribe((status) => {
        if (!active) return;
        if (
          status === 'CLOSED' ||
          status === 'CHANNEL_ERROR' ||
          status === 'TIMED_OUT'
        ) {
          setMuseDmTypingExpiresAt(null);
        }
      });

    return () => {
      active = false;
      setMuseDmTypingExpiresAt(null);
      void client.removeChannel(bgChannel);
    };
  }, [museDmTopic, museUserId, session?.user?.id, typingTopic]);

  // Auto-expire background Muse DM typing state if Muse disconnects mid-typing
  useEffect(() => {
    if (museDmTypingExpiresAt === null) return;
    const delayMs = Math.max(150, museDmTypingExpiresAt - Date.now());
    const timer = window.setTimeout(() => {
      setMuseDmTypingExpiresAt(null);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [museDmTypingExpiresAt]);

  const museTypingChatId = useMemo(() => {
    if (!museDirectChat || !museUserId) return null;
    const typingInOpenDm =
      workspaceMode === 'chat' &&
      selectedUser?.id === museUserId &&
      Boolean(typingUsersById[museUserId]);
    const typingInBackground = museDmTypingExpiresAt !== null;
    return typingInOpenDm || typingInBackground ? museDirectChat.id : null;
  }, [
    museDirectChat,
    museDmTypingExpiresAt,
    museUserId,
    selectedUser?.id,
    typingUsersById,
    workspaceMode,
  ]);

  const handleTypingChange = useCallback((isTyping: boolean) => {
    const userId = currentUserIdRef.current;
    const channel = typingChannelRef.current;
    if (!userId || !channel) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return;
    }
    void channel.send({
      type: 'broadcast',
      event: 'typing',
      payload: {
        senderId: userId,
        conversationId:
          typingChannelConversationIdRef.current ??
          activeConversationIdRef.current,
        isTyping,
      },
    });
  }, []);

  const handleSignOut = useCallback(async () => {
    if (!supabase) return;
    if (typingChannelRef.current && session?.user?.id) {
      void typingChannelRef.current.send({
        type: 'broadcast',
        event: 'typing',
        payload: {
          senderId: session.user.id,
          conversationId: activeConversationIdRef.current,
          isTyping: false,
        },
      });
    }
    if (presenceChannelRef.current) {
      await presenceChannelRef.current.untrack();
    }
    await touchOwnLastSeen();
    if (session?.user?.id) {
      saveActiveChatSession(session.user.id, null, null);
    }
    setMuseDmTypingExpiresAt(null);
    setTalkoAiOpen(false);
    setIsTalkoAiFounder(false);
    setGroupAiStreamsByConv({});
    stopAllVoicePlayback();
    evictVoiceSignedUrlCache();
    await clearAllVoiceCache();
    await supabase.auth.signOut();
  }, [session?.user?.id]);

  const handleTabChange = useCallback((tab: ActiveTab) => {
    setActiveTab(tab);
    setMobileRightOpen(false);
  }, []);

  const handleSelectChat = useCallback(
    async (chat: ChatSummary) => {
      if (chat.id === TALKO_SPARK_DM_CHAT_ID) {
        setTalkoAiOpen(true);
        setSendError(null);
        mobileRightOpenRef.current = true;
        setMobileRightOpen(true);
        return;
      }
      const userId = session?.user?.id;
      if (!userId) return;

      userSelectedChatRef.current = true;
      setTalkoAiOpen(false);
      chatSelectionSeqRef.current += 1;
      historyLoadSeqRef.current += 1;
      olderLoadSeqRef.current += 1;

      const userFromDirectory = chat.otherIsBanned
        ? null
        : chat.otherUserId
          ? directoryUsers.find((u) => u.id === chat.otherUserId) ?? {
              id: chat.otherUserId,
              displayName: chat.displayName,
              username: chat.username ?? '',
              avatarUrl: chat.avatarUrl,
              about: chat.otherAbout,
              lastSeenAt: chat.otherLastSeenAt ?? null,
              role: 'user' as const,
              isVerified: chat.otherIsVerified ?? false,
              isOfficial: chat.otherIsOfficial ?? false,
              accountType:
                chat.otherAccountType ??
                (chat.otherIsOfficial ? 'official' : 'standard'),
            }
          : null;

      const targetKey = getChatTargetKey(chat.id, chat.otherUserId ?? null);
      const pendingFailed = targetKey
        ? failedMessagesByTargetRef.current[targetKey] ?? []
        : [];

      selectedUserRef.current = userFromDirectory;
      setSelectedUser(userFromDirectory);
      workspaceModeRef.current = chat.isGroup ? 'group' : 'chat';
      setWorkspaceMode(chat.isGroup ? 'group' : 'chat');
      setGroupParticipants([]);
      setParticipantReceipts([]);
      setActiveGroupDetails(
        chat.isGroup
          ? {
              id: chat.id,
              title: chat.displayName,
              avatarUrl: chat.avatarUrl,
              createdBy: null,
            }
          : null
      );
      setGroupInfoModalOpen(false);
      setSendError(null);
      setMessagesError(null);
      setHasMoreMessages(false);
      setLoadingOlderMessages(false);
      setActiveMessages(pendingFailed);
      activeConversationIdRef.current = chat.id;
      setActiveConversationId(chat.id);
      mobileRightOpenRef.current = true;
      setMobileRightOpen(true);

      saveActiveChatSession(userId, chat.id, chat.otherUserId ?? null);
      await Promise.all([
        loadConversationHistory(chat.id, userId, true),
        loadConversationParticipants(chat.id),
        ...(chat.isGroup ? [loadGroupDetails(chat.id)] : []),
      ]);
    },
    [
      directoryUsers,
      loadConversationHistory,
      loadConversationParticipants,
      loadGroupDetails,
      session?.user?.id,
    ]
  );

  const handleOpenUserProfile = useCallback(
    (user: UserDirectoryItem | null) => {
      if (!user) return;
      setProfileCardUser(user);
    },
    []
  );

  const handleStartChatFromProfile = useCallback(
    async (user: UserDirectoryItem | null) => {
      if (user && (user.isBanned || user.isDeleted)) {
        setMessagesError(
          user.isDeleted
            ? 'Bu kullanıcı hesabı silinmiş veya artık kullanılamıyor. Özel sohbet başlatılamaz.'
            : 'Bu kullanıcı banlandığı için özel sohbet başlatılamaz ve mesaj gönderilemez.'
        );
        return;
      }
      const userId = session?.user?.id;
      userSelectedChatRef.current = true;
      setTalkoAiOpen(false);
      const selectionSeq = ++chatSelectionSeqRef.current;
      historyLoadSeqRef.current += 1;
      olderLoadSeqRef.current += 1;

      selectedUserRef.current = user;
      setSelectedUser(user);
      workspaceModeRef.current = 'chat';
      setWorkspaceMode('chat');
      setGroupParticipants([]);
      setParticipantReceipts([]);
      setActiveGroupDetails(null);
      setGroupInfoModalOpen(false);
      setActiveTab('chats');
      setSendError(null);
      setMessagesError(null);
      setHasMoreMessages(false);
      setLoadingOlderMessages(false);
      mobileRightOpenRef.current = true;
      setMobileRightOpen(true);

      if (!user || !userId) {
        activeConversationIdRef.current = null;
        setActiveConversationId(null);
        setActiveMessages([]);
        setMessagesLoading(false);
        return;
      }

      // Check already-loaded conversations first, then query Supabase
      const existing = conversations.find(
        (c) => !c.isGroup && c.otherUserId === user.id
      );

      let convId = existing?.id ?? null;
      const initialTargetKey = getChatTargetKey(convId, user.id);
      setActiveMessages(
        initialTargetKey
          ? failedMessagesByTargetRef.current[initialTargetKey] ?? []
          : []
      );
      activeConversationIdRef.current = convId;
      setActiveConversationId(convId);

      if (!convId) {
        setMessagesLoading(true);
        const lookup = await findDirectConversation(user.id);
        if (
          selectionSeq !== chatSelectionSeqRef.current ||
          currentUserIdRef.current !== userId
        ) {
          return;
        }
        if (lookup.error) {
          setMessagesError(lookup.error);
          setMessagesLoading(false);
          return;
        }
        convId = lookup.conversationId;
        activeConversationIdRef.current = convId;
        setActiveConversationId(convId);
        if (convId) {
          const resolvedKey = getChatTargetKey(convId, user.id);
          const draftFailed =
            failedMessagesByTargetRef.current[`user:${user.id}`] ?? [];
          const convFailed = resolvedKey
            ? failedMessagesByTargetRef.current[resolvedKey] ?? []
            : [];
          if (draftFailed.length > 0 || convFailed.length > 0) {
            setActiveMessages(mergeAndSortMessages([...convFailed, ...draftFailed]));
          }
        }
      }

      saveActiveChatSession(userId, convId, user.id);

      if (convId) {
        await Promise.all([
          loadConversationHistory(convId, userId, true),
          loadConversationParticipants(convId),
        ]);
      } else {
        setMessagesLoading(false);
      }
    },
    [
      conversations,
      loadConversationHistory,
      loadConversationParticipants,
      session?.user?.id,
    ]
  );

  const handleOpenDirectChatFromCard = useCallback(
    (user: UserDirectoryItem) => {
      if (user.isBanned || user.isDeleted) {
        return;
      }
      setProfileCardUser(null);
      if (
        workspaceMode === 'chat' &&
        selectedUserRef.current?.id === user.id
      ) {
        setSelectedUser(user);
        setTalkoAiOpen(false);
        setActiveTab('chats');
        mobileRightOpenRef.current = true;
        setMobileRightOpen(true);
        if (activeConversationIdRef.current && session?.user?.id) {
          void markConversationRead(
            activeConversationIdRef.current,
            session.user.id
          );
          const convId = activeConversationIdRef.current;
          setConversations((prev) =>
            prev.map((c) => (c.id === convId ? { ...c, unreadCount: 0 } : c))
          );
        }
        return;
      }
      void handleStartChatFromProfile(user);
    },
    [handleStartChatFromProfile, session?.user?.id, workspaceMode]
  );

  const handleProfileCardRefreshed = useCallback(
    (refreshed: UserDirectoryItem) => {
      setProfileCardUser((prev) =>
        prev && prev.id === refreshed.id ? refreshed : prev
      );
      setGroupParticipants((prev) =>
        prev.map((m) => (m.id === refreshed.id ? refreshed : m))
      );
      if (refreshed.isBanned || refreshed.isDeleted) {
        setSelectedUser((prev) =>
          prev && prev.id === refreshed.id ? null : prev
        );
        setDirectoryUsers((prev) =>
          prev.filter((u) => u.id !== refreshed.id)
        );
      } else {
        setSelectedUser((prev) =>
          prev && prev.id === refreshed.id ? refreshed : prev
        );
        setDirectoryUsers((prev) =>
          prev.map((u) => (u.id === refreshed.id ? refreshed : u))
        );
      }
    },
    []
  );

  const handleSendMessage = useCallback(
    async (body: string): Promise<boolean> => {
      const userId = session?.user?.id;
      const recipientId = selectedUserRef.current?.id ?? null;
      const currentConvId = activeConversationIdRef.current;
      const targetKey = getChatTargetKey(currentConvId, recipientId);

      if (moderationStatus.activeBan) {
        setSendError('Hesabınız banlı olduğu için mesaj gönderemezsiniz.');
        return false;
      }

      if (moderationStatus.activeMute) {
        setSendError(
          'Hesabınız geçici olarak susturuldu. Mesaj gönderemezsiniz.'
        );
        return false;
      }

      const currentChat = currentConvId
        ? conversations.find((c) => c.id === currentConvId) ?? null
        : null;
      if (
        (currentChat && !currentChat.isGroup && currentChat.otherIsBanned) ||
        selectedUserRef.current?.isBanned
      ) {
        setSendError('Bu hesap banlandığı için mesaj gönderemezsiniz.');
        return false;
      }
      if (selectedUserRef.current?.isDeleted) {
        setSendError(
          'Bu kullanıcı hesabı silinmiş veya artık kullanılamıyor. Mesaj gönderemezsiniz.'
        );
        return false;
      }

      const targetIsOfficialRecipient = Boolean(
        selectedUserRef.current?.isOfficial ||
          (currentChat && !currentChat.isGroup && currentChat.otherIsOfficial)
      );
      if (targetIsOfficialRecipient && !effectiveIsOfficial) {
        setSendError('Bu hesaba mesaj gönderilemez.');
        return false;
      }

      if (!userId || (!currentConvId && !recipientId)) {
        setSendError('Mesaj göndermek için geçerli bir alıcı seçilmelidir.');
        return false;
      }

      setSendError(null);
      setSendingMessage(true);

      const nowIso = new Date().toISOString();
      const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const optimisticMsg: ChatMessageItem = {
        id: tempId,
        conversationId: currentConvId ?? undefined,
        senderId: userId,
        body,
        createdAt: nowIso,
        timestamp: formatMessageTime(nowIso),
        direction: 'outgoing',
        status: 'sending',
      };

      setActiveMessages((prev) => mergeAndSortMessages([...prev, optimisticMsg]));

      const optimisticTargetIsGroup = currentConvId
        ? conversations.find((c) => c.id === currentConvId)?.isGroup ??
          workspaceModeRef.current === 'group'
        : workspaceModeRef.current === 'group';
      const pendingAiRequestId =
        currentConvId && optimisticTargetIsGroup && hasTalkoAiMention(body)
          ? `pending-${tempId}`
          : null;

      if (pendingAiRequestId && currentConvId) {
        setGroupAiStreamsByConv((prev) => ({
          ...prev,
          [currentConvId]: {
            conversationId: currentConvId,
            requestId: pendingAiRequestId,
            phase: 'preparing',
            text: '',
            lastSeq: 0,
            updatedAt: Date.now(),
          },
        }));
      }

      const { message, error } = await sendPersistentMessage({
        currentUserId: userId,
        recipientId,
        conversationId: currentConvId,
        body,
      });

      setSendingMessage(false);

      const isStillOnSameTarget = currentConvId
        ? activeConversationIdRef.current === currentConvId
        : !activeConversationIdRef.current &&
          workspaceModeRef.current === 'chat' &&
          selectedUserRef.current?.id === recipientId;

      if (error || !message) {
        if (pendingAiRequestId && currentConvId) {
          setGroupAiStreamsByConv((prev) => {
            const current = prev[currentConvId];
            if (!current || current.requestId !== pendingAiRequestId) return prev;
            const next = { ...prev };
            delete next[currentConvId];
            return next;
          });
        }
        const failedMsg: ChatMessageItem = {
          ...optimisticMsg,
          status: 'failed',
        };
        if (targetKey) {
          const existingFailed =
            failedMessagesByTargetRef.current[targetKey] ?? [];
          failedMessagesByTargetRef.current[targetKey] = mergeAndSortMessages([
            ...existingFailed.filter((m) => m.id !== tempId),
            failedMsg,
          ]);
        }
        if (isStillOnSameTarget) {
          setActiveMessages((prev) =>
            mergeAndSortMessages([
              ...prev.filter((m) => m.id !== tempId),
              failedMsg,
            ])
          );
          setSendError(error || 'Mesaj veritabanına kaydedilemedi.');
        }
        if (
          error &&
          /ban|susturul|42501|row-level security|mesaj gönderilemez/i.test(
            error
          )
        ) {
          void refreshModerationStatus();
          void refreshConversations();
          void fetchDirectoryProfiles(userId).then((dirRes) => {
            if (currentUserIdRef.current === userId && !dirRes.error) {
              setDirectoryUsers(dirRes.users);
            }
          });
        }
        return false;
      }

      const persistedItem = mapMessageRecordToItem(message, userId);
      notifyMessageSentSound(message.id);

      // Adopt conversationId only if user is still looking at the exact draft where send began
      if (
        isStillOnSameTarget &&
        activeConversationIdRef.current !== message.conversation_id
      ) {
        activeConversationIdRef.current = message.conversation_id;
        setActiveConversationId(message.conversation_id);
        saveActiveChatSession(userId, message.conversation_id, recipientId);
        void loadConversationParticipants(message.conversation_id);
      }

      if (
        isStillOnSameTarget ||
        activeConversationIdRef.current === message.conversation_id
      ) {
        setActiveMessages((prev) =>
          mergeAndSortMessages([
            ...prev.filter((m) => m.id !== tempId),
            persistedItem,
          ])
        );
      }

      setConversations((prev) =>
        sortChatsByLatest(
          prev.map((c) =>
            c.id === message.conversation_id
              ? {
                  ...c,
                  lastMessagePreview: persistedItem.body,
                  lastMessageAt: formatChatListTime(message.created_at),
                  lastMessageAtIso: message.created_at,
                  unreadCount: 0,
                }
              : c
          )
        )
      );

      void refreshConversations();

      const targetConvIsGroup =
        conversations.find((c) => c.id === message.conversation_id)?.isGroup ??
        workspaceModeRef.current === 'group';
      if (targetConvIsGroup && hasTalkoAiMention(message.body)) {
        void invokeGroupTalkoAi({
          conversationId: message.conversation_id,
          triggerMessageId: message.id,
        }).then((aiRes) => {
          if (!aiRes.ok && aiRes.error) {
            setGroupAiStreamsByConv((prev) => ({
              ...prev,
              [message.conversation_id]: {
                conversationId: message.conversation_id,
                requestId: `err-${message.id}`,
                phase: 'error',
                text: '',
                lastSeq: 0,
                error: aiRes.error || 'Talko Spark çağrısı başlatılamadı.',
                updatedAt: Date.now(),
              },
            }));
          }
        });
      }

      return true;
    },
    [
      conversations,
      effectiveIsOfficial,
      loadConversationParticipants,
      moderationStatus.activeBan,
      moderationStatus.activeMute,
      refreshConversations,
      refreshModerationStatus,
      session?.user?.id,
    ]
  );

  const handleDismissFailedMessage = useCallback((messageId: string) => {
    const savedImg = failedImageFilesByIdRef.current.get(messageId);
    if (savedImg) {
      URL.revokeObjectURL(savedImg.previewUrl);
      failedImageFilesByIdRef.current.delete(messageId);
    }
    const convId = activeConversationIdRef.current;
    const recipientId = selectedUserRef.current?.id ?? null;
    for (const key of [
      getChatTargetKey(convId, recipientId),
      convId ? `conv:${convId}` : null,
      recipientId ? `user:${recipientId}` : null,
    ]) {
      if (!key || !failedMessagesByTargetRef.current[key]) continue;
      const filtered = failedMessagesByTargetRef.current[key].filter(
        (m) => m.id !== messageId
      );
      if (filtered.length > 0) {
        failedMessagesByTargetRef.current[key] = filtered;
      } else {
        delete failedMessagesByTargetRef.current[key];
      }
    }
    setActiveMessages((prev) => prev.filter((m) => m.id !== messageId));
    setSendError(null);
  }, []);

  const handleSendImage = useCallback(
    async (file: File, caption: string): Promise<boolean> => {
      const userId = session?.user?.id;
      const recipientId = selectedUserRef.current?.id ?? null;
      const currentConvId = activeConversationIdRef.current;
      const targetKey = getChatTargetKey(currentConvId, recipientId);

      if (moderationStatus.activeBan) {
        setSendError('Hesabınız banlı olduğu için görsel gönderemezsiniz.');
        return false;
      }

      if (moderationStatus.activeMute) {
        setSendError(
          'Hesabınız geçici olarak susturuldu. Mesaj gönderemezsiniz.'
        );
        return false;
      }

      const currentChat = currentConvId
        ? conversations.find((c) => c.id === currentConvId) ?? null
        : null;
      if (
        (currentChat && !currentChat.isGroup && currentChat.otherIsBanned) ||
        selectedUserRef.current?.isBanned
      ) {
        setSendError('Bu hesap banlandığı için mesaj gönderemezsiniz.');
        return false;
      }
      if (selectedUserRef.current?.isDeleted) {
        setSendError(
          'Bu kullanıcı hesabı silinmiş veya artık kullanılamıyor. Mesaj gönderemezsiniz.'
        );
        return false;
      }

      const targetIsOfficialRecipient = Boolean(
        selectedUserRef.current?.isOfficial ||
          (currentChat && !currentChat.isGroup && currentChat.otherIsOfficial)
      );
      if (targetIsOfficialRecipient && !effectiveIsOfficial) {
        setSendError('Bu hesaba mesaj gönderilemez.');
        return false;
      }

      if (!userId || (!currentConvId && !recipientId)) {
        setSendError(
          'Fotoğraf göndermek için geçerli bir alıcı seçilmelidir.'
        );
        return false;
      }

      setSendError(null);
      setUploadingImage(true);

      // Optimistic preview + immediate Spark bubble strictly scoped to group @TalkoSpark image sends
      const isSparkGroupImage = Boolean(
        currentConvId &&
          (currentChat?.isGroup ?? workspaceModeRef.current === 'group') &&
          hasTalkoAiMention(caption)
      );
      let tempId: string | null = null;
      let localPreviewUrl: string | null = null;
      let pendingAiRequestId: string | null = null;
      let optimisticImgMsg: ChatMessageItem | null = null;

      if (isSparkGroupImage && currentConvId) {
        const nowIso = new Date().toISOString();
        tempId = `temp-img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        localPreviewUrl = URL.createObjectURL(file);
        pendingAiRequestId = `pending-${tempId}`;
        optimisticImgMsg = {
          id: tempId,
          conversationId: currentConvId,
          senderId: userId,
          body: caption.trim(),
          messageType: 'image',
          mediaUrl: localPreviewUrl,
          mediaMime: file.type,
          mediaSize: file.size,
          createdAt: nowIso,
          timestamp: formatMessageTime(nowIso),
          direction: 'outgoing',
          status: 'sending',
        };
        setActiveMessages((prev) =>
          mergeAndSortMessages([...prev, optimisticImgMsg!])
        );
        setGroupAiStreamsByConv((prev) => ({
          ...prev,
          [currentConvId]: {
            conversationId: currentConvId,
            requestId: pendingAiRequestId!,
            phase: 'preparing',
            text: '',
            lastSeq: 0,
            updatedAt: Date.now(),
          },
        }));
      }

      const { message, error } = await sendDirectImageMessage({
        currentUserId: userId,
        recipientId,
        conversationId: currentConvId,
        file,
        caption,
      });

      setUploadingImage(false);

      const isStillOnSameTarget = currentConvId
        ? activeConversationIdRef.current === currentConvId
        : !activeConversationIdRef.current &&
          workspaceModeRef.current === 'chat' &&
          selectedUserRef.current?.id === recipientId;

      if (error || !message) {
        if (tempId && optimisticImgMsg && localPreviewUrl && currentConvId) {
          if (pendingAiRequestId) {
            setGroupAiStreamsByConv((prev) => {
              const current = prev[currentConvId];
              if (!current || current.requestId !== pendingAiRequestId) return prev;
              const next = { ...prev };
              delete next[currentConvId];
              return next;
            });
          }
          const failedImgMsg: ChatMessageItem = {
            ...optimisticImgMsg,
            status: 'failed',
          };
          failedImageFilesByIdRef.current.set(tempId, {
            file,
            previewUrl: localPreviewUrl,
          });
          if (targetKey) {
            const existingFailed =
              failedMessagesByTargetRef.current[targetKey] ?? [];
            failedMessagesByTargetRef.current[targetKey] = mergeAndSortMessages([
              ...existingFailed.filter((m) => m.id !== tempId),
              failedImgMsg,
            ]);
          }
          if (isStillOnSameTarget) {
            setActiveMessages((prev) =>
              mergeAndSortMessages([
                ...prev.filter((m) => m.id !== tempId),
                failedImgMsg,
              ])
            );
            setSendError(error || 'Görsel gönderilemedi.');
          }
        } else if (isStillOnSameTarget) {
          setSendError(error || 'Görsel gönderilemedi.');
        }
        if (
          error &&
          /ban|susturul|42501|row-level security|mesaj gönderilemez/i.test(
            error
          )
        ) {
          void refreshModerationStatus();
          void refreshConversations();
          void fetchDirectoryProfiles(userId).then((dirRes) => {
            if (currentUserIdRef.current === userId && !dirRes.error) {
              setDirectoryUsers(dirRes.users);
            }
          });
        }
        return false;
      }

      const rawPersisted = mapMessageRecordToItem(message, userId);
      const persistedItem: ChatMessageItem =
        localPreviewUrl && !rawPersisted.mediaUrl
          ? { ...rawPersisted, mediaUrl: localPreviewUrl }
          : rawPersisted;
      if (localPreviewUrl && rawPersisted.mediaUrl) {
        URL.revokeObjectURL(localPreviewUrl);
      }
      notifyMessageSentSound(message.id);

      if (
        isStillOnSameTarget &&
        activeConversationIdRef.current !== message.conversation_id
      ) {
        activeConversationIdRef.current = message.conversation_id;
        setActiveConversationId(message.conversation_id);
        saveActiveChatSession(userId, message.conversation_id, recipientId);
        void loadConversationParticipants(message.conversation_id);
      }

      if (
        isStillOnSameTarget ||
        activeConversationIdRef.current === message.conversation_id
      ) {
        setActiveMessages((prev) =>
          mergeAndSortMessages([
            ...(tempId ? prev.filter((m) => m.id !== tempId) : prev),
            persistedItem,
          ])
        );
      }

      const imagePreview = persistedItem.body?.trim()
        ? `📷 ${persistedItem.body.trim()}`
        : '📷 Fotoğraf';

      setConversations((prev) =>
        sortChatsByLatest(
          prev.map((c) =>
            c.id === message.conversation_id
              ? {
                  ...c,
                  lastMessagePreview: imagePreview,
                  lastMessageAt: formatChatListTime(message.created_at),
                  lastMessageAtIso: message.created_at,
                  unreadCount: 0,
                }
              : c
          )
        )
      );

      void refreshConversations();

      const imageConvIsGroup =
        conversations.find((c) => c.id === message.conversation_id)?.isGroup ??
        workspaceModeRef.current === 'group';
      if (imageConvIsGroup && hasTalkoAiMention(message.body)) {
        void invokeGroupTalkoAi({
          conversationId: message.conversation_id,
          triggerMessageId: message.id,
        }).then((aiRes) => {
          if (!aiRes.ok && aiRes.error) {
            setGroupAiStreamsByConv((prev) => ({
              ...prev,
              [message.conversation_id]: {
                conversationId: message.conversation_id,
                requestId: `err-${message.id}`,
                phase: 'error',
                text: '',
                lastSeq: 0,
                error: aiRes.error || 'Talko Spark çağrısı başlatılamadı.',
                updatedAt: Date.now(),
              },
            }));
          }
        });
      }

      return true;
    },
    [
      conversations,
      effectiveIsOfficial,
      loadConversationParticipants,
      moderationStatus.activeBan,
      moderationStatus.activeMute,
      refreshConversations,
      refreshModerationStatus,
      session?.user?.id,
    ]
  );

  const handleRetryFailedMessage = useCallback(
    async (msg: ChatMessageItem): Promise<boolean> => {
      const savedImg = failedImageFilesByIdRef.current.get(msg.id);
      if (msg.messageType === 'image' && savedImg) {
        const fileToRetry = savedImg.file;
        handleDismissFailedMessage(msg.id);
        return handleSendImage(fileToRetry, msg.body || '');
      }
      if (!msg.body?.trim()) return false;
      handleDismissFailedMessage(msg.id);
      return handleSendMessage(msg.body);
    },
    [handleDismissFailedMessage, handleSendImage, handleSendMessage]
  );

  const handleSendVoice = useCallback(
    async (
      clip: VoiceDraftClip
    ): Promise<{ ok: boolean; error: string | null }> => {
      const userId = session?.user?.id;
      const recipientId = selectedUserRef.current?.id ?? null;
      const currentConvId = activeConversationIdRef.current;

      if (moderationStatus.activeBan) {
        const msg = 'Hesabınız banlı olduğu için sesli mesaj gönderemezsiniz.';
        setSendError(msg);
        return { ok: false, error: msg };
      }

      if (moderationStatus.activeMute) {
        const msg =
          'Hesabınız geçici olarak susturuldu. Sesli mesaj gönderemezsiniz.';
        setSendError(msg);
        return { ok: false, error: msg };
      }

      const currentChat = currentConvId
        ? conversations.find((c) => c.id === currentConvId) ?? null
        : null;
      if (
        (currentChat && !currentChat.isGroup && currentChat.otherIsBanned) ||
        selectedUserRef.current?.isBanned
      ) {
        const msg = 'Bu hesap banlandığı için mesaj gönderemezsiniz.';
        setSendError(msg);
        return { ok: false, error: msg };
      }
      if (selectedUserRef.current?.isDeleted) {
        const msg =
          'Bu kullanıcı hesabı silinmiş veya artık kullanılamıyor. Mesaj gönderemezsiniz.';
        setSendError(msg);
        return { ok: false, error: msg };
      }

      const targetIsOfficialRecipient = Boolean(
        selectedUserRef.current?.isOfficial ||
          (currentChat && !currentChat.isGroup && currentChat.otherIsOfficial)
      );
      if (targetIsOfficialRecipient && !effectiveIsOfficial) {
        const msg = 'Bu hesaba mesaj gönderilemez.';
        setSendError(msg);
        return { ok: false, error: msg };
      }

      if (!userId || (!currentConvId && !recipientId)) {
        const msg = 'Sesli mesaj göndermek için geçerli bir alıcı seçilmelidir.';
        setSendError(msg);
        return { ok: false, error: msg };
      }

      setSendError(null);

      const { message, error } = await sendVoiceMessage({
        currentUserId: userId,
        recipientId,
        conversationId: currentConvId,
        blob: clip.blob,
        durationMs: clip.durationMs,
        mimeType: clip.mimeType,
      });

      const isStillOnSameTarget = currentConvId
        ? activeConversationIdRef.current === currentConvId
        : !activeConversationIdRef.current &&
          workspaceModeRef.current === 'chat' &&
          selectedUserRef.current?.id === recipientId;

      if (error || !message) {
        const errText = error || 'Sesli mesaj gönderilemedi.';
        if (isStillOnSameTarget) {
          setSendError(errText);
        }
        if (
          error &&
          /ban|susturul|42501|row-level security|mesaj gönderilemez/i.test(
            error
          )
        ) {
          void refreshModerationStatus();
          void refreshConversations();
          void fetchDirectoryProfiles(userId).then((dirRes) => {
            if (currentUserIdRef.current === userId && !dirRes.error) {
              setDirectoryUsers(dirRes.users);
            }
          });
        }
        return { ok: false, error: errText };
      }

      const persistedItem = mapMessageRecordToItem(message, userId);
      notifyMessageSentSound(message.id);

      if (
        isStillOnSameTarget &&
        activeConversationIdRef.current !== message.conversation_id
      ) {
        activeConversationIdRef.current = message.conversation_id;
        setActiveConversationId(message.conversation_id);
        saveActiveChatSession(userId, message.conversation_id, recipientId);
        void loadConversationParticipants(message.conversation_id);
      }

      if (
        isStillOnSameTarget ||
        activeConversationIdRef.current === message.conversation_id
      ) {
        setActiveMessages((prev) =>
          mergeAndSortMessages([...prev, persistedItem])
        );
      }

      const voicePreview = formatVoiceConversationPreview(
        message.media_duration_ms ?? clip.durationMs
      );

      setConversations((prev) =>
        sortChatsByLatest(
          prev.map((c) =>
            c.id === message.conversation_id
              ? {
                  ...c,
                  lastMessagePreview: voicePreview,
                  lastMessageAt: formatChatListTime(message.created_at),
                  lastMessageAtIso: message.created_at,
                  unreadCount: 0,
                }
              : c
          )
        )
      );

      void refreshConversations();
      return { ok: true, error: null };
    },
    [
      conversations,
      effectiveIsOfficial,
      loadConversationParticipants,
      moderationStatus.activeBan,
      moderationStatus.activeMute,
      refreshConversations,
      refreshModerationStatus,
      session?.user?.id,
    ]
  );

  const handleEditMessage = useCallback(
    async (
      messageId: string,
      newBody: string
    ): Promise<{ ok: boolean; error: string | null }> => {
      const userId = session?.user?.id;
      if (!userId) {
        return { ok: false, error: 'Oturum doğrulanamadı.' };
      }
      if (moderationStatus.activeBan) {
        return { ok: false, error: 'Hesabınız banlı olduğu için işlem yapamazsınız.' };
      }

      const { message, error } = await editMessage({
        messageId,
        body: newBody,
      });

      if (error || !message) {
        if (error && /ban|42501|row-level security/i.test(error)) {
          void refreshModerationStatus();
          void refreshConversations();
        }
        return {
          ok: false,
          error: error || 'Mesaj düzenlenemedi.',
        };
      }

      const mapped = mapMessageRecordToItem(message, userId);
      setActiveMessages((prev) =>
        prev.map((m) =>
          m.id === mapped.id
            ? {
                ...mapped,
                mediaUrl: mapped.deletedAt
                  ? null
                  : (mapped.mediaUrl || m.mediaUrl || null),
              }
            : m
        )
      );

      void refreshConversations();
      return { ok: true, error: null };
    },
    [
      moderationStatus.activeBan,
      refreshConversations,
      refreshModerationStatus,
      session?.user?.id,
    ]
  );

  const handleDeleteMessage = useCallback(
    async (
      msg: ChatMessageItem
    ): Promise<{ ok: boolean; error: string | null }> => {
      const userId = session?.user?.id;
      if (!userId) {
        return { ok: false, error: 'Oturum doğrulanamadı.' };
      }
      if (moderationStatus.activeBan) {
        return { ok: false, error: 'Hesabınız banlı olduğu için işlem yapamazsınız.' };
      }

      const { message, error } = await deleteMessageForEveryone({
        messageId: msg.id,
        mediaPath: msg.mediaPath,
        messageType: msg.messageType,
      });

      if (error || !message) {
        if (error && /ban|42501|row-level security/i.test(error)) {
          void refreshModerationStatus();
          void refreshConversations();
        }
        return {
          ok: false,
          error: error || 'Mesaj herkesten silinemedi.',
        };
      }

      const mapped = mapMessageRecordToItem(message, userId);
      setActiveMessages((prev) =>
        prev.map((m) => (m.id === mapped.id ? mapped : m))
      );

      void refreshConversations();
      return { ok: true, error: null };
    },
    [
      moderationStatus.activeBan,
      refreshConversations,
      refreshModerationStatus,
      session?.user?.id,
    ]
  );

  const handleCreateGroup = useCallback(
    async (params: {
      title: string;
      memberIds: string[];
    }): Promise<{ ok: boolean; error: string | null }> => {
      const userId = session?.user?.id;
      if (!userId) {
        return { ok: false, error: 'Oturum doğrulanamadı.' };
      }
      if (moderationStatus.activeBan) {
        return { ok: false, error: 'Hesabınız banlı olduğu için grup oluşturamazsınız.' };
      }

      if (
        !effectiveIsOfficial &&
        params.memberIds.some((id) =>
          directoryUsers.some((u) => u.id === id && u.isOfficial)
        )
      ) {
        return { ok: false, error: 'Resmî hesap gruplara eklenemez.' };
      }

      const res = await createGroupConversation(params);
      if (res.error || !res.conversationId) {
        if (res.error && /ban|42501|row-level security/i.test(res.error)) {
          void refreshModerationStatus();
        }
        return {
          ok: false,
          error: res.error || 'Grup oluşturulamadı.',
        };
      }

      userSelectedChatRef.current = true;
      setTalkoAiOpen(false);
      chatSelectionSeqRef.current += 1;
      historyLoadSeqRef.current += 1;
      olderLoadSeqRef.current += 1;

      selectedUserRef.current = null;
      setSelectedUser(null);
      workspaceModeRef.current = 'group';
      setWorkspaceMode('group');
      setGroupParticipants([]);
      setParticipantReceipts([]);
      setActiveGroupDetails({
        id: res.conversationId,
        title: res.title ?? params.title.trim(),
        avatarUrl: null,
        createdBy: userId,
      });
      setGroupInfoModalOpen(false);
      setSendError(null);
      setMessagesError(null);
      setMessagesLoading(false);
      setHasMoreMessages(false);
      setLoadingOlderMessages(false);
      setActiveMessages([]);
      activeConversationIdRef.current = res.conversationId;
      setActiveConversationId(res.conversationId);
      setActiveTab('chats');
      mobileRightOpenRef.current = true;
      setMobileRightOpen(true);

      saveActiveChatSession(userId, res.conversationId, null);
      await Promise.all([
        refreshConversations(),
        loadConversationParticipants(res.conversationId),
        loadGroupDetails(res.conversationId),
      ]);

      return { ok: true, error: null };
    },
    [
      directoryUsers,
      effectiveIsOfficial,
      loadConversationParticipants,
      loadGroupDetails,
      moderationStatus.activeBan,
      refreshConversations,
      refreshModerationStatus,
      session?.user?.id,
    ]
  );

  const handleReportMessage = useCallback(
    async (
      msg: ChatMessageItem,
      reason: string
    ): Promise<{ ok: boolean; error: string | null }> => {
      if (moderationStatus.activeBan) {
        return { ok: false, error: 'Hesabınız banlı olduğu için işlem yapamazsınız.' };
      }
      return submitMessageReport({
        messageId: msg.id,
        reason,
      });
    },
    [moderationStatus.activeBan]
  );

  const handleOpenOfficialGift = useCallback(
    async (
      giftDeliveryId: string
    ): Promise<{ ok: boolean; error: string | null }> => {
      const userId = currentUserIdRef.current;
      if (!userId) {
        return { ok: false, error: 'Oturum doğrulanamadı.' };
      }
      if (moderationStatus.activeBan) {
        return {
          ok: false,
          error: 'Hesabınız banlı olduğu için hediye açılamaz.',
        };
      }

      const { result, error } = await openOfficialGift(giftDeliveryId);
      if (error || !result) {
        return {
          ok: false,
          error: error || 'Hediye açılamadı.',
        };
      }

      setActiveMessages((prev) =>
        prev.map((m) => {
          if (m.giftDeliveryId !== result.giftDeliveryId || !m.giftDelivery) {
            return m;
          }
          return {
            ...m,
            giftDelivery: {
              ...m.giftDelivery,
              isOpened: true,
              openedAt: result.openedAt,
              rewardCode: result.rewardCode,
              rewardName: result.rewardName,
              rewardRarity: result.rewardRarity,
            },
          };
        })
      );

      void refreshConversations();
      return { ok: true, error: null };
    },
    [moderationStatus.activeBan, refreshConversations]
  );

  const handleRewardSentToFriend = useCallback(
    async (
      result: SendRewardToFriendResult,
      recipient: UserDirectoryItem
    ) => {
      const userId = currentUserIdRef.current;
      if (userId) {
        notifyMessageSentSound(result.message?.id);
        const hydratedRecords = await hydrateGiftAndRewardRecords([
          result.message,
        ]);
        const hydratedMsg = mapMessageRecordToItem(
          hydratedRecords[0] ?? result.message,
          userId
        );
        const isViewingTargetChat =
          workspaceModeRef.current === 'chat' &&
          (activeConversationIdRef.current === result.conversationId ||
            (!activeConversationIdRef.current &&
              selectedUserRef.current?.id === recipient.id));

        if (isViewingTargetChat) {
          if (activeConversationIdRef.current !== result.conversationId) {
            activeConversationIdRef.current = result.conversationId;
            setActiveConversationId(result.conversationId);
            saveActiveChatSession(userId, result.conversationId, recipient.id);
            void loadConversationParticipants(result.conversationId);
          }
          setActiveMessages((prev) =>
            mergeAndSortMessages([...prev, hydratedMsg])
          );
        }
      }
      await refreshConversations();
    },
    [loadConversationParticipants, refreshConversations]
  );

  const handleModerationMutated = useCallback(async () => {
    const uid = currentUserIdRef.current;
    await refreshModerationStatus();
    if (uid) {
      const [dirRes] = await Promise.all([
        fetchDirectoryProfiles(uid),
        refreshConversations(),
      ]);
      if (currentUserIdRef.current === uid && !dirRes.error) {
        setDirectoryUsers(dirRes.users);
      }
      if (activeConversationIdRef.current) {
        void loadConversationParticipants(activeConversationIdRef.current);
      }
    }
  }, [
    loadConversationParticipants,
    refreshConversations,
    refreshModerationStatus,
  ]);

  const participantsById = useMemo(() => {
    const map: Record<string, UserDirectoryItem> = {};
    for (const u of directoryUsers) {
      map[u.id] = u;
    }
    for (const member of groupParticipants) {
      map[member.id] = member;
    }
    if (ownProfile) {
      map[ownProfile.id] = mapProfileToDirectoryItem(ownProfile);
    }
    return map;
  }, [directoryUsers, groupParticipants, ownProfile]);

  const handleOpenWinterFestival = useCallback(
    (eventId?: string | null) => {
      setWinterFestivalTargetEventId(eventId ?? null);
      setWinterFestivalOpen(true);
    },
    []
  );

  const handleChangeChatTheme = useCallback(
    async (nextTheme: ChatThemeKey) => {
      const convId = activeConversationIdRef.current;
      const userId = currentUserIdRef.current;
      if (!convId || !userId) return;

      const res = await setConversationChatTheme({
        conversationId: convId,
        chatTheme: nextTheme,
      });
      if (res.error || !res.chatTheme) {
        setSendError(res.error || 'Sohbet teması değiştirilemedi.');
        return;
      }

      setConversationThemes((prev) => ({
        ...prev,
        [convId]: res.chatTheme!,
      }));

      const festRes = await fetchMyWinterFestivalState();
      if (currentUserIdRef.current === userId && !festRes.error) {
        setWinterFestivalState(festRes.state);
      }
    },
    []
  );

  const activeChatWallpaper: ConversationWallpaper | null = activeConversationId
    ? (conversationWallpapers[activeConversationId] ?? null)
    : null;
  const activeWallpaperPath = activeChatWallpaper?.path ?? null;
  const activeChatWallpaperUrl = activeWallpaperPath
    ? (wallpaperSignedUrls[activeWallpaperPath] ?? null)
    : null;

  useEffect(() => {
    if (!activeWallpaperPath || wallpaperSignedUrls[activeWallpaperPath]) return;
    let active = true;
    void resolveChatWallpaperSignedUrl(activeWallpaperPath).then((url) => {
      if (!active || !url) return;
      wallpaperRetryRef.current.delete(activeWallpaperPath);
      setWallpaperSignedUrls((prev) =>
        prev[activeWallpaperPath] === url
          ? prev
          : { ...prev, [activeWallpaperPath]: url }
      );
    });
    return () => {
      active = false;
    };
  }, [activeWallpaperPath, wallpaperSignedUrls]);

  const handleSaveChatWallpaper = useCallback(
    async (params: {
      file: File;
      settings: ChatWallpaperSettings;
      cropAspect: number;
    }): Promise<string | null> => {
      const convId = activeConversationIdRef.current;
      const userId = currentUserIdRef.current;
      if (!convId || !userId) return 'Aktif sohbet bulunamadı.';

      const res = await uploadAndSaveChatWallpaper({
        userId,
        conversationId: convId,
        file: params.file,
        settings: params.settings,
        cropAspect: params.cropAspect,
      });
      if (res.error || !res.wallpaper) {
        return res.error || 'Arka plan fotoğrafı kaydedilemedi.';
      }

      if (currentUserIdRef.current !== userId) return null;

      setConversationWallpapers((prev) => ({
        ...prev,
        [convId]: res.wallpaper!,
      }));
      if (res.signedUrl) {
        const savedPath = res.wallpaper.path;
        wallpaperRetryRef.current.delete(savedPath);
        setWallpaperSignedUrls((prev) => ({
          ...prev,
          [savedPath]: res.signedUrl!,
        }));
      }

      const festRes = await fetchMyWinterFestivalState();
      if (currentUserIdRef.current === userId && !festRes.error) {
        setWinterFestivalState(festRes.state);
      }
      return null;
    },
    []
  );

  const handleUpdateWallpaperSettings = useCallback(
    async (settings: ChatWallpaperSettings): Promise<string | null> => {
      const convId = activeConversationIdRef.current;
      const userId = currentUserIdRef.current;
      const currentWp = convId ? conversationWallpapers[convId] : null;
      if (!convId || !userId || !currentWp) return 'Güncellenecek arka plan bulunamadı.';

      const res = await updateConversationWallpaperSettings({
        conversationId: convId,
        wallpaperPath: currentWp.path,
        settings,
      });
      if (res.error || !res.wallpaper) {
        return res.error || 'Arka plan ayarları kaydedilemedi.';
      }

      setConversationWallpapers((prev) => ({
        ...prev,
        [convId]: res.wallpaper!,
      }));
      return null;
    },
    [conversationWallpapers]
  );

  const handleRemoveChatWallpaper = useCallback(async (): Promise<string | null> => {
    const convId = activeConversationIdRef.current;
    const userId = currentUserIdRef.current;
    if (!convId || !userId) return 'Aktif sohbet bulunamadı.';

    const currentPath = conversationWallpapers[convId]?.path ?? null;
    const res = await removeConversationChatWallpaper({
      conversationId: convId,
      currentPath,
    });
    if (res.error) return res.error;

    setConversationWallpapers((prev) => {
      if (!(convId in prev)) return prev;
      const next = { ...prev };
      delete next[convId];
      return next;
    });
    if (currentPath) {
      wallpaperRetryRef.current.delete(currentPath);
      setWallpaperSignedUrls((prev) => {
        if (!(currentPath in prev)) return prev;
        const next = { ...prev };
        delete next[currentPath];
        return next;
      });
    }
    return null;
  }, [conversationWallpapers]);

  const handleWallpaperLoadError = useCallback(() => {
    if (!activeWallpaperPath) return;
    if (wallpaperRetryRef.current.has(activeWallpaperPath)) return;
    wallpaperRetryRef.current.add(activeWallpaperPath);
    void resolveChatWallpaperSignedUrl(activeWallpaperPath, {
      forceRefresh: true,
    }).then((url) => {
      if (!url) return;
      setWallpaperSignedUrls((prev) => ({ ...prev, [activeWallpaperPath]: url }));
    });
  }, [activeWallpaperPath]);

  const handleCosmeticsChanged = useCallback(
    (equipped: EquippedWinterCosmetics) => {
      setOwnProfile((prev) =>
        prev
          ? {
              ...prev,
              equipped_avatar_frame: equipped.avatarFrame,
              equipped_profile_badge: equipped.profileBadge,
              equipped_avatar_effect: equipped.avatarEffect,
              equipped_profile_theme: equipped.profileTheme,
            }
          : prev
      );
    },
    []
  );

  const activeTypingUsers = useMemo<TypingUserInfo[]>(() => {
    if (targetIsBanned || (targetIsOfficial && !effectiveIsOfficial)) return [];
    return Object.entries(typingUsersById).map(([id, info]) => ({
      id,
      displayName: info.displayName,
    }));
  }, [effectiveIsOfficial, targetIsBanned, targetIsOfficial, typingUsersById]);

  const typingText = formatTypingIndicator({
    mode: workspaceMode,
    typingUsers: activeTypingUsers,
  });

  if (authLoading) {
    return (
      <div className="h-dvh w-full flex flex-col items-center justify-center gap-3 bg-slate-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100">
        <TalkoLogo size={44} showWordmark={false} />
        <Loader2 className="w-5 h-5 animate-spin text-[#0066FF] dark:text-blue-400" />
      </div>
    );
  }

  if (!session) {
    return <AuthScreen theme={theme} onThemeChange={setTheme} />;
  }

  if (
    !moderationStatus.activeBan &&
    (moderationLoading || moderationResolvedUserId !== session.user.id)
  ) {
    return (
      <div className="h-dvh w-full flex flex-col items-center justify-center gap-3 bg-slate-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100">
        <TalkoLogo size={44} showWordmark={false} />
        <Loader2 className="w-5 h-5 animate-spin text-[#0066FF] dark:text-blue-400" />
      </div>
    );
  }

  if (moderationStatus.activeBan) {
    return (
      <BannedScreen
        ban={moderationStatus.activeBan}
        userEmail={session.user.email ?? null}
        onRefreshStatus={refreshModerationStatus}
        onSignOut={handleSignOut}
      />
    );
  }

  const effectiveUserRole: UserRole = moderationSchemaReady
    ? moderationStatus.role
    : (ownProfile?.role ?? moderationStatus.role);
  const effectiveIsVerified = moderationSchemaReady
    ? moderationStatus.isVerified
    : Boolean(ownProfile?.is_verified);
  const verifiedBadgeUrl = moderationStatus.verifiedBadgeUrl;

  const canAccessAnnouncementPanel = isVerifiedOfficialSession({
    email: session.user.email ?? null,
    isOfficial: effectiveIsOfficial,
  });

  if (announcementPanelOpen && canAccessAnnouncementPanel) {
    return (
      <OfficialAnnouncementPanel
        currentUserId={session.user.id}
        currentUserEmail={session.user.email ?? null}
        isOfficial={effectiveIsOfficial}
        ownProfile={ownProfile}
        verifiedBadgeUrl={verifiedBadgeUrl}
        onClose={() => setAnnouncementPanelOpen(false)}
        onAnnouncementSent={async () => {
          const [, festRes] = await Promise.all([
            refreshConversations(),
            fetchMyWinterFestivalState(),
          ]);
          if (!festRes.error) {
            setWinterFestivalState(festRes.state);
          }
        }}
      />
    );
  }

  if (staffPanelOpen && (effectiveUserRole === 'admin' || isTalkoAiFounder)) {
    return (
      <TalkoAiProvider userId={session.user.id}>
        <AdminPanel
          currentUserId={session.user.id}
          currentRole={effectiveUserRole}
          verifiedBadgeUrl={verifiedBadgeUrl}
          isTalkoAiFounder={isTalkoAiFounder}
          initialTab={effectiveUserRole === 'admin' ? 'users' : 'talko-ai'}
          onClose={() => setStaffPanelOpen(false)}
          onModerationMutated={handleModerationMutated}
        />
      </TalkoAiProvider>
    );
  }

  if (staffPanelOpen && effectiveUserRole === 'moderator') {
    return (
      <ModeratorPanel
        currentUserId={session.user.id}
        currentRole={effectiveUserRole}
        verifiedBadgeUrl={verifiedBadgeUrl}
        onClose={() => setStaffPanelOpen(false)}
        onModerationMutated={handleModerationMutated}
      />
    );
  }

  const hasActiveTarget = Boolean(activeConversationId || selectedUser);
  const activeTargetUserId =
    workspaceMode === 'chat' && !targetIsBanned
      ? (selectedUser?.id ?? activeChat?.otherUserId ?? null)
      : null;
  const targetIsOnline = Boolean(
    !targetIsBanned &&
      !targetIsOfficial &&
      activeTargetUserId &&
      onlineUserIds.has(activeTargetUserId)
  );
  const targetIsVerified =
    workspaceMode === 'chat' && !targetIsBanned
      ? Boolean(selectedUser?.isVerified ?? activeChat?.otherIsVerified)
      : false;
  const targetLastSeenAt =
    workspaceMode === 'chat' && !targetIsBanned && !targetIsOfficial
      ? (selectedUser?.lastSeenAt ?? activeChat?.otherLastSeenAt ?? null)
      : null;
  const dmStatusInfo =
    workspaceMode === 'chat' && !targetIsBanned && !targetIsOfficial
      ? formatLastSeenStatus({
          isOnline: targetIsOnline,
          lastSeenAt: targetLastSeenAt,
          now: nowTick,
        })
      : null;
  const resolvedTargetTitle =
    workspaceMode === 'group'
      ? (activeGroupDetails && activeGroupDetails.id === activeConversationId
          ? activeGroupDetails.title
          : activeChat?.displayName) || 'Grup Sohbeti'
      : selectedUser?.displayName ?? activeChat?.displayName;
  const resolvedTargetSubtitle =
    workspaceMode === 'group'
      ? groupParticipants.length > 0
        ? `${groupParticipants.length} üye`
        : 'Grup sohbeti'
      : targetIsBanned
        ? 'Bu hesap banlandı'
        : targetIsOfficial
          ? 'Resmî Hesap'
          : dmStatusInfo?.label;
  const resolvedTargetAvatarUrl =
    workspaceMode === 'chat'
      ? (selectedUser?.avatarUrl ?? activeChat?.avatarUrl ?? null)
      : activeGroupDetails && activeGroupDetails.id === activeConversationId
        ? activeGroupDetails.avatarUrl
        : (activeChat?.avatarUrl ?? null);
  const resolvedTargetKey =
    workspaceMode === 'group'
      ? activeConversationId
      : (selectedUser?.id ?? activeConversationId ?? null);
  const activeTargetCosmetics: EquippedWinterCosmetics | null =
    workspaceMode === 'chat' && !targetIsBanned && activeTargetUserId
      ? {
          avatarFrame:
            participantsById[activeTargetUserId]?.equippedAvatarFrame ?? null,
          profileBadge:
            participantsById[activeTargetUserId]?.equippedProfileBadge ?? null,
          avatarEffect:
            participantsById[activeTargetUserId]?.equippedAvatarEffect ?? null,
          profileTheme:
            participantsById[activeTargetUserId]?.equippedProfileTheme ?? null,
        }
      : null;
  const activeChatTheme: ChatThemeKey = activeConversationId
    ? (conversationThemes[activeConversationId] ?? 'default')
    : 'default';
  const hasPublicWinterFestival = Boolean(winterFestivalState?.event);
  const winterFestivalIsActive =
    winterFestivalState?.event?.status === 'active';

  return (
    <TalkoAiProvider userId={session.user.id}>
    <MuseIdentityContext.Provider value={museUserId}>
    <div className="h-dvh w-full flex overflow-hidden bg-slate-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100 transition-colors">
      {/* Left Sidebar: 2-Tab Navigation (Sohbetler & Kullanıcılar) */}
      <aside
        aria-label={activeTab === 'chats' ? 'Sohbetler' : 'Kullanıcılar'}
        className={`w-full md:w-80 lg:w-96 md:shrink-0 h-full min-h-0 md:border-r md:border-gray-200 dark:md:border-gray-800 bg-white dark:bg-gray-900 flex flex-col ${
          mobileRightOpen ? 'hidden md:flex' : 'flex pb-14 md:pb-0'
        }`}
      >
        <div className="flex-1 min-h-0 flex flex-col">
          {activeTab === 'chats' ? (
            <ChatsPanel
              chats={chatsWithTalkoSpark}
              selectedChatId={activeConversationId}
              museTypingChatId={museTypingChatId}
              onlineUserIds={onlineUserIds}
              loading={conversationsLoading}
              error={conversationsError}
              ownProfile={ownProfile}
              userRole={effectiveUserRole}
              canSendAnnouncements={canAccessAnnouncementPanel}
              verifiedBadgeUrl={verifiedBadgeUrl}
              usersById={participantsById}
              hasPublicWinterFestival={hasPublicWinterFestival}
              onOpenWinterFestival={() => handleOpenWinterFestival()}
              searchQuery={chatSearch}
              onSearchChange={setChatSearch}
              onOpenUsers={() => handleTabChange('users')}
              onOpenNewGroup={() => setActiveModal('new-group')}
              onOpenOwnProfile={() => setOwnProfileOpen(true)}
              onOpenStaffPanel={
                effectiveUserRole === 'admin' ||
                effectiveUserRole === 'moderator'
                  ? () => setStaffPanelOpen(true)
                  : undefined
              }
              onOpenAnnouncementPanel={
                canAccessAnnouncementPanel
                  ? () => setAnnouncementPanelOpen(true)
                  : undefined
              }
              onSelectChat={(chat) => void handleSelectChat(chat)}
              isTalkoAiSelected={talkoAiOpen}
              onSelectTalkoAi={() => {
                setTalkoAiOpen(true);
                setSendError(null);
                mobileRightOpenRef.current = true;
                setMobileRightOpen(true);
              }}
              isTalkoAiFounder={isTalkoAiFounder}
              onOpenFounderAiPanel={
                isTalkoAiFounder ? () => setStaffPanelOpen(true) : undefined
              }
            />
          ) : (
            <UsersPanel
              users={directoryUsers}
              ownProfile={ownProfile}
              userRole={effectiveUserRole}
              canSendAnnouncements={canAccessAnnouncementPanel}
              verifiedBadgeUrl={verifiedBadgeUrl}
              onlineUserIds={onlineUserIds}
              loading={directoryLoading}
              error={directoryError}
              hasPublicWinterFestival={hasPublicWinterFestival}
              onOpenWinterFestival={() => handleOpenWinterFestival()}
              onOpenOwnProfile={() => setOwnProfileOpen(true)}
              onOpenStaffPanel={
                effectiveUserRole === 'admin' ||
                effectiveUserRole === 'moderator'
                  ? () => setStaffPanelOpen(true)
                  : undefined
              }
              onOpenAnnouncementPanel={
                canAccessAnnouncementPanel
                  ? () => setAnnouncementPanelOpen(true)
                  : undefined
              }
              onSelectUserProfile={handleOpenUserProfile}
            />
          )}
        </div>

        <div className="hidden md:block pb-3 border-t border-gray-100 dark:border-gray-800 bg-white dark:bg-gray-900">
          <SidebarTabSwitcher
            activeTab={activeTab}
            onTabChange={handleTabChange}
          />
        </div>
      </aside>

      {/* Right Main Area */}
      <main
        className={`flex-1 min-w-0 h-full min-h-0 flex-col ${
          mobileRightOpen ? 'flex' : 'hidden md:flex'
        }`}
      >
        {talkoAiOpen ? (
          <TalkoAiWorkspace
            userId={session.user.id}
            availableGroups={conversations.filter((c) => c.isGroup)}
            onBackMobile={() => setMobileRightOpen(false)}
            onLatestMessageChange={setTalkoAiLatest}
            onProfileBioApplied={(newBio) => {
              setOwnProfile((prev) =>
                prev ? { ...prev, about: newBio } : prev
              );
            }}
          />
        ) : (
        <ChatWorkspace
          mode={workspaceMode}
          hasTarget={hasActiveTarget}
          currentUserId={session.user.id}
          groupAiStream={
            workspaceMode === 'group' && activeConversationId
              ? (groupAiStreamsByConv[activeConversationId] ?? null)
              : null
          }
          availableGroups={conversations.filter((c) => c.isGroup)}
          onProfileBioApplied={(newBio) => {
            setOwnProfile((prev) =>
              prev ? { ...prev, about: newBio } : prev
            );
          }}
          targetKey={resolvedTargetKey}
          targetUserId={activeTargetUserId}
          targetTitle={resolvedTargetTitle}
          targetSubtitle={resolvedTargetSubtitle}
          targetAvatarUrl={resolvedTargetAvatarUrl}
          targetIsOnline={targetIsOnline}
          targetIsVerified={targetIsVerified}
          targetIsBanned={targetIsBanned}
          targetIsOfficial={targetIsOfficial}
          targetCosmetics={activeTargetCosmetics}
          activeChatTheme={activeChatTheme}
          activeChatWallpaper={activeChatWallpaper}
          activeChatWallpaperUrl={activeChatWallpaperUrl}
          viewerIsOfficial={effectiveIsOfficial}
          verifiedBadgeUrl={verifiedBadgeUrl}
          activeMute={moderationStatus.activeMute}
          typingText={typingText}
          typingUsers={activeTypingUsers}
          messages={activeMessages}
          hasMoreMessages={hasMoreMessages}
          loadingOlderMessages={loadingOlderMessages}
          messagesLoading={messagesLoading}
          messagesError={messagesError}
          sendError={sendError}
          sending={sendingMessage}
          uploadingImage={uploadingImage}
          participantsById={participantsById}
          participantReceipts={participantReceipts}
          onlineUserIds={onlineUserIds}
          onSendMessage={handleSendMessage}
          onSendImage={handleSendImage}
          onSendVoice={handleSendVoice}
          onLoadOlderMessages={handleLoadOlderMessages}
          onRetryFailedMessage={handleRetryFailedMessage}
          onDismissFailedMessage={handleDismissFailedMessage}
          onEditMessage={handleEditMessage}
          onDeleteMessage={handleDeleteMessage}
          onReportMessage={
            moderationSchemaReady ? handleReportMessage : undefined
          }
          onOpenOfficialGift={handleOpenOfficialGift}
          onChangeChatTheme={
            activeConversationId ? handleChangeChatTheme : undefined
          }
          onSaveChatWallpaper={
            activeConversationId ? handleSaveChatWallpaper : undefined
          }
          onUpdateWallpaperSettings={
            activeConversationId ? handleUpdateWallpaperSettings : undefined
          }
          onRemoveChatWallpaper={
            activeConversationId ? handleRemoveChatWallpaper : undefined
          }
          onWallpaperLoadError={handleWallpaperLoadError}
          onOpenWinterFestival={handleOpenWinterFestival}
          onTypingChange={handleTypingChange}
          onOpenTargetProfile={
            workspaceMode === 'group' && activeConversationId
              ? () => {
                  setGroupInfoModalOpen(true);
                  void loadGroupDetails(activeConversationId);
                  void loadConversationParticipants(activeConversationId);
                }
              : workspaceMode === 'chat' && selectedUser && !targetIsBanned
                ? () => setProfileCardUser(selectedUser)
                : undefined
          }
          onOpenMemberProfile={(member) => setProfileCardUser(member)}
          onBackMobile={() => setMobileRightOpen(false)}
          onOpenUsers={() => handleTabChange('users')}
        />
        )}
      </main>

      <MobileBottomNav
        activeTab={activeTab}
        onTabChange={handleTabChange}
        hideMobileBar={mobileRightOpen}
      />

      <GroupInfoModal
        open={groupInfoModalOpen && workspaceMode === 'group'}
        conversationId={activeConversationId}
        groupTitle={resolvedTargetTitle || 'Grup Sohbeti'}
        groupAvatarUrl={resolvedTargetAvatarUrl ?? null}
        createdBy={
          activeGroupDetails && activeGroupDetails.id === activeConversationId
            ? activeGroupDetails.createdBy
            : null
        }
        members={groupParticipants}
        participantReceipts={participantReceipts}
        directoryUsers={directoryUsers}
        onlineUserIds={onlineUserIds}
        viewerIsOfficial={effectiveIsOfficial}
        verifiedBadgeUrl={verifiedBadgeUrl}
        currentUserId={session.user.id}
        onClose={() => setGroupInfoModalOpen(false)}
        onSelectMember={(member) => {
          setGroupInfoModalOpen(false);
          setProfileCardUser(member);
        }}
        onGroupUpdated={async (updated) => {
          setActiveGroupDetails(updated);
          setConversations((prev) =>
            prev.map((c) =>
              c.id === updated.id
                ? {
                    ...c,
                    displayName: updated.title,
                    avatarUrl: updated.avatarUrl,
                  }
                : c
            )
          );
          await refreshConversations();
        }}
        onMembersChanged={async () => {
          if (activeConversationId) {
            await Promise.all([
              loadConversationParticipants(activeConversationId),
              loadGroupDetails(activeConversationId),
            ]);
          }
          await refreshConversations();
        }}
        onLeftGroup={(leftConvId) => {
          exitRemovedOrLeftGroup(leftConvId);
          void refreshConversations();
        }}
      />

      <UserProfileCardModal
        open={Boolean(profileCardUser)}
        user={profileCardUser}
        isOnline={Boolean(
          profileCardUser && onlineUserIds.has(profileCardUser.id)
        )}
        verifiedBadgeUrl={verifiedBadgeUrl}
        onClose={() => setProfileCardUser(null)}
        onOpenDirectChat={handleOpenDirectChatFromCard}
        onProfileRefreshed={handleProfileCardRefreshed}
        onProfileUnavailable={(unavailableUserId) => {
          setDirectoryUsers((prev) =>
            prev.filter((u) => u.id !== unavailableUserId)
          );
          setSelectedUser((prev) =>
            prev && prev.id === unavailableUserId ? null : prev
          );
          const uid = currentUserIdRef.current;
          if (uid) {
            void fetchDirectoryProfiles(uid).then((dirRes) => {
              if (currentUserIdRef.current === uid && !dirRes.error) {
                setDirectoryUsers(dirRes.users);
              }
            });
          }
          void refreshConversations();
        }}
      />

      <OwnProfileModal
        open={ownProfileOpen}
        onClose={() => setOwnProfileOpen(false)}
        userId={session.user.id}
        userEmail={session.user.email ?? null}
        profile={ownProfile}
        profileError={ownProfileError}
        userRole={effectiveUserRole}
        isVerified={effectiveIsVerified}
        isOfficial={effectiveIsOfficial}
        canSendAnnouncements={canAccessAnnouncementPanel}
        verifiedBadgeUrl={verifiedBadgeUrl}
        onProfileUpdated={setOwnProfile}
        onOpenStaffPanel={
          effectiveUserRole === 'admin' || effectiveUserRole === 'moderator'
            ? () => setStaffPanelOpen(true)
            : undefined
        }
        onOpenAnnouncementPanel={
          canAccessAnnouncementPanel
            ? () => setAnnouncementPanelOpen(true)
            : undefined
        }
        directoryUsers={directoryUsers}
        onRewardSentToFriend={handleRewardSentToFriend}
        theme={theme}
        onThemeChange={handleThemeChange}
        sentSoundEnabled={soundPrefs.sentEnabled}
        receivedSoundEnabled={soundPrefs.receivedEnabled}
        onSentSoundChange={handleToggleSentSound}
        onReceivedSoundChange={handleToggleReceivedSound}
        hasPublicWinterFestival={hasPublicWinterFestival}
        winterFestivalActive={winterFestivalIsActive}
        onOpenWinterFestival={() => handleOpenWinterFestival()}
        onCosmeticsChanged={handleCosmeticsChanged}
        onSignOut={handleSignOut}
      />

      <WinterFestivalModal
        open={winterFestivalOpen}
        targetEventId={winterFestivalTargetEventId}
        initialState={winterFestivalState}
        ownProfile={ownProfile}
        userEmail={session.user.email ?? null}
        verifiedBadgeUrl={verifiedBadgeUrl}
        onClose={() => setWinterFestivalOpen(false)}
        onStateUpdated={(next) => setWinterFestivalState(next)}
        onOpenInventory={() => setOwnProfileOpen(true)}
        onCosmeticUnlocked={async () => {
          const uid = currentUserIdRef.current;
          if (uid) {
            const ownRes = await fetchOwnProfile(uid);
            if (currentUserIdRef.current === uid && ownRes.profile) {
              setOwnProfile(ownRes.profile);
            }
          }
        }}
      />

      <ActionSheetModal
        modal={activeModal}
        users={directoryUsers}
        viewerIsOfficial={effectiveIsOfficial}
        verifiedBadgeUrl={verifiedBadgeUrl}
        onClose={() => setActiveModal(null)}
        onCreateGroup={handleCreateGroup}
      />
    </div>
    </MuseIdentityContext.Provider>
    </TalkoAiProvider>
  );
}
