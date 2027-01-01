import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  Brain,
  Check,
  CheckCheck,
  Clock,
  Copy,
  Flag,
  ImageOff,
  ImagePlus,
  Loader2,
  Lock,
  LogOut,
  MessageSquarePlus,
  MoreVertical,
  Palette,
  Pencil,
  RefreshCw,
  RotateCcw,
  SendHorizontal,
  ShieldCheck,
  ShieldOff,
  Smile,
  Snowflake,
  Trash2,
  User,
  UserMinus,
  UserPlus,
  VolumeX,
  X,
} from 'lucide-react';
import {
  ALLOWED_IMAGE_ACCEPT,
  MAX_IMAGE_SIZE_LABEL,
  formatFileSize,
  validateImageFile,
} from '../lib/media';
import {
  formatMessageDateSeparator,
  getLocalDateKey,
  resolveChatMediaSignedUrl,
} from '../lib/messages';
import { formatModerationDateTime } from '../lib/moderation';
import {
  formatTypingBubbleLabel,
  type TypingUserInfo,
} from '../lib/presence';
import {
  extractActionFromMetadata,
  extractPollIdFromMetadata,
  hasTalkoAiMention,
} from '../lib/talkoAi';
import { getChatThemeOption } from '../lib/winterFestival';
import type {
  ActiveMuteInfo,
  ChatMessageItem,
  ChatSummary,
  ChatThemeKey,
  ChatWallpaperSettings,
  ConversationParticipantReceipt,
  ConversationWallpaper,
  EquippedWinterCosmetics,
  GroupAiStreamState,
  UserDirectoryItem,
} from '../types/talko';
import { ChatThemeModal } from './ChatThemeModal';
import { EmojiPicker } from './EmojiPicker';
import { GroupAiTypingBubble } from './GroupAiTypingBubble';
import {
  MessageReadersModal,
  type MessageReaderEntry,
} from './MessageReadersModal';
import { useMuseUserId } from '../contexts/MuseIdentityContext';
import { AvatarWithPresence } from './AvatarWithPresence';
import { FormattedAnnouncementText } from './FormattedAnnouncementText';
import { MentionAutocomplete } from './MentionAutocomplete';
import { MentionText } from './MentionText';
import { MuseAnimatedAvatar } from './MuseAnimatedAvatar';
import {
  TALKO_SPARK_MENTION_CANDIDATE,
  applyMentionSelection,
  detectActiveMention,
  filterMentionCandidates,
  type ActiveMentionMatch,
  type MentionCandidate,
} from '../lib/mentions';
import { OfficialBadge } from './OfficialBadge';
import { SnowSurpriseGiftCard } from './SnowSurpriseGiftCard';
import { TalkoAiActionCard } from './TalkoAiActionCard';
import { TalkoAiAvatar } from './TalkoAiAvatar';
import { TalkoAiMemoryModal } from './TalkoAiMemoryModal';
import { TalkoAiPollCard } from './TalkoAiPollCard';
import { TalkoLogo } from './TalkoLogo';
import { TalkoMarkdown } from './TalkoMarkdown';
import { UserAvatar } from './UserAvatar';
import { VerifiedBadge } from './VerifiedBadge';
import { VoiceMessageBubble } from './VoiceMessageBubble';
import {
  VoiceMicTriggerButton,
  VoiceRecorderBar,
  useVoiceRecorderController,
  type VoiceDraftClip,
} from './VoiceRecorderControl';
import {
  CosmeticAvatarFrame,
  CosmeticProfileBadge,
} from './WinterCosmeticDecor';

interface PendingImageState {
  file: File;
  previewUrl: string;
}

interface LightboxImageState {
  url: string;
  mediaPath?: string | null;
  caption?: string;
}

interface EditingMessageState {
  id: string;
  originalBody: string;
  isImage: boolean;
}

interface MessageMenuState {
  messageId: string;
  x: number;
  y: number;
  trigger: 'context' | 'longpress' | 'button';
  openedAt: number;
}

interface ChatWorkspaceProps {
  mode: 'chat' | 'group';
  hasTarget: boolean;
  currentUserId?: string;
  targetKey?: string | null;
  targetUserId?: string | null;
  targetTitle?: string;
  targetSubtitle?: string;
  targetAvatarUrl?: string | null;
  targetIsOnline?: boolean;
  targetIsVerified?: boolean;
  targetIsBanned?: boolean;
  targetIsOfficial?: boolean;
  targetCosmetics?: EquippedWinterCosmetics | null;
  activeChatTheme?: ChatThemeKey;
  activeChatWallpaper?: ConversationWallpaper | null;
  activeChatWallpaperUrl?: string | null;
  viewerIsOfficial?: boolean;
  verifiedBadgeUrl?: string | null;
  activeMute?: ActiveMuteInfo | null;
  typingText?: string | null;
  typingUsers?: TypingUserInfo[];
  messages: ChatMessageItem[];
  hasMoreMessages?: boolean;
  loadingOlderMessages?: boolean;
  messagesLoading?: boolean;
  messagesError?: string | null;
  sendError?: string | null;
  sending?: boolean;
  uploadingImage?: boolean;
  participantsById?: Record<string, UserDirectoryItem>;
  participantReceipts?: ConversationParticipantReceipt[];
  onlineUserIds?: Set<string>;
  onSendMessage: (text: string) => Promise<boolean>;
  onSendImage?: (file: File, caption: string) => Promise<boolean>;
  onSendVoice?: (
    clip: VoiceDraftClip
  ) => Promise<{ ok: boolean; error: string | null }>;
  onLoadOlderMessages?: () => Promise<void> | void;
  onRetryFailedMessage?: (msg: ChatMessageItem) => Promise<boolean> | void;
  onDismissFailedMessage?: (messageId: string) => void;
  onEditMessage?: (
    messageId: string,
    newBody: string
  ) => Promise<{ ok: boolean; error: string | null }>;
  onDeleteMessage?: (
    msg: ChatMessageItem
  ) => Promise<{ ok: boolean; error: string | null }>;
  onReportMessage?: (
    msg: ChatMessageItem,
    reason: string
  ) => Promise<{ ok: boolean; error: string | null }>;
  onOpenOfficialGift?: (
    giftDeliveryId: string
  ) => Promise<{ ok: boolean; error: string | null }>;
  onChangeChatTheme?: (theme: ChatThemeKey) => Promise<void> | void;
  onSaveChatWallpaper?: (params: {
    file: File;
    settings: ChatWallpaperSettings;
    cropAspect: number;
  }) => Promise<string | null>;
  onUpdateWallpaperSettings?: (
    settings: ChatWallpaperSettings
  ) => Promise<string | null>;
  onRemoveChatWallpaper?: () => Promise<string | null>;
  onWallpaperLoadError?: () => void;
  onOpenWinterFestival?: (eventId?: string | null) => void;
  onTypingChange?: (isTyping: boolean) => void;
  onOpenTargetProfile?: () => void;
  onOpenMemberProfile?: (member: UserDirectoryItem) => void;
  onBackMobile: () => void;
  onOpenUsers?: () => void;
  groupAiStream?: GroupAiStreamState | null;
  availableGroups?: ChatSummary[];
  onProfileBioApplied?: (newBio: string) => void;
}

const CLUSTER_MAX_GAP_MS = 3 * 60 * 1000;
const MAX_IMAGE_AUTO_RETRIES = 2;

function isClusterableBubble(msg: ChatMessageItem): boolean {
  return (
    msg.messageType !== 'system' &&
    !msg.deletedAt &&
    !msg.giftDeliveryId &&
    !msg.rewardShareId &&
    !msg.isAiMessage &&
    !extractPollIdFromMetadata(msg.aiMetadata)
  );
}

function getSystemPillAppearance(msg: ChatMessageItem): {
  pillClass: string;
  icon: 'removed' | 'promoted' | 'demoted' | 'joined' | 'left' | 'neutral';
} {
  const kind = msg.systemEvent?.kind;
  const lowerBody = (msg.body ?? '').toLocaleLowerCase('tr-TR');

  const resolvedKind =
    kind ??
    (lowerBody.includes('gruptan attı') || lowerBody.includes('gruptan çıkardı')
      ? 'member_removed'
      : lowerBody.includes('yardımcı yönetici yaptı') ||
          lowerBody.includes('artık grup yöneticisi')
        ? 'co_admin_promoted'
        : lowerBody.includes('yardımcı yöneticiliğini aldı')
          ? 'co_admin_demoted'
          : lowerBody.includes('gruba katıldı')
            ? 'member_joined'
            : lowerBody.includes('gruptan ayrıldı')
              ? 'member_left'
              : undefined);

  switch (resolvedKind) {
    case 'member_removed':
      return {
        pillClass:
          'bg-red-50/95 text-red-700 border-red-200/90 dark:bg-red-950/60 dark:text-red-300 dark:border-red-900/60',
        icon: 'removed',
      };
    case 'co_admin_promoted':
    case 'admin_transferred':
      return {
        pillClass:
          'bg-emerald-50/95 text-emerald-700 border-emerald-200/90 dark:bg-emerald-950/55 dark:text-emerald-300 dark:border-emerald-900/60',
        icon: 'promoted',
      };
    case 'co_admin_demoted':
      return {
        pillClass:
          'bg-amber-50/95 text-amber-800 border-amber-200/90 dark:bg-amber-950/55 dark:text-amber-300 dark:border-amber-900/60',
        icon: 'demoted',
      };
    case 'member_joined':
      return {
        pillClass:
          'bg-slate-100/95 text-slate-700 border-slate-200/90 dark:bg-slate-800/85 dark:text-slate-200 dark:border-slate-700/75',
        icon: 'joined',
      };
    case 'member_left':
      return {
        pillClass:
          'bg-slate-100/95 text-slate-700 border-slate-200/90 dark:bg-slate-800/85 dark:text-slate-200 dark:border-slate-700/75',
        icon: 'left',
      };
    default:
      return {
        pillClass:
          'bg-slate-100/95 text-slate-700 border-slate-200/90 dark:bg-slate-800/85 dark:text-slate-200 dark:border-slate-700/75',
        icon: 'neutral',
      };
  }
}

function isSameMessageCluster(
  a: ChatMessageItem | undefined,
  b: ChatMessageItem | undefined
): boolean {
  if (!a || !b) return false;
  if (!isClusterableBubble(a) || !isClusterableBubble(b)) return false;
  if (a.direction !== b.direction) return false;
  if (a.senderId !== b.senderId) return false;
  if (!a.createdAt || !b.createdAt) return false;
  const dateKeyA = getLocalDateKey(a.createdAt);
  const dateKeyB = getLocalDateKey(b.createdAt);
  if (!dateKeyA || !dateKeyB || dateKeyA !== dateKeyB) return false;
  const msA = Date.parse(a.createdAt);
  const msB = Date.parse(b.createdAt);
  if (!Number.isFinite(msA) || !Number.isFinite(msB)) return false;
  return Math.abs(msB - msA) <= CLUSTER_MAX_GAP_MS;
}

function getClusterCornerClasses(
  isOutgoing: boolean,
  isFirstInCluster: boolean,
  isLastInCluster: boolean
): string {
  if (isFirstInCluster && isLastInCluster) {
    return isOutgoing
      ? 'rounded-[22px] rounded-br-[6px]'
      : 'rounded-[22px] rounded-bl-[6px]';
  }
  if (isFirstInCluster) {
    return isOutgoing
      ? 'rounded-[22px] rounded-br-[8px]'
      : 'rounded-[22px] rounded-bl-[8px]';
  }
  if (isLastInCluster) {
    return isOutgoing
      ? 'rounded-[22px] rounded-tr-[8px] rounded-br-[6px]'
      : 'rounded-[22px] rounded-tl-[8px] rounded-bl-[6px]';
  }
  return isOutgoing
    ? 'rounded-[22px] rounded-r-[8px]'
    : 'rounded-[22px] rounded-l-[8px]';
}

const ChatImageBubbleContent: React.FC<{
  msg: ChatMessageItem;
  isOutgoing: boolean;
  onOpenLightbox: (img: LightboxImageState) => void;
  onImageSettled?: () => void;
}> = ({ msg, isOutgoing, onOpenLightbox, onImageSettled }) => {
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(
    () => msg.mediaUrl || null
  );
  const [loadStatus, setLoadStatus] = useState<'loading' | 'loaded' | 'error'>(
    'loading'
  );
  const [retryCount, setRetryCount] = useState(0);
  const [renderAttempt, setRenderAttempt] = useState(0);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const onImageSettledRef = useRef(onImageSettled);
  const lastSettledUrlRef = useRef<string | null>(null);

  useEffect(() => {
    onImageSettledRef.current = onImageSettled;
  }, [onImageSettled]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const incomingUrl = msg.mediaUrl?.trim() || null;
    if (!incomingUrl) return;
    setResolvedUrl((prev) => {
      if (prev === incomingUrl) return prev;
      lastSettledUrlRef.current = null;
      setLoadStatus('loading');
      setRetryCount(0);
      setRenderAttempt(0);
      return incomingUrl;
    });
  }, [msg.mediaUrl, msg.id]);

  // Self-heal missing signed URL directly from msg.mediaPath
  useEffect(() => {
    if (resolvedUrl || !msg.mediaPath) return;

    let cancelled = false;
    setLoadStatus('loading');

    const resolveUrl = async () => {
      let url = await resolveChatMediaSignedUrl(msg.mediaPath);
      if (!url && !cancelled) {
        await new Promise((r) => window.setTimeout(r, 450));
        if (!cancelled) {
          url = await resolveChatMediaSignedUrl(msg.mediaPath, {
            forceRefresh: true,
          });
        }
      }
      if (cancelled || !mountedRef.current) return;
      if (url) {
        setResolvedUrl(url);
        setLoadStatus('loading');
      } else {
        setLoadStatus('error');
      }
    };

    void resolveUrl();
    return () => {
      cancelled = true;
    };
  }, [resolvedUrl, msg.mediaPath, msg.id]);

  const notifySettledOnce = useCallback((url: string | null) => {
    if (url && lastSettledUrlRef.current !== url) {
      lastSettledUrlRef.current = url;
      onImageSettledRef.current?.();
    }
  }, []);

  // Catch images already decoded synchronously from browser cache
  useLayoutEffect(() => {
    const img = imgRef.current;
    if (!resolvedUrl || !img) return;
    if (img.complete && img.naturalWidth > 0) {
      setLoadStatus('loaded');
      notifySettledOnce(resolvedUrl);
    }
  }, [resolvedUrl, renderAttempt, notifySettledOnce]);

  const scheduleRetry = useCallback(
    (nextRetry: number) => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }

      if (nextRetry > MAX_IMAGE_AUTO_RETRIES) {
        setLoadStatus('error');
        return;
      }

      setLoadStatus('loading');
      const delayMs = 450 * nextRetry;

      retryTimerRef.current = window.setTimeout(() => {
        retryTimerRef.current = null;
        void (async () => {
          if (!mountedRef.current) return;
          if (msg.mediaPath) {
            const refreshedUrl = await resolveChatMediaSignedUrl(
              msg.mediaPath,
              { forceRefresh: true }
            );
            if (!mountedRef.current) return;
            if (refreshedUrl) {
              setResolvedUrl(refreshedUrl);
              setRetryCount(nextRetry);
              setRenderAttempt((n) => n + 1);
              return;
            }
          }
          if (!mountedRef.current) return;
          setRetryCount(nextRetry);
          setRenderAttempt((n) => n + 1);
        })();
      }, delayMs);
    },
    [msg.mediaPath]
  );

  const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    if (e.currentTarget.naturalWidth > 0) {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      setLoadStatus('loaded');
      notifySettledOnce(resolvedUrl);
    } else {
      scheduleRetry(retryCount + 1);
    }
  };

  const handleImageError = () => {
    scheduleRetry(retryCount + 1);
  };

  const handleManualRetry = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    setLoadStatus('loading');
    setRetryCount(0);
    lastSettledUrlRef.current = null;

    if (msg.mediaPath) {
      void (async () => {
        const freshUrl = await resolveChatMediaSignedUrl(msg.mediaPath, {
          forceRefresh: true,
        });
        if (!mountedRef.current) return;
        if (freshUrl) {
          setResolvedUrl(freshUrl);
          setRenderAttempt((n) => n + 1);
        } else {
          setLoadStatus('error');
        }
      })();
    } else {
      setRenderAttempt((n) => n + 1);
    }
  };

  if (loadStatus === 'error') {
    return (
      <div
        className={`w-[224px] sm:w-[264px] max-w-full min-h-[148px] rounded-[16px] flex flex-col items-center justify-center gap-2 text-xs px-4 py-4 text-center ${
          isOutgoing
            ? 'bg-white/14 text-blue-50 border border-white/20'
            : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700/70'
        }`}
      >
        <ImageOff className="w-5 h-5 opacity-85" />
        <span className="font-medium leading-snug">
          Görsel şu anda yüklenemedi.
        </span>
        <button
          type="button"
          onClick={handleManualRetry}
          className={`min-h-[34px] px-3 py-1 rounded-xl text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
            isOutgoing
              ? 'bg-white/20 hover:bg-white/30 text-white'
              : 'bg-white dark:bg-slate-700 hover:bg-slate-50 dark:hover:bg-slate-600 text-[#0066FF] dark:text-blue-300 border border-slate-200 dark:border-slate-600 shadow-2xs'
          }`}
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Tekrar dene</span>
        </button>
      </div>
    );
  }

  const isLoaded = loadStatus === 'loaded' && Boolean(resolvedUrl);
  const isUploadingOptimistic =
    msg.status === 'sending' && Boolean(resolvedUrl);

  return (
    <div
      className={
        isLoaded || isUploadingOptimistic
          ? 'relative max-w-full overflow-hidden rounded-[16px]'
          : `relative w-[224px] sm:w-[264px] h-[176px] sm:h-[208px] max-w-full rounded-[16px] overflow-hidden ${
              isOutgoing
                ? 'bg-white/14'
                : 'bg-slate-100 dark:bg-slate-800/90'
            }`
      }
    >
      {!isLoaded && !isUploadingOptimistic && (
        <div
          aria-live="polite"
          className={`absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 text-xs px-3 text-center ${
            isOutgoing
              ? 'bg-blue-400/20 text-blue-50'
              : 'bg-slate-100/90 dark:bg-slate-800/90 text-slate-500 dark:text-slate-300'
          }`}
        >
          <div className="w-9 h-9 rounded-full bg-black/10 dark:bg-white/10 flex items-center justify-center">
            <Loader2 className="w-4 h-4 animate-spin" />
          </div>
          <span className="font-medium text-[11px]">Fotoğraf yükleniyor...</span>
        </div>
      )}

      {isUploadingOptimistic && (
        <div
          aria-live="polite"
          className="absolute inset-0 z-10 bg-black/45 backdrop-blur-[1px] flex flex-col items-center justify-center gap-1.5 text-white rounded-[16px]"
        >
          <Loader2 className="w-5 h-5 animate-spin" />
          <span className="text-[11px] font-medium">Yükleniyor...</span>
        </div>
      )}

      {resolvedUrl && (
        <button
          type="button"
          disabled={!isLoaded || isUploadingOptimistic}
          onClick={() => {
            if (!isLoaded || isUploadingOptimistic || !resolvedUrl) return;
            onOpenLightbox({
              url: resolvedUrl,
              mediaPath: msg.mediaPath,
              caption: msg.body?.trim() || undefined,
            });
          }}
          aria-label="Görseli tam ekranda aç"
          className={`block max-w-full rounded-[16px] overflow-hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
            isLoaded && !isUploadingOptimistic
              ? 'cursor-zoom-in'
              : isUploadingOptimistic
                ? 'cursor-default'
                : 'w-full h-full pointer-events-none'
          }`}
        >
          <img
            key={`${msg.id}-${renderAttempt}`}
            ref={imgRef}
            src={resolvedUrl}
            alt={msg.body?.trim() || 'Sohbet görseli'}
            loading="eager"
            decoding="async"
            referrerPolicy="no-referrer"
            draggable={false}
            onLoad={handleImageLoad}
            onError={handleImageError}
            className={
              isLoaded || isUploadingOptimistic
                ? 'block w-auto h-auto max-w-full sm:max-w-[292px] max-h-[300px] sm:max-h-[340px] object-contain rounded-[16px] opacity-100 transition-opacity duration-200'
                : 'block w-full h-full object-cover opacity-0 pointer-events-none'
            }
          />
        </button>
      )}
    </div>
  );
};

export const ChatWorkspace: React.FC<ChatWorkspaceProps> = ({
  mode,
  hasTarget,
  currentUserId,
  targetKey = null,
  targetUserId = null,
  targetTitle,
  targetSubtitle,
  targetAvatarUrl,
  targetIsOnline = false,
  targetIsVerified = false,
  targetIsBanned = false,
  targetIsOfficial = false,
  targetCosmetics = null,
  activeChatTheme = 'default',
  activeChatWallpaper = null,
  activeChatWallpaperUrl = null,
  viewerIsOfficial = false,
  verifiedBadgeUrl = null,
  activeMute = null,
  typingText = null,
  typingUsers = [],
  messages,
  hasMoreMessages = false,
  loadingOlderMessages = false,
  messagesLoading = false,
  messagesError = null,
  sendError = null,
  sending = false,
  uploadingImage = false,
  participantsById,
  participantReceipts = [],
  onlineUserIds,
  onSendMessage,
  onSendImage,
  onSendVoice,
  onLoadOlderMessages,
  onRetryFailedMessage,
  onDismissFailedMessage,
  onEditMessage,
  onDeleteMessage,
  onReportMessage,
  onOpenOfficialGift,
  onChangeChatTheme,
  onSaveChatWallpaper,
  onUpdateWallpaperSettings,
  onRemoveChatWallpaper,
  onWallpaperLoadError,
  onOpenWinterFestival,
  onTypingChange,
  onOpenTargetProfile,
  onOpenMemberProfile,
  onBackMobile,
  onOpenUsers,
  groupAiStream = null,
  availableGroups = [],
  onProfileBioApplied,
}) => {
  const [draft, setDraft] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [mentionMatch, setMentionMatch] = useState<ActiveMentionMatch | null>(
    null
  );
  const [mentionActiveIndex, setMentionActiveIndex] = useState(0);
  const [mentionDismissed, setMentionDismissed] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [groupMemoryOpen, setGroupMemoryOpen] = useState(false);
  const [pendingImage, setPendingImage] = useState<PendingImageState | null>(
    null
  );
  const [localMediaError, setLocalMediaError] = useState<string | null>(null);
  const [localActionError, setLocalActionError] = useState<string | null>(null);
  const [localActionSuccess, setLocalActionSuccess] = useState<string | null>(
    null
  );
  const [lightboxImage, setLightboxImage] = useState<LightboxImageState | null>(
    null
  );
  const [readersModalMessageId, setReadersModalMessageId] = useState<
    string | null
  >(null);
  const [messageMenuState, setMessageMenuState] =
    useState<MessageMenuState | null>(null);
  const [copiedNotice, setCopiedNotice] = useState(false);
  const [editingMessage, setEditingMessage] =
    useState<EditingMessageState | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deleteConfirmMsg, setDeleteConfirmMsg] =
    useState<ChatMessageItem | null>(null);
  const [deletingMessageId, setDeletingMessageId] = useState<string | null>(
    null
  );
  const [reportTargetMsg, setReportTargetMsg] =
    useState<ChatMessageItem | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);
  const [currentDayKey, setCurrentDayKey] = useState<string>(
    () => getLocalDateKey(new Date().toISOString()) ?? ''
  );

  useEffect(() => {
    setThemeMenuOpen(false);
    setGroupMemoryOpen(false);
  }, [targetKey]);

  useEffect(() => {
    const syncDayKey = () => {
      const nextKey = getLocalDateKey(new Date().toISOString()) ?? '';
      setCurrentDayKey((prev) => (prev === nextKey ? prev : nextKey));
    };
    const intervalId = window.setInterval(syncDayKey, 60_000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncDayKey();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  const dateSeparatorLabels = useMemo(() => {
    const now = new Date();
    let lastDateKey: string | null = null;
    return messages.map((msg) => {
      const dateKey = getLocalDateKey(msg.createdAt);
      if (!dateKey || dateKey === lastDateKey) {
        return null;
      }
      lastDateKey = dateKey;
      return formatMessageDateSeparator(msg.createdAt, now);
    });
  }, [messages, currentDayKey]);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollViewportRef = useRef<HTMLDivElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const emojiButtonRef = useRef<HTMLButtonElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const actionMenuRef = useRef<HTMLDivElement | null>(null);
  const pendingPreviewUrlRef = useRef<string | null>(null);
  const editingMessageRef = useRef<EditingMessageState | null>(null);
  const isTypingActiveRef = useRef(false);
  const typingIdleTimerRef = useRef<number | null>(null);
  const lastTypingEmitAtRef = useRef<number>(0);
  const onTypingChangeRef = useRef(onTypingChange);
  const longPressTimerRef = useRef<number | null>(null);
  const touchOriginRef = useRef<{
    x: number;
    y: number;
    messageId: string;
  } | null>(null);
  const suppressNextClickUntilRef = useRef<number>(0);
  const lastTouchActivityAtRef = useRef<number>(0);
  const copiedTimerRef = useRef<number | null>(null);
  const prevTargetKeyRef = useRef<string | null>(targetKey);
  const prevLastMessageIdRef = useRef<string | null>(null);
  const pendingPrependAdjustRef = useRef<{
    prevScrollHeight: number;
    prevScrollTop: number;
  } | null>(null);

  useEffect(() => {
    editingMessageRef.current = editingMessage;
  }, [editingMessage]);

  useEffect(() => {
    onTypingChangeRef.current = onTypingChange;
  }, [onTypingChange]);

  const stopTyping = useCallback(() => {
    if (typingIdleTimerRef.current !== null) {
      window.clearTimeout(typingIdleTimerRef.current);
      typingIdleTimerRef.current = null;
    }
    if (isTypingActiveRef.current) {
      isTypingActiveRef.current = false;
      lastTypingEmitAtRef.current = 0;
      onTypingChangeRef.current?.(false);
    }
  }, []);

  const signalTyping = useCallback(
    (nextDraft: string) => {
      if (!hasTarget || nextDraft.trim().length === 0) {
        stopTyping();
        return;
      }

      const now = Date.now();
      if (
        !isTypingActiveRef.current ||
        now - lastTypingEmitAtRef.current >= 2000
      ) {
        isTypingActiveRef.current = true;
        lastTypingEmitAtRef.current = now;
        onTypingChangeRef.current?.(true);
      }

      if (typingIdleTimerRef.current !== null) {
        window.clearTimeout(typingIdleTimerRef.current);
      }
      typingIdleTimerRef.current = window.setTimeout(() => {
        stopTyping();
      }, 2500);
    },
    [hasTarget, stopTyping]
  );

  useEffect(() => {
    pendingPreviewUrlRef.current = pendingImage?.previewUrl ?? null;
  }, [pendingImage]);

  const clearPendingImage = useCallback(() => {
    setPendingImage((prev) => {
      if (prev?.previewUrl) {
        URL.revokeObjectURL(prev.previewUrl);
      }
      return null;
    });
  }, []);

  const cancelLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    touchOriginRef.current = null;
  }, []);

  const closeMessageMenu = useCallback(() => {
    setMessageMenuState(null);
  }, []);

  const openMessageMenu = useCallback(
    (
      messageId: string,
      x: number,
      y: number,
      trigger: MessageMenuState['trigger']
    ) => {
      cancelLongPress();
      try {
        window.getSelection()?.removeAllRanges();
      } catch {
        // Ignore selection clearing errors
      }
      setEmojiOpen(false);
      setMessageMenuState({
        messageId,
        x,
        y,
        trigger,
        openedAt: Date.now(),
      });
    },
    [cancelLongPress]
  );

  const handleCopyMessageBody = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      closeMessageMenu();

      let copied = false;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(trimmed);
          copied = true;
        }
      } catch {
        copied = false;
      }

      if (!copied) {
        try {
          const helper = document.createElement('textarea');
          helper.value = trimmed;
          helper.setAttribute('readonly', '');
          helper.className = 'fixed -left-[9999px] top-0 opacity-0';
          document.body.appendChild(helper);
          helper.select();
          copied = document.execCommand('copy');
          document.body.removeChild(helper);
        } catch {
          copied = false;
        }
      }

      if (copied) {
        setCopiedNotice(true);
        if (copiedTimerRef.current !== null) {
          window.clearTimeout(copiedTimerRef.current);
        }
        copiedTimerRef.current = window.setTimeout(() => {
          setCopiedNotice(false);
          copiedTimerRef.current = null;
        }, 1800);
      }
    },
    [closeMessageMenu]
  );

  useEffect(() => {
    const handleVisibilityOrHide = () => {
      if (document.visibilityState === 'hidden') {
        stopTyping();
      }
    };
    const handlePageHide = () => {
      stopTyping();
    };
    document.addEventListener('visibilitychange', handleVisibilityOrHide);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrHide);
      window.removeEventListener('pagehide', handlePageHide);
      stopTyping();
      cancelLongPress();
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      if (pendingPreviewUrlRef.current) {
        URL.revokeObjectURL(pendingPreviewUrlRef.current);
      }
    };
  }, [cancelLongPress, stopTyping]);

  useEffect(() => {
    stopTyping();
    cancelLongPress();
    setEmojiOpen(false);
    setLocalMediaError(null);
    setLocalActionError(null);
    setLocalActionSuccess(null);
    setReadersModalMessageId(null);
    setMessageMenuState(null);
    setDeleteConfirmMsg(null);
    setReportTargetMsg(null);
    setReportReason('');
    setCopiedNotice(false);
    if (editingMessageRef.current) {
      setEditingMessage(null);
      setDraft('');
    }
    clearPendingImage();
  }, [
    targetKey,
    mode,
    hasTarget,
    cancelLongPress,
    clearPendingImage,
    stopTyping,
  ]);

  const isMuted = Boolean(activeMute);
  const isOfficialReadOnly =
    mode === 'chat' &&
    Boolean(targetIsOfficial) &&
    !targetIsBanned &&
    !viewerIsOfficial;
  const isComposerBlocked = isMuted || targetIsBanned || isOfficialReadOnly;

  const voiceRecorder = useVoiceRecorderController({
    onSendVoice: async (clip) =>
      onSendVoice
        ? onSendVoice(clip)
        : { ok: false, error: 'Sesli mesaj gönderilemiyor.' },
    onError: (msg) => setLocalMediaError(msg),
    onBeforeRecord: () => {
      stopTyping();
      setEmojiOpen(false);
      clearPendingImage();
      setLocalMediaError(null);
      setLocalActionError(null);
    },
  });
  const voicePhaseRef = useRef(voiceRecorder.state.phase);
  voicePhaseRef.current = voiceRecorder.state.phase;
  const cancelVoiceRecordingRef = useRef(voiceRecorder.cancelAll);
  cancelVoiceRecordingRef.current = voiceRecorder.cancelAll;

  useEffect(() => {
    if (voicePhaseRef.current !== 'idle') {
      cancelVoiceRecordingRef.current();
    }
  }, [targetKey, mode, hasTarget]);

  useEffect(() => {
    if (!isComposerBlocked) return;
    stopTyping();
    setEmojiOpen(false);
    clearPendingImage();
    if (voicePhaseRef.current !== 'idle') {
      cancelVoiceRecordingRef.current();
    }
    if (editingMessageRef.current) {
      setEditingMessage(null);
      setDraft('');
    }
  }, [isComposerBlocked, clearPendingImage, stopTyping]);

  useEffect(() => {
    if (!editingMessage) return;
    const currentMsg = messages.find((m) => m.id === editingMessage.id);
    if (!currentMsg || currentMsg.deletedAt) {
      setEditingMessage(null);
      setDraft('');
    }
  }, [editingMessage, messages]);

  useEffect(() => {
    if (!messageMenuState) return;
    const currentMsg = messages.find((m) => m.id === messageMenuState.messageId);
    if (!currentMsg || currentMsg.deletedAt) {
      setMessageMenuState(null);
    }
  }, [messageMenuState, messages]);

  useEffect(() => {
    if (!messageMenuState) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMessageMenuState(null);
      }
    };
    const handleResize = () => {
      setMessageMenuState(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  }, [messageMenuState]);

  useLayoutEffect(() => {
    const el = actionMenuRef.current;
    if (!el || !messageMenuState) return;

    if (window.innerWidth < 640) {
      el.style.left = '';
      el.style.top = '';
      return;
    }

    const padding = 12;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left = messageMenuState.x;
    let top = messageMenuState.y;

    if (left + rect.width > vw - padding) {
      left = messageMenuState.x - rect.width;
    }
    if (left < padding) {
      left = padding;
    }
    if (left + rect.width > vw - padding) {
      left = Math.max(padding, vw - rect.width - padding);
    }

    if (top + rect.height > vh - padding) {
      top = messageMenuState.y - rect.height;
    }
    if (top < padding) {
      top = padding;
    }
    if (top + rect.height > vh - padding) {
      top = Math.max(padding, vh - rect.height - padding);
    }

    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
  }, [messageMenuState]);

  useEffect(() => {
    if (!deleteConfirmMsg) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !deletingMessageId) {
        setDeleteConfirmMsg(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [deleteConfirmMsg, deletingMessageId]);

  useEffect(() => {
    if (!lightboxImage) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setLightboxImage(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxImage]);

  const adjustTextareaHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(Math.max(el.scrollHeight, 44), 128);
    el.style.height = `${nextHeight}px`;
  }, []);

  useEffect(() => {
    adjustTextareaHeight();
  }, [draft, adjustTextareaHeight]);

  const museUserId = useMuseUserId();
  const visibleTypingUsers =
    targetIsBanned || isOfficialReadOnly ? [] : typingUsers;
  const isMuseDmTyping = Boolean(
    mode === 'chat' &&
      !targetIsBanned &&
      museUserId &&
      targetUserId &&
      targetUserId === museUserId &&
      visibleTypingUsers.some((u) => u.id === museUserId)
  );
  const typingBubbleSignature = visibleTypingUsers
    .map((u) => u.id)
    .join(',');
  const groupTypingLabel =
    mode === 'group' ? formatTypingBubbleLabel(visibleTypingUsers) : null;

  useLayoutEffect(() => {
    const viewport = scrollViewportRef.current;
    const normalizedTargetKey = targetKey ?? null;
    const targetChanged = prevTargetKeyRef.current !== normalizedTargetKey;
    const lastMsg = messages.length > 0 ? messages[messages.length - 1] : null;
    const lastMsgId = lastMsg?.id ?? null;
    const prevLastMsgId = prevLastMessageIdRef.current;
    const lastMsgChanged = prevLastMsgId !== lastMsgId;

    if (targetChanged) {
      pendingPrependAdjustRef.current = null;
    }

    if (pendingPrependAdjustRef.current && viewport) {
      const { prevScrollHeight, prevScrollTop } = pendingPrependAdjustRef.current;
      pendingPrependAdjustRef.current = null;
      const heightDiff = viewport.scrollHeight - prevScrollHeight;
      if (heightDiff > 0) {
        viewport.scrollTop = Math.max(0, prevScrollTop + heightDiff);
      }
      prevTargetKeyRef.current = normalizedTargetKey;
      prevLastMessageIdRef.current = lastMsgId;
      return;
    }

    if (messages.length > 0 && !messagesLoading) {
      const isOutgoingLast = lastMsg?.direction === 'outgoing';
      const distanceFromBottom = viewport
        ? viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight
        : 0;

      if (targetChanged || prevLastMsgId === null) {
        scrollEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
      } else if (
        lastMsgChanged &&
        (isOutgoingLast || distanceFromBottom < 220)
      ) {
        scrollEndRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'end',
        });
      }
    }

    prevTargetKeyRef.current = normalizedTargetKey;
    prevLastMessageIdRef.current = lastMsgId;
  }, [messages, messagesLoading, targetKey]);

  useEffect(() => {
    if (!typingBubbleSignature) return;
    const viewport = scrollViewportRef.current;
    if (!viewport) return;
    const distanceFromBottom =
      viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
    if (distanceFromBottom < 140) {
      scrollEndRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'end',
      });
    }
  }, [typingBubbleSignature]);

  const handleImageSettled = useCallback(() => {
    const viewport = scrollViewportRef.current;
    if (!viewport) return;
    const distanceFromBottom =
      viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
    if (distanceFromBottom < 260) {
      requestAnimationFrame(() => {
        scrollEndRef.current?.scrollIntoView({
          behavior: 'auto',
          block: 'end',
        });
      });
    }
  }, []);

  const handleInsertEmoji = useCallback(
    (emoji: string) => {
      const textarea = textareaRef.current;
      if (!textarea) {
        const nextVal = `${draft}${emoji}`;
        setDraft(nextVal);
        signalTyping(nextVal);
        return;
      }

      const start = textarea.selectionStart ?? draft.length;
      const end = textarea.selectionEnd ?? draft.length;
      const nextValue = `${draft.slice(0, start)}${emoji}${draft.slice(end)}`;
      const nextCursor = start + emoji.length;

      setDraft(nextValue);
      signalTyping(nextValue);

      requestAnimationFrame(() => {
        textarea.focus();
        textarea.setSelectionRange(nextCursor, nextCursor);
      });
    },
    [draft, signalTyping]
  );

  const mentionCandidates = useMemo<MentionCandidate[]>(() => {
    if (mode !== 'group') return [];
    const seen = new Set<string>();
    const memberItems: MentionCandidate[] = [];

    for (const receipt of participantReceipts) {
      if (currentUserId && receipt.userId === currentUserId) continue;
      if (seen.has(receipt.userId)) continue;
      const member = participantsById?.[receipt.userId];
      if (!member) continue;
      const username = (member.username ?? '').trim();
      if (!username) continue;
      seen.add(receipt.userId);
      const displayName = member.displayName?.trim() || `@${username}`;
      memberItems.push({
        kind: 'user',
        id: member.id,
        insertHandle: username,
        displayName,
        username,
        avatarUrl: member.avatarUrl ?? null,
        isVerified: member.isVerified,
        isOfficial: member.isOfficial,
        searchTerms: [username, displayName],
      });
    }

    memberItems.sort((a, b) =>
      a.displayName.localeCompare(b.displayName, 'tr-TR')
    );

    return [TALKO_SPARK_MENTION_CANDIDATE, ...memberItems];
  }, [currentUserId, mode, participantReceipts, participantsById]);

  const filteredMentionCandidates = useMemo(() => {
    if (!mentionMatch || mode !== 'group') return [];
    return filterMentionCandidates(mentionCandidates, mentionMatch.query);
  }, [mentionCandidates, mentionMatch, mode]);

  const isMentionMenuOpen =
    mode === 'group' &&
    !isComposerBlocked &&
    !mentionDismissed &&
    mentionMatch !== null &&
    filteredMentionCandidates.length > 0;

  const syncMentionState = useCallback(
    (value: string, caretIndex: number | null | undefined) => {
      if (mode !== 'group' || isComposerBlocked) {
        setMentionMatch(null);
        setMentionDismissed(false);
        return;
      }
      const nextMatch = detectActiveMention(
        value,
        typeof caretIndex === 'number' ? caretIndex : value.length
      );
      setMentionMatch((prev) => {
        if (
          prev?.start === nextMatch?.start &&
          prev?.end === nextMatch?.end &&
          prev?.query === nextMatch?.query
        ) {
          return prev;
        }
        if (nextMatch) {
          setMentionActiveIndex(0);
          setMentionDismissed(false);
        } else {
          setMentionDismissed(false);
        }
        return nextMatch;
      });
    },
    [isComposerBlocked, mode]
  );

  useEffect(() => {
    setMentionMatch(null);
    setMentionActiveIndex(0);
    setMentionDismissed(false);
  }, [targetKey, mode]);

  useEffect(() => {
    if (mentionActiveIndex >= filteredMentionCandidates.length) {
      setMentionActiveIndex(0);
    }
  }, [filteredMentionCandidates.length, mentionActiveIndex]);

  const handleSelectMention = useCallback(
    (item: MentionCandidate) => {
      if (!mentionMatch) return;
      const { nextText, nextCursor } = applyMentionSelection(
        draft,
        mentionMatch.start,
        mentionMatch.end,
        item.insertHandle
      );
      setDraft(nextText);
      setMentionMatch(null);
      setMentionActiveIndex(0);
      setMentionDismissed(false);
      if (!editingMessage && !isComposerBlocked) {
        signalTyping(nextText);
      }
      requestAnimationFrame(() => {
        const textarea = textareaRef.current;
        if (!textarea) return;
        textarea.focus();
        textarea.setSelectionRange(nextCursor, nextCursor);
      });
    },
    [draft, editingMessage, isComposerBlocked, mentionMatch, signalTyping]
  );

  const handlePickImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setLocalMediaError(null);
    const validation = validateImageFile(file);
    if (!validation.valid) {
      setLocalMediaError(
        validation.error || 'Seçilen dosya geçerli bir görsel değil.'
      );
      return;
    }

    const previewUrl = URL.createObjectURL(file);
    setPendingImage((prev) => {
      if (prev?.previewUrl) {
        URL.revokeObjectURL(prev.previewUrl);
      }
      return { file, previewUrl };
    });
    setEmojiOpen(false);
  };

  const handleSendPendingImage = useCallback(async () => {
    if (!hasTarget || !pendingImage || !onSendImage || uploadingImage) return;

    stopTyping();
    setLocalMediaError(null);
    const captionToSend = draft.trim();
    const fileToSend = pendingImage.file;
    const isSparkGroupImage =
      mode === 'group' && hasTalkoAiMention(captionToSend);

    if (isSparkGroupImage) {
      clearPendingImage();
      setDraft('');
      setMentionMatch(null);
      setMentionDismissed(false);
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.style.height = '44px';
        }
      });
    }

    const ok = await onSendImage(fileToSend, captionToSend);
    if (!isSparkGroupImage && ok) {
      clearPendingImage();
      setDraft('');
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.style.height = '44px';
        }
      });
    }
  }, [
    clearPendingImage,
    draft,
    hasTarget,
    mode,
    onSendImage,
    pendingImage,
    stopTyping,
    uploadingImage,
  ]);

  const handleCancelEdit = useCallback(() => {
    stopTyping();
    setEditingMessage(null);
    setLocalActionError(null);
    setDraft('');
    requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.style.height = '44px';
      }
    });
  }, [stopTyping]);

  const handleStartEdit = useCallback(
    (msg: ChatMessageItem) => {
      setMessageMenuState(null);
      clearPendingImage();
      setLocalMediaError(null);
      setLocalActionError(null);
      setEmojiOpen(false);

      if (msg.messageType === 'voice') {
        return;
      }

      const isImage =
        msg.messageType === 'image' ||
        Boolean(msg.mediaPath) ||
        Boolean(msg.mediaUrl);
      const initialBody = msg.body ?? '';

      setEditingMessage({
        id: msg.id,
        originalBody: initialBody,
        isImage,
      });
      setDraft(initialBody);

      requestAnimationFrame(() => {
        const textarea = textareaRef.current;
        if (textarea) {
          textarea.focus();
          textarea.setSelectionRange(initialBody.length, initialBody.length);
        }
      });
    },
    [clearPendingImage]
  );

  const handleSaveEdit = useCallback(async () => {
    if (!editingMessage || !onEditMessage || savingEdit) return;

    const trimmed = draft.trim();
    if (!editingMessage.isImage && trimmed.length === 0) {
      setLocalActionError('Mesaj boş olamaz.');
      return;
    }

    if (trimmed === editingMessage.originalBody) {
      handleCancelEdit();
      return;
    }

    stopTyping();
    setEmojiOpen(false);
    setSavingEdit(true);
    setLocalActionError(null);

    const res = await onEditMessage(editingMessage.id, trimmed);
    setSavingEdit(false);

    if (res.ok) {
      handleCancelEdit();
      return;
    }

    setLocalActionError(res.error || 'Mesaj düzenlenemedi.');
  }, [
    draft,
    editingMessage,
    handleCancelEdit,
    onEditMessage,
    savingEdit,
    stopTyping,
  ]);

  const handleConfirmDelete = useCallback(async () => {
    if (!deleteConfirmMsg || !onDeleteMessage || deletingMessageId) return;
    const target = deleteConfirmMsg;

    setDeletingMessageId(target.id);
    setLocalActionError(null);

    const res = await onDeleteMessage(target);
    setDeletingMessageId(null);
    setDeleteConfirmMsg(null);

    if (!res.ok) {
      setLocalActionError(res.error || 'Mesaj herkesten silinemedi.');
      return;
    }

    if (editingMessage?.id === target.id) {
      handleCancelEdit();
    }
    if (
      lightboxImage &&
      ((target.mediaUrl && lightboxImage.url === target.mediaUrl) ||
        (target.mediaPath && lightboxImage.mediaPath === target.mediaPath))
    ) {
      setLightboxImage(null);
    }
  }, [
    deleteConfirmMsg,
    deletingMessageId,
    editingMessage?.id,
    handleCancelEdit,
    lightboxImage,
    onDeleteMessage,
  ]);

  const handleConfirmReport = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!reportTargetMsg || !onReportMessage || submittingReport) return;
      const trimmedReason = reportReason.trim();
      if (!trimmedReason) {
        setLocalActionError('Lütfen inceleme nedenini yazın.');
        return;
      }

      setSubmittingReport(true);
      setLocalActionError(null);
      setLocalActionSuccess(null);

      const res = await onReportMessage(reportTargetMsg, trimmedReason);
      setSubmittingReport(false);

      if (!res.ok) {
        setLocalActionError(res.error || 'Mesaj incelemeye gönderilemedi.');
        return;
      }

      setReportTargetMsg(null);
      setReportReason('');
      setLocalActionSuccess('Mesaj moderasyon incelemesine gönderildi.');
    },
    [onReportMessage, reportReason, reportTargetMsg, submittingReport]
  );

  const handleSubmit = useCallback(
    async (e?: React.FormEvent) => {
      if (e) e.preventDefault();
      if (
        !hasTarget ||
        isComposerBlocked ||
        sending ||
        uploadingImage ||
        savingEdit
      ) {
        return;
      }

      if (editingMessage) {
        await handleSaveEdit();
        return;
      }

      if (pendingImage && onSendImage) {
        await handleSendPendingImage();
        return;
      }

      const trimmed = draft.trim();
      if (!trimmed) return;

      stopTyping();
      setEmojiOpen(false);
      setMentionMatch(null);
      setMentionDismissed(false);
      setDraft('');
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.style.height = '44px';
        }
      });

      const ok = await onSendMessage(trimmed);
      if (!ok && !onRetryFailedMessage) {
        setDraft(trimmed);
      }
    },
    [
      draft,
      editingMessage,
      handleSaveEdit,
      handleSendPendingImage,
      hasTarget,
      isComposerBlocked,
      onSendImage,
      onSendMessage,
      onRetryFailedMessage,
      pendingImage,
      savingEdit,
      sending,
      stopTyping,
      uploadingImage,
    ]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (isMentionMenuOpen) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMentionActiveIndex(
          (prev) => (prev + 1) % filteredMentionCandidates.length
        );
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionActiveIndex(
          (prev) =>
            (prev - 1 + filteredMentionCandidates.length) %
            filteredMentionCandidates.length
        );
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        const selected = filteredMentionCandidates[mentionActiveIndex];
        if (selected) {
          e.preventDefault();
          handleSelectMention(selected);
          return;
        }
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMentionDismissed(true);
        return;
      }
    }
    if (e.key === 'Escape' && editingMessage) {
      e.preventDefault();
      handleCancelEdit();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  const otherParticipantReceipts = useMemo(
    () =>
      participantReceipts.filter((r) =>
        currentUserId ? r.userId !== currentUserId : true
      ),
    [participantReceipts, currentUserId]
  );

  const activeReadersModalData = useMemo(() => {
    if (!readersModalMessageId || mode !== 'group') {
      return { open: false, readers: [] as MessageReaderEntry[] };
    }
    const targetMsg = messages.find((m) => m.id === readersModalMessageId);
    if (!targetMsg?.createdAt) {
      return { open: false, readers: [] as MessageReaderEntry[] };
    }
    const msgMs = new Date(targetMsg.createdAt).getTime();
    if (Number.isNaN(msgMs)) {
      return { open: false, readers: [] as MessageReaderEntry[] };
    }
    const readers: MessageReaderEntry[] = otherParticipantReceipts
      .filter((r) => {
        if (!r.lastReadAt) return false;
        const readMs = new Date(r.lastReadAt).getTime();
        return !Number.isNaN(readMs) && readMs >= msgMs;
      })
      .map((r) => ({
        userId: r.userId,
        user: participantsById?.[r.userId],
        readAt: r.lastReadAt,
      }))
      .sort((a, b) => {
        const nameA = a.user?.displayName || '';
        const nameB = b.user?.displayName || '';
        return nameA.localeCompare(nameB, 'tr-TR');
      });

    return { open: true, readers };
  }, [
    messages,
    mode,
    otherParticipantReceipts,
    participantsById,
    readersModalMessageId,
  ]);

  const getMessagePermissions = useCallback(
    (msg: ChatMessageItem) => {
      if (msg.messageType === 'system') {
        return {
          isSystemMessage: true,
          isAiMessage: false,
          isOutgoing: false,
          isDeleted: false,
          groupSender: undefined,
          canEdit: false,
          canDelete: false,
          canCopy: false,
          canReport: false,
          canViewProfile: false,
          canOpenMenu: false,
        };
      }
      const isAiMessage = Boolean(msg.isAiMessage);
      const isOutgoing = isAiMessage ? false : msg.direction === 'outgoing';
      const isDeleted = Boolean(msg.deletedAt);
      const isPersisted =
        !isDeleted &&
        msg.status !== 'sending' &&
        msg.status !== 'failed' &&
        !msg.id.startsWith('temp-');

      const isGiftOrRewardMessage = Boolean(
        msg.giftDeliveryId || msg.rewardShareId
      );
      const hasPoll = Boolean(extractPollIdFromMetadata(msg.aiMetadata));
      const hasCopyableText = Boolean(msg.body && msg.body.trim().length > 0);
      const groupSender =
        mode === 'group' && !isOutgoing && !isAiMessage && msg.senderId
          ? participantsById?.[msg.senderId]
          : undefined;

      const canEdit =
        !isComposerBlocked &&
        !isAiMessage &&
        !hasPoll &&
        isPersisted &&
        isOutgoing &&
        !isGiftOrRewardMessage &&
        msg.messageType !== 'voice' &&
        Boolean(onEditMessage);
      const canDelete =
        !targetIsBanned &&
        !isAiMessage &&
        isPersisted &&
        isOutgoing &&
        !isGiftOrRewardMessage &&
        Boolean(onDeleteMessage);
      const canCopy =
        isPersisted &&
        !hasPoll &&
        hasCopyableText &&
        !isGiftOrRewardMessage &&
        msg.messageType !== 'voice';
      const canReport =
        !targetIsBanned &&
        !isAiMessage &&
        isPersisted &&
        !isOutgoing &&
        Boolean(onReportMessage);
      const canViewProfile =
        !targetIsBanned &&
        !isAiMessage &&
        isPersisted &&
        !isOutgoing &&
        Boolean(
          (mode === 'group' && groupSender && onOpenMemberProfile) ||
            (mode === 'chat' && onOpenTargetProfile)
        );

      return {
        isSystemMessage: false,
        isAiMessage,
        isOutgoing,
        isDeleted,
        groupSender,
        canEdit,
        canDelete,
        canCopy,
        canReport,
        canViewProfile,
        canOpenMenu:
          canEdit || canDelete || canCopy || canReport || canViewProfile,
      };
    },
    [
      isComposerBlocked,
      mode,
      onDeleteMessage,
      onEditMessage,
      onOpenMemberProfile,
      onOpenTargetProfile,
      onReportMessage,
      participantsById,
      targetIsBanned,
    ]
  );

  const activeMenuContext = useMemo(() => {
    if (!messageMenuState) return null;
    const msg = messages.find((m) => m.id === messageMenuState.messageId);
    if (!msg) return null;
    const perms = getMessagePermissions(msg);
    if (!perms.canOpenMenu) return null;
    return {
      msg,
      state: messageMenuState,
      ...perms,
    };
  }, [getMessagePermissions, messageMenuState, messages]);

  if (!hasTarget) {
    return (
      <div className="flex-1 h-full flex flex-col items-center justify-center p-6 bg-slate-50 dark:bg-gray-950 text-center transition-colors">
        <div className="max-w-xs space-y-3">
          <div className="inline-flex justify-center">
            <TalkoLogo size={48} showWordmark={false} />
          </div>
          <h2 className="font-display text-lg font-bold text-gray-900 dark:text-white">
            Talko Sohbet
          </h2>
          <p className="text-xs leading-relaxed text-gray-500 dark:text-gray-400">
            Konuşmaya devam etmek için soldan bir sohbet seçin veya Kullanıcılar
            sekmesinden yeni bir sohbet başlatın.
          </p>
          {onOpenUsers && (
            <div className="pt-1">
              <button
                type="button"
                onClick={onOpenUsers}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <MessageSquarePlus className="w-4 h-4" />
                <span>Kullanıcı Bul</span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const resolvedTitle =
    targetTitle ?? (mode === 'group' ? 'Grup Sohbeti' : 'Sohbet');
  const resolvedSubtitle =
    targetSubtitle ?? (mode === 'group' ? 'Grup konuşması' : undefined);
  const combinedError = localActionError || localMediaError || sendError;
  const canSaveEdit = Boolean(
    !isComposerBlocked &&
      editingMessage &&
      !savingEdit &&
      (editingMessage.isImage || Boolean(draft.trim()))
  );
  const canSend =
    !isComposerBlocked &&
    !sending &&
    !uploadingImage &&
    !savingEdit &&
    (Boolean(pendingImage) || Boolean(draft.trim()));
  const canOpenProfile = Boolean(onOpenTargetProfile) && !targetIsBanned;
  const activeChatThemeOption = getChatThemeOption(activeChatTheme);
  const hasCustomChatTheme =
    activeChatTheme !== 'default' || Boolean(activeChatWallpaper);

  const handleSelectChatTheme = async (nextTheme: ChatThemeKey) => {
    if (!onChangeChatTheme) return;
    await onChangeChatTheme(nextTheme);
  };

  return (
    <div
      className={`flex flex-col h-full min-h-0 min-w-0 transition-colors ${activeChatThemeOption.viewportClass}`}
    >
      {/* Classic Talko Chat Header */}
      <header className="relative h-14 shrink-0 px-3 sm:px-4 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between gap-2 shadow-2xs min-w-0">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={onBackMobile}
            aria-label="Geri dön"
            className="md:hidden min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-full text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          {canOpenProfile ? (
            <button
              type="button"
              onClick={onOpenTargetProfile}
              aria-label={
                mode === 'group'
                  ? `${resolvedTitle} grup bilgilerini aç`
                  : `${resolvedTitle} profil kartını aç`
              }
              className="flex items-center gap-3 min-w-0 flex-1 text-left rounded-xl py-1 px-1.5 -ml-1.5 hover:bg-gray-100/80 dark:hover:bg-gray-800/70 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066FF]"
            >
              <AvatarWithPresence
                src={targetAvatarUrl}
                alt={resolvedTitle}
                size="sm"
                userId={mode === 'chat' ? targetUserId : null}
                isGroup={mode === 'group'}
                isMuseTyping={isMuseDmTyping}
                avatarFrame={
                  mode === 'chat' && !targetIsBanned
                    ? targetCosmetics?.avatarFrame
                    : null
                }
                avatarEffect={
                  mode === 'chat' && !targetIsBanned
                    ? targetCosmetics?.avatarEffect
                    : null
                }
                showPresence={mode === 'chat' && !targetIsOfficial}
                isOnline={targetIsOnline}
                iconClassName="w-5 h-5"
                iconStrokeWidth={1.85}
              />

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <h2 className="font-semibold text-sm sm:text-base text-gray-900 dark:text-white leading-tight truncate">
                    {resolvedTitle}
                  </h2>
                  {mode === 'chat' &&
                    (targetIsOfficial ? (
                      <OfficialBadge isOfficial size="sm" />
                    ) : (
                      <VerifiedBadge
                        isVerified={targetIsVerified}
                        badgeUrl={verifiedBadgeUrl}
                        size="sm"
                      />
                    ))}
                  {mode === 'chat' && !targetIsBanned && (
                    <CosmeticProfileBadge
                      profileBadge={targetCosmetics?.profileBadge}
                      size="xs"
                    />
                  )}
                </div>
                {mode === 'chat' && targetIsOfficial ? (
                  <p className="text-xs font-semibold text-[#0066FF] dark:text-blue-400 truncate">
                    Resmî Hesap
                  </p>
                ) : typingText ? (
                  <p className="text-xs text-[#0066FF] dark:text-blue-400 font-medium truncate">
                    {typingText}
                  </p>
                ) : resolvedSubtitle ? (
                  <p
                    className={`text-xs font-medium truncate ${
                      mode === 'chat'
                        ? targetIsOnline
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-gray-500 dark:text-gray-400'
                        : 'text-[#0066FF] dark:text-blue-400'
                    }`}
                  >
                    {resolvedSubtitle}
                  </p>
                ) : null}
              </div>
            </button>
          ) : (
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <AvatarWithPresence
                src={targetAvatarUrl}
                alt={resolvedTitle}
                size="sm"
                userId={mode === 'chat' ? targetUserId : null}
                isGroup={mode === 'group'}
                isMuseTyping={isMuseDmTyping}
                avatarFrame={
                  mode === 'chat' && !targetIsBanned
                    ? targetCosmetics?.avatarFrame
                    : null
                }
                avatarEffect={
                  mode === 'chat' && !targetIsBanned
                    ? targetCosmetics?.avatarEffect
                    : null
                }
                showPresence={
                  mode === 'chat' && !targetIsBanned && !targetIsOfficial
                }
                isOnline={targetIsOnline}
                iconClassName="w-5 h-5"
                iconStrokeWidth={1.85}
              />

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <h2 className="font-semibold text-sm sm:text-base text-gray-900 dark:text-white leading-tight truncate">
                    {resolvedTitle}
                  </h2>
                  {mode === 'chat' &&
                    !targetIsBanned &&
                    (targetIsOfficial ? (
                      <OfficialBadge isOfficial size="sm" />
                    ) : (
                      <VerifiedBadge
                        isVerified={targetIsVerified}
                        badgeUrl={verifiedBadgeUrl}
                        size="sm"
                      />
                    ))}
                  {mode === 'chat' && !targetIsBanned && (
                    <CosmeticProfileBadge
                      profileBadge={targetCosmetics?.profileBadge}
                      size="xs"
                    />
                  )}
                </div>
                {mode === 'chat' && !targetIsBanned && targetIsOfficial ? (
                  <p className="text-xs font-semibold text-[#0066FF] dark:text-blue-400 truncate">
                    Resmî Hesap
                  </p>
                ) : typingText && !targetIsBanned ? (
                  <p className="text-xs text-[#0066FF] dark:text-blue-400 font-medium truncate">
                    {typingText}
                  </p>
                ) : resolvedSubtitle ? (
                  <p
                    className={`text-xs font-medium truncate ${
                      targetIsBanned
                        ? 'text-red-600 dark:text-red-400'
                        : mode === 'chat'
                          ? targetIsOnline
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-gray-500 dark:text-gray-400'
                          : 'text-[#0066FF] dark:text-blue-400'
                    }`}
                  >
                    {resolvedSubtitle}
                  </p>
                ) : null}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {mode === 'group' && targetKey && currentUserId && (
            <button
              type="button"
              onClick={() => setGroupMemoryOpen(true)}
              aria-label="Grup AI hafızası"
              title="Grup AI Hafızası"
              className="min-h-[38px] px-2.5 py-1.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Brain className="w-3.5 h-3.5 shrink-0 text-[#0066FF] dark:text-sky-400" />
              <span className="hidden sm:inline">AI Hafıza</span>
            </button>
          )}

          {onChangeChatTheme && (
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setThemeMenuOpen(true)}
                aria-label="Sohbet temasını kişiselleştir"
                aria-expanded={themeMenuOpen}
                title="Sohbet Teması"
                className={`min-h-[38px] px-2.5 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  themeMenuOpen || hasCustomChatTheme
                    ? 'border-[#0066FF]/60 bg-blue-50 dark:bg-blue-950/50 text-[#0066FF] dark:text-sky-300'
                    : 'border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
                }`}
              >
                <Palette className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Tema</span>
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Message Viewport Wrapper (keeps custom wallpaper fixed behind scrolling messages) */}
      <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
        {activeChatWallpaper && activeChatWallpaperUrl && (
          <>
            <img
              src={activeChatWallpaperUrl}
              alt=""
              aria-hidden="true"
              draggable={false}
              decoding="async"
              onError={onWallpaperLoadError}
              className="pointer-events-none absolute inset-0 z-0 w-full h-full object-cover select-none"
              style={{
                objectPosition: `${activeChatWallpaper.settings.posX}% ${activeChatWallpaper.settings.posY}%`,
                transform:
                  activeChatWallpaper.settings.zoom !== 1
                    ? `scale(${activeChatWallpaper.settings.zoom})`
                    : undefined,
                transformOrigin: `${activeChatWallpaper.settings.posX}% ${activeChatWallpaper.settings.posY}%`,
              }}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-0"
              style={{
                backgroundColor: `rgba(6, 12, 24, ${activeChatWallpaper.settings.dim / 100})`,
              }}
            />
          </>
        )}

      {/* Scrollable Message Viewport */}
      <div
        ref={scrollViewportRef}
        onScroll={() => {
          cancelLongPress();
          if (
            messageMenuState &&
            messageMenuState.trigger !== 'longpress' &&
            Date.now() - messageMenuState.openedAt > 200
          ) {
            closeMessageMenu();
          }
        }}
        className="relative z-10 flex-1 min-h-0 overflow-y-auto overflow-x-hidden talko-scroll px-3 sm:px-5 py-4 flex flex-col"
      >
        {copiedNotice && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-24 left-1/2 -translate-x-1/2 z-40 px-3.5 py-2 rounded-full bg-gray-900/90 dark:bg-gray-800/95 text-white text-xs font-medium shadow-lg pointer-events-none"
          >
            Mesaj kopyalandı
          </div>
        )}

        <div className="w-full max-w-3xl mx-auto flex-1 flex flex-col gap-2.5 min-w-0">
          {messagesLoading ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-2 py-8 text-gray-500 dark:text-gray-400">
              <Loader2 className="w-5 h-5 animate-spin text-[#0066FF] dark:text-blue-400" />
              <span className="text-xs">Mesajlar yükleniyor...</span>
            </div>
          ) : messagesError ? (
            <div className="rounded-2xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-3.5 flex items-start gap-2.5 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{messagesError}</span>
            </div>
          ) : (
            <>
              {hasMoreMessages && onLoadOlderMessages && messages.length > 0 && (
                <div className="flex justify-center pb-1">
                  <button
                    type="button"
                    disabled={loadingOlderMessages}
                    onClick={() => {
                      const viewport = scrollViewportRef.current;
                      if (viewport) {
                        pendingPrependAdjustRef.current = {
                          prevScrollHeight: viewport.scrollHeight,
                          prevScrollTop: viewport.scrollTop,
                        };
                      }
                      void onLoadOlderMessages();
                    }}
                    className="min-h-[34px] px-3.5 py-1.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700/70 text-xs font-medium text-[#0066FF] dark:text-blue-400 inline-flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {loadingOlderMessages && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    )}
                    <span>
                      {loadingOlderMessages
                        ? 'Eski mesajlar yükleniyor...'
                        : 'Daha eski mesajları yükle'}
                    </span>
                  </button>
                </div>
              )}

              {messages.length === 0 ? (
                <div className="flex-1 flex items-center justify-center py-8">
                  <p className="text-sm text-gray-400 dark:text-gray-500 text-center max-w-xs">
                    {isOfficialReadOnly
                      ? 'Talko resmî hesabından henüz bir mesaj yok.'
                      : 'Sohbet başlatmak için aşağıdan mesaj yazın veya fotoğraf gönderin.'}
                  </p>
                </div>
              ) : (
                <div className="flex flex-col min-w-0">
              {messages.map((msg, index) => {
                const dateSeparatorLabel = dateSeparatorLabels[index] ?? null;
                const {
                  isSystemMessage,
                  isAiMessage,
                  isOutgoing,
                  isDeleted,
                  groupSender,
                  canOpenMenu: canOpenMessageMenu,
                } = getMessagePermissions(msg);

                if (isSystemMessage) {
                  const pill = getSystemPillAppearance(msg);
                  return (
                    <React.Fragment key={msg.id}>
                      {dateSeparatorLabel && (
                        <div
                          role="separator"
                          aria-label={dateSeparatorLabel}
                          className={`flex justify-center w-full px-2 ${
                            index === 0 ? 'mt-0.5 mb-2.5' : 'mt-3.5 mb-2.5'
                          }`}
                        >
                          <span className="inline-flex items-center px-3 py-1 rounded-full text-[11px] font-medium tracking-[0.01em] bg-white/85 dark:bg-[#131F33]/90 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700/70 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-none select-none">
                            {dateSeparatorLabel}
                          </span>
                        </div>
                      )}
                      <div
                        role="status"
                        className={`flex justify-center w-full px-2 ${
                          index === 0 || dateSeparatorLabel
                            ? 'my-1.5'
                            : 'mt-2.5 mb-1'
                        }`}
                      >
                        <div
                          className={`inline-flex items-center justify-center gap-1.5 max-w-[92%] sm:max-w-[82%] px-3.5 py-1.5 rounded-full border text-[11.5px] sm:text-xs font-medium leading-snug text-center shadow-[0_1px_2px_rgba(15,23,42,0.05)] dark:shadow-none select-none break-words [overflow-wrap:anywhere] ${pill.pillClass}`}
                        >
                          {pill.icon === 'removed' && (
                            <UserMinus
                              className="w-3.5 h-3.5 shrink-0 opacity-90"
                              aria-hidden="true"
                            />
                          )}
                          {pill.icon === 'promoted' && (
                            <ShieldCheck
                              className="w-3.5 h-3.5 shrink-0 opacity-90"
                              aria-hidden="true"
                            />
                          )}
                          {pill.icon === 'demoted' && (
                            <ShieldOff
                              className="w-3.5 h-3.5 shrink-0 opacity-90"
                              aria-hidden="true"
                            />
                          )}
                          {pill.icon === 'joined' && (
                            <UserPlus
                              className="w-3.5 h-3.5 shrink-0 opacity-85"
                              aria-hidden="true"
                            />
                          )}
                          {pill.icon === 'left' && (
                            <LogOut
                              className="w-3.5 h-3.5 shrink-0 opacity-85"
                              aria-hidden="true"
                            />
                          )}
                          <span>{msg.body}</span>
                        </div>
                      </div>
                    </React.Fragment>
                  );
                }
                const prevMsg = index > 0 ? messages[index - 1] : undefined;
                const nextMsg =
                  index < messages.length - 1 ? messages[index + 1] : undefined;
                const isFirstInCluster = !isSameMessageCluster(prevMsg, msg);
                const isLastInCluster = !isSameMessageCluster(msg, nextMsg);
                const clusterCorners = getClusterCornerClasses(
                  isOutgoing,
                  isFirstInCluster,
                  isLastInCluster
                );
                const isFailed =
                  isOutgoing && !isDeleted && msg.status === 'failed';
                const isSendingPending =
                  isOutgoing &&
                  !isDeleted &&
                  !isFailed &&
                  (msg.status === 'sending' || msg.id.startsWith('temp-'));
                const isEdited = Boolean(msg.editedAt) && !isDeleted;
                const pollId = !isDeleted
                  ? extractPollIdFromMetadata(msg.aiMetadata)
                  : null;
                const aiAction =
                  !isDeleted && isAiMessage
                    ? extractActionFromMetadata(msg.aiMetadata)
                    : null;
                const isGiftOrRewardMessage =
                  !isDeleted &&
                  Boolean(msg.giftDeliveryId || msg.rewardShareId);
                const isVoiceMessage =
                  !isDeleted &&
                  !isAiMessage &&
                  !pollId &&
                  !isGiftOrRewardMessage &&
                  msg.messageType === 'voice';
                const isImageMessage =
                  !isDeleted &&
                  !isAiMessage &&
                  !pollId &&
                  !isGiftOrRewardMessage &&
                  !isVoiceMessage &&
                  (msg.messageType === 'image' ||
                    Boolean(msg.mediaPath) ||
                    Boolean(msg.mediaUrl));
                const hasCaption =
                  !isDeleted &&
                  !isAiMessage &&
                  !pollId &&
                  !isGiftOrRewardMessage &&
                  !isVoiceMessage &&
                  Boolean(msg.body && msg.body.trim());
                const showGroupSenderColumn = mode === 'group' && !isOutgoing;
                const showGroupSenderName =
                  showGroupSenderColumn && !isAiMessage && isFirstInCluster;
                const showGroupAvatar =
                  showGroupSenderColumn && (isAiMessage || isLastInCluster);
                const senderLabel = isAiMessage
                  ? 'Talko Spark'
                  : groupSender?.displayName ||
                    (groupSender?.username ? `@${groupSender.username}` : 'Grup Üyesi');
                const isMenuOpen = messageMenuState?.messageId === msg.id;

                const hoverMenuButton = canOpenMessageMenu ? (
                  <div
                    className={`hidden sm:flex self-center shrink-0 transition-opacity ${
                      isMenuOpen
                        ? 'opacity-100'
                        : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isMenuOpen) {
                          closeMessageMenu();
                          return;
                        }
                        const rect = e.currentTarget.getBoundingClientRect();
                        openMessageMenu(
                          msg.id,
                          isOutgoing ? rect.left : rect.right,
                          rect.bottom + 6,
                          'button'
                        );
                      }}
                      aria-label="Mesaj seçenekleri"
                      aria-expanded={isMenuOpen}
                      aria-haspopup="menu"
                      className={`min-w-[32px] min-h-[32px] rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                        isMenuOpen
                          ? 'bg-slate-200 dark:bg-slate-700 text-gray-800 dark:text-white'
                          : 'text-slate-400 hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                      }`}
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>
                  </div>
                ) : null;

                return (
                  <React.Fragment key={msg.id}>
                    {dateSeparatorLabel && (
                      <div
                        role="separator"
                        aria-label={dateSeparatorLabel}
                        className={`flex justify-center w-full px-2 ${
                          index === 0 ? 'mt-0.5 mb-2.5' : 'mt-3.5 mb-2.5'
                        }`}
                      >
                        <span className="inline-flex items-center px-3 py-1 rounded-full text-[11px] font-medium tracking-[0.01em] bg-white/85 dark:bg-[#131F33]/90 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700/70 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-none select-none">
                          {dateSeparatorLabel}
                        </span>
                      </div>
                    )}
                    <div
                      className={`group flex w-full min-w-0 items-end gap-2 ${
                        index === 0 || dateSeparatorLabel
                          ? ''
                          : isFirstInCluster
                            ? 'mt-3'
                            : 'mt-1'
                      } ${isOutgoing ? 'justify-end' : 'justify-start'}`}
                    >
                    {showGroupSenderColumn &&
                      (showGroupAvatar ? (
                        isAiMessage ? (
                          <TalkoAiAvatar size="xs" className="mb-0.5" />
                        ) : (
                        <button
                          type="button"
                          disabled={!groupSender || !onOpenMemberProfile}
                          onClick={() => {
                            if (groupSender && onOpenMemberProfile) {
                              onOpenMemberProfile(groupSender);
                            }
                          }}
                          aria-label={
                            groupSender
                              ? `${senderLabel} profil kartını aç`
                              : senderLabel
                          }
                          className={`rounded-full shrink-0 mb-0.5 ${
                            groupSender && onOpenMemberProfile
                              ? 'cursor-pointer hover:ring-2 hover:ring-[#0066FF]/50'
                              : 'cursor-default'
                          }`}
                        >
                          <CosmeticAvatarFrame
                            size="xs"
                            avatarFrame={groupSender?.equippedAvatarFrame}
                            avatarEffect={groupSender?.equippedAvatarEffect}
                            innerClassName="bg-blue-100 dark:bg-blue-900/30 text-[#0066FF] dark:text-blue-400"
                          >
                            <UserAvatar
                              src={groupSender?.avatarUrl}
                              alt={senderLabel}
                              userId={groupSender?.id ?? null}
                              iconClassName="w-3.5 h-3.5"
                            />
                          </CosmeticAvatarFrame>
                        </button>
                        )
                      ) : (
                        <div className="w-7 shrink-0" aria-hidden="true" />
                      ))}

                    {isOutgoing && hoverMenuButton}

                    <div
                      className={`flex flex-col min-w-0 ${
                        isGiftOrRewardMessage
                          ? 'max-w-[88%] sm:max-w-[78%] md:max-w-[68%]'
                          : 'max-w-[82%] sm:max-w-[74%] md:max-w-[65%]'
                      } ${isOutgoing ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          if (!canOpenMessageMenu) return;

                          const now = Date.now();
                          const isTouchContext =
                            touchOriginRef.current?.messageId === msg.id ||
                            now - lastTouchActivityAtRef.current < 700;

                          if (isTouchContext) {
                            if (messageMenuState?.messageId !== msg.id) {
                              const rect = e.currentTarget.getBoundingClientRect();
                              suppressNextClickUntilRef.current = now + 450;
                              openMessageMenu(
                                msg.id,
                                e.clientX || rect.left + rect.width / 2,
                                e.clientY || rect.top + rect.height / 2,
                                'longpress'
                              );
                            }
                            return;
                          }

                          const rect = e.currentTarget.getBoundingClientRect();
                          openMessageMenu(
                            msg.id,
                            e.clientX || rect.left + rect.width / 2,
                            e.clientY || rect.top + rect.height / 2,
                            'context'
                          );
                        }}
                        onTouchStart={(e) => {
                          if (!canOpenMessageMenu || e.touches.length !== 1) {
                            cancelLongPress();
                            return;
                          }
                          const touch = e.touches[0];
                          const startX = touch.clientX;
                          const startY = touch.clientY;
                          lastTouchActivityAtRef.current = Date.now();
                          cancelLongPress();
                          touchOriginRef.current = {
                            x: startX,
                            y: startY,
                            messageId: msg.id,
                          };
                          longPressTimerRef.current = window.setTimeout(() => {
                            longPressTimerRef.current = null;
                            touchOriginRef.current = null;
                            lastTouchActivityAtRef.current = Date.now();
                            suppressNextClickUntilRef.current = Date.now() + 450;
                            openMessageMenu(msg.id, startX, startY, 'longpress');
                          }, 450);
                        }}
                        onTouchMove={(e) => {
                          lastTouchActivityAtRef.current = Date.now();
                          if (!touchOriginRef.current || e.touches.length !== 1) {
                            cancelLongPress();
                            return;
                          }
                          const touch = e.touches[0];
                          const dx = touch.clientX - touchOriginRef.current.x;
                          const dy = touch.clientY - touchOriginRef.current.y;
                          if (Math.hypot(dx, dy) > 10) {
                            cancelLongPress();
                          }
                        }}
                        onTouchEnd={() => {
                          lastTouchActivityAtRef.current = Date.now();
                          cancelLongPress();
                        }}
                        onTouchCancel={() => {
                          lastTouchActivityAtRef.current = Date.now();
                          cancelLongPress();
                        }}
                        onClickCapture={(e) => {
                          if (Date.now() < suppressNextClickUntilRef.current) {
                            e.preventDefault();
                            e.stopPropagation();
                          }
                        }}
                        className={`talko-message-surface max-w-full min-w-0 transition-all duration-200 ${clusterCorners} ${
                          isMenuOpen ? 'scale-[0.985]' : ''
                        } ${
                          isImageMessage
                            ? 'p-1.5'
                            : isVoiceMessage
                              ? 'px-3 py-2.5'
                              : isGiftOrRewardMessage
                                ? 'p-3'
                                : 'px-3.5 py-2.5 min-w-[74px]'
                        } ${
                          isDeleted
                            ? isOutgoing
                              ? activeChatThemeOption.outgoingDeletedClass
                              : 'bg-white/85 dark:bg-[#162236]/85 text-slate-500 dark:text-slate-400 border border-dashed border-slate-300 dark:border-slate-700 shadow-xs'
                            : isFailed
                              ? 'bg-red-600 dark:bg-red-700 text-white border border-red-400/50 dark:border-red-500/50 shadow-sm'
                              : isAiMessage
                                ? 'bg-white dark:bg-[#132033] text-gray-900 dark:text-slate-100 border border-blue-200/80 dark:border-blue-900/60 shadow-2xs overflow-x-hidden [overflow-wrap:anywhere]'
                                : isOutgoing
                                  ? `${activeChatThemeOption.outgoingBubbleClass} ${activeChatThemeOption.outgoingLinkClass}`
                                  : `${activeChatThemeOption.incomingBubbleClass} ${activeChatThemeOption.incomingLinkClass}`
                        }`}
                      >
                        {showGroupSenderName && (
                          <div
                            className={`flex items-center gap-1 text-[11px] font-semibold mb-1 min-w-0 ${
                              activeChatThemeOption.accentTextClass
                            } ${isImageMessage ? 'px-1.5 pt-0.5' : ''}`}
                          >
                            <span className="truncate">{senderLabel}</span>
                            {groupSender?.isOfficial ? (
                              <OfficialBadge isOfficial size="xs" />
                            ) : (
                              <VerifiedBadge
                                isVerified={groupSender?.isVerified}
                                badgeUrl={verifiedBadgeUrl}
                                size="xs"
                              />
                            )}
                            <CosmeticProfileBadge
                              profileBadge={groupSender?.equippedProfileBadge}
                              size="xs"
                            />
                          </div>
                        )}

                        {isDeleted ? (
                          <div className="flex items-center gap-1.5 text-[14px] italic leading-relaxed">
                            <Ban className="w-3.5 h-3.5 shrink-0 opacity-80" />
                            <span>Bu mesaj silindi</span>
                          </div>
                        ) : pollId ? (
                          <TalkoAiPollCard
                            pollId={pollId}
                            currentUserId={currentUserId}
                          />
                        ) : isAiMessage ? (
                          <div className="space-y-1.5 min-w-0 max-w-full overflow-x-hidden [overflow-wrap:anywhere]">
                            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#0066FF] dark:text-sky-300">
                              <span>Talko Spark</span>
                              <span className="text-gray-400 dark:text-slate-500">·</span>
                              <span className="font-normal text-gray-500 dark:text-slate-400">
                                Resmî Asistan
                              </span>
                            </div>
                            <TalkoMarkdown content={msg.body} tone="incoming" />
                            {aiAction && currentUserId && (
                              <TalkoAiActionCard
                                action={aiAction}
                                currentUserId={currentUserId}
                                activeGroupId={mode === 'group' ? targetKey : null}
                                availableGroups={availableGroups}
                                onProfileBioApplied={onProfileBioApplied}
                              />
                            )}
                          </div>
                        ) : isGiftOrRewardMessage ? (
                          <SnowSurpriseGiftCard
                            msg={msg}
                            currentUserId={currentUserId}
                            otherDisplayName={
                              mode === 'chat'
                                ? resolvedTitle
                                : (groupSender?.displayName || senderLabel)
                            }
                            onOpenOfficialGift={onOpenOfficialGift}
                          />
                        ) : isVoiceMessage ? (
                          <VoiceMessageBubble
                            msg={msg}
                            currentUserId={currentUserId}
                            isOutgoing={isOutgoing}
                            themeOption={activeChatThemeOption}
                          />
                        ) : (
                          <>
                            {isImageMessage && (
                              <ChatImageBubbleContent
                                msg={msg}
                                isOutgoing={isOutgoing}
                                onOpenLightbox={setLightboxImage}
                                onImageSettled={handleImageSettled}
                              />
                            )}

                            {hasCaption &&
                              (msg.isAnnouncement ? (
                                <FormattedAnnouncementText
                                  text={msg.body}
                                  className={isImageMessage ? 'px-2 pt-2' : ''}
                                />
                              ) : (
                                <MentionText
                                  text={msg.body}
                                  isOutgoing={isOutgoing}
                                  className={isImageMessage ? 'px-2 pt-2' : ''}
                                />
                              ))}

                            {msg.isAnnouncement &&
                              msg.festivalEventId &&
                              onOpenWinterFestival && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenWinterFestival(msg.festivalEventId);
                                  }}
                                  className="mt-2.5 w-full rounded-xl border border-sky-300/80 dark:border-sky-700/70 bg-gradient-to-r from-sky-50 via-blue-50 to-indigo-50 dark:from-sky-950/65 dark:via-blue-950/60 dark:to-indigo-950/55 hover:brightness-98 p-2.5 flex items-center justify-between gap-2.5 text-left transition-all cursor-pointer shadow-2xs"
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <div className="w-9 h-9 rounded-lg bg-[#0066FF] text-white flex items-center justify-center shrink-0 shadow-xs">
                                      <Snowflake className="w-4 h-4" />
                                    </div>
                                    <div className="min-w-0">
                                      <p className="text-xs font-bold text-gray-900 dark:text-white truncate">
                                        ❄️ Kar Festivali Başladı!
                                      </p>
                                      <p className="text-[11px] font-semibold text-[#0066FF] dark:text-sky-300 truncate">
                                        Etkinlik ekranını aç ve katıl →
                                      </p>
                                    </div>
                                  </div>
                                </button>
                              )}
                          </>
                        )}

                        <div
                          className={`mt-1 flex items-center justify-end gap-1.5 text-[10.5px] leading-none tabular-nums select-none ${
                            isImageMessage
                              ? hasCaption
                                ? 'px-2 pb-1 pt-0.5'
                                : 'px-1.5 pt-1 pb-0.5'
                              : ''
                          } ${
                            isFailed
                              ? 'text-red-100'
                              : isOutgoing
                                ? activeChatThemeOption.outgoingMetaClass
                                : activeChatThemeOption.incomingMetaClass
                          }`}
                        >
                          {isEdited && (
                            <span className="italic opacity-85">Düzenlendi</span>
                          )}
                          <span>{msg.timestamp}</span>
                          {isSendingPending && (
                            <Clock
                              className="w-3 h-3 shrink-0 opacity-85"
                              aria-label="Gönderiliyor"
                            />
                          )}
                          {isFailed && (
                            <AlertCircle
                              className="w-3 h-3 shrink-0 text-red-100"
                              aria-label="Gönderilemedi"
                            />
                          )}
                          {isOutgoing &&
                            !isDeleted &&
                            !isSendingPending &&
                            !isFailed &&
                            (() => {
                              const msgMs = msg.createdAt
                                ? new Date(msg.createdAt).getTime()
                                : Number.NaN;
                              const hasValidTime = !Number.isNaN(msgMs);

                              const readCount = hasValidTime
                                ? otherParticipantReceipts.filter((r) => {
                                    if (!r.lastReadAt) return false;
                                    const ms = new Date(r.lastReadAt).getTime();
                                    return !Number.isNaN(ms) && ms >= msgMs;
                                  }).length
                                : 0;

                              const deliveredCount = hasValidTime
                                ? otherParticipantReceipts.filter((r) => {
                                    if (!r.lastDeliveredAt) return false;
                                    const ms = new Date(
                                      r.lastDeliveredAt
                                    ).getTime();
                                    return !Number.isNaN(ms) && ms >= msgMs;
                                  }).length
                                : 0;

                              if (readCount > 0) {
                                if (mode === 'group') {
                                  return (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setReadersModalMessageId(msg.id)
                                      }
                                      aria-label={`${readCount} kişi okudu, listeyi aç`}
                                      title={`${readCount} kişi okudu`}
                                      className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 transition-colors cursor-pointer ${activeChatThemeOption.outgoingReadPillClass}`}
                                    >
                                      <CheckCheck className="w-3.5 h-3.5 shrink-0" />
                                      <span className="text-[10px] font-semibold leading-none">
                                        {readCount}
                                      </span>
                                    </button>
                                  );
                                }

                                return (
                                  <span
                                    aria-label="Okundu"
                                    title="Okundu"
                                    className={`inline-flex items-center ${activeChatThemeOption.outgoingReadTickClass}`}
                                  >
                                    <CheckCheck className="w-3.5 h-3.5 shrink-0" />
                                  </span>
                                );
                              }

                              if (deliveredCount > 0) {
                                return (
                                  <span
                                    aria-label="Teslim edildi"
                                    title="Teslim edildi"
                                    className={`inline-flex items-center ${activeChatThemeOption.outgoingTickClass}`}
                                  >
                                    <CheckCheck className="w-3.5 h-3.5 shrink-0" />
                                  </span>
                                );
                              }

                              return (
                                <span
                                  aria-label="Gönderildi"
                                  title="Gönderildi"
                                  className={`inline-flex items-center ${activeChatThemeOption.outgoingTickClass}`}
                                >
                                  <Check className="w-3.5 h-3.5 shrink-0" />
                                </span>
                              );
                            })()}
                        </div>
                      </div>

                      {isFailed && (onRetryFailedMessage || onDismissFailedMessage) && (
                        <div className="mt-1 flex items-center justify-end gap-2 text-[11px]">
                          <span className="text-red-600 dark:text-red-400 font-medium">
                            Gönderilemedi
                          </span>
                          {onRetryFailedMessage && (
                            <button
                              type="button"
                              disabled={sending || isComposerBlocked}
                              onClick={() => void onRetryFailedMessage(msg)}
                              className="inline-flex items-center gap-1 font-semibold text-[#0066FF] dark:text-blue-400 hover:underline cursor-pointer disabled:opacity-50"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Tekrar dene</span>
                            </button>
                          )}
                          {onDismissFailedMessage && (
                            <button
                              type="button"
                              onClick={() => onDismissFailedMessage(msg.id)}
                              className="font-medium text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 cursor-pointer"
                            >
                              Kaldır
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                      {!isOutgoing && hoverMenuButton}
                    </div>
                  </React.Fragment>
                );
              })}
                </div>
              )}

              {visibleTypingUsers.length > 0 && (
                <div
                  role="status"
                  aria-live="polite"
                  aria-label={typingText || 'Yazıyor'}
                  className="flex w-full min-w-0 items-end gap-2 justify-start mt-1"
                >
                  {mode === 'group' && (
                    <div className="flex items-center -space-x-2 shrink-0 mb-0.5">
                      {visibleTypingUsers.slice(0, 3).map((typer) => {
                        const participant = participantsById?.[typer.id];
                        return (
                          <div
                            key={typer.id}
                            className="w-7 h-7 rounded-full bg-blue-100 dark:bg-blue-900/30 text-[#0066FF] dark:text-blue-400 flex items-center justify-center shrink-0 overflow-hidden ring-2 ring-[#EFF4FB] dark:ring-[#0B1322]"
                          >
                            <UserAvatar
                              src={participant?.avatarUrl}
                              alt={typer.displayName}
                              userId={typer.id}
                              iconClassName="w-3.5 h-3.5"
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {isMuseDmTyping && (
                    <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl overflow-hidden shrink-0 shadow-sm bg-black">
                      <MuseAnimatedAvatar
                        variant="typing"
                        alt={`${resolvedTitle} yazıyor`}
                        frameStyle="card"
                      />
                    </div>
                  )}

                  <div
                    className={`max-w-[82%] sm:max-w-[74%] md:max-w-[65%] min-w-0 rounded-[22px] rounded-bl-[6px] px-3.5 py-2.5 transition-colors ${activeChatThemeOption.incomingBubbleClass}`}
                  >
                    {mode === 'group' && groupTypingLabel && (
                      <p
                        className={`text-[11px] font-semibold leading-snug mb-1.5 break-words [overflow-wrap:anywhere] ${activeChatThemeOption.accentTextClass}`}
                      >
                        {groupTypingLabel}
                      </p>
                    )}

                    <div
                      aria-hidden="true"
                      className="inline-flex items-center gap-1.5 py-0.5"
                    >
                      <span
                        className={`w-2 h-2 rounded-full talko-typing-dot talko-typing-dot-1 ${activeChatThemeOption.typingDotClass}`}
                      />
                      <span
                        className={`w-2 h-2 rounded-full talko-typing-dot talko-typing-dot-2 ${activeChatThemeOption.typingDotClass}`}
                      />
                      <span
                        className={`w-2 h-2 rounded-full talko-typing-dot talko-typing-dot-3 ${activeChatThemeOption.typingDotClass}`}
                      />
                    </div>
                  </div>
                </div>
              )}

              {mode === 'group' && groupAiStream && (
                <GroupAiTypingBubble stream={groupAiStream} />
              )}

              <div ref={scrollEndRef} />
            </>
          )}
        </div>
      </div>
      </div>

      {/* Classic Talko Auto-Expanding Composer with Emoji & Media Picker */}
      <footer className="shrink-0 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-white dark:bg-gray-900 border-t border-gray-200 dark:border-gray-800 transition-colors">
        {targetIsBanned && (
          <div
            role="status"
            className="w-full max-w-3xl mx-auto mb-2.5 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/35 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-red-900 dark:text-red-200"
          >
            <Ban className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
            <div className="min-w-0 space-y-0.5">
              <p className="font-semibold">
                Bu hesap banlandığı için mesaj gönderemezsiniz.
              </p>
              <p className="text-[11px] text-red-800/90 dark:text-red-300/90">
                Eski mesaj geçmişi korunmaktadır; ancak ban kaldırılana kadar bu
                sohbete yeni mesaj gönderilemez.
              </p>
            </div>
          </div>
        )}

        {activeMute && (
          <div
            role="status"
            className="w-full max-w-3xl mx-auto mb-2.5 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/35 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200"
          >
            <VolumeX className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <div className="min-w-0 space-y-0.5">
              <p className="font-semibold">
                Hesabınız geçici olarak susturuldu. Mesaj gönderemezsiniz.
              </p>
              <p className="text-[11px] text-amber-800/90 dark:text-amber-300/90 break-words">
                Neden: {activeMute.reason} •{' '}
                {activeMute.isPermanent
                  ? 'Süre: Süresiz'
                  : `Bitiş: ${formatModerationDateTime(activeMute.expiresAt)}`}
              </p>
            </div>
          </div>
        )}

        {localActionSuccess && (
          <div
            role="status"
            className="w-full max-w-3xl mx-auto mb-2.5 rounded-xl border border-blue-200 dark:border-blue-900/50 bg-blue-50 dark:bg-blue-950/30 px-3 py-2 flex items-center justify-between gap-2 text-xs text-[#0066FF] dark:text-blue-300"
          >
            <span>{localActionSuccess}</span>
            <button
              type="button"
              onClick={() => setLocalActionSuccess(null)}
              aria-label="Bildirimi kapat"
              className="text-blue-500 hover:text-blue-700 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {combinedError && (
          <div
            role="alert"
            className="w-full max-w-3xl mx-auto mb-2.5 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 px-3 py-2 flex items-start justify-between gap-2 text-xs text-red-700 dark:text-red-300"
          >
            <div className="flex items-start gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-words">{combinedError}</span>
            </div>
            {(localActionError || localMediaError) && (
              <button
                type="button"
                onClick={() => {
                  setLocalActionError(null);
                  setLocalMediaError(null);
                }}
                aria-label="Hatayı kapat"
                className="text-red-500 hover:text-red-700 dark:hover:text-red-200 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Active Message Edit Banner */}
        {editingMessage && (
          <div className="w-full max-w-3xl mx-auto mb-2.5 rounded-2xl border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 px-3 py-2 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-[#0066FF]/15 text-[#0066FF] dark:text-blue-400 flex items-center justify-center shrink-0">
                <Pencil className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#0066FF] dark:text-blue-300">
                  {editingMessage.isImage
                    ? 'Fotoğraf açıklaması düzenleniyor'
                    : 'Mesaj düzenleniyor'}
                </p>
                <p
                  dir="auto"
                  className="text-xs text-gray-600 dark:text-gray-300 truncate"
                >
                  {editingMessage.originalBody || 'Açıklama ekle'}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={savingEdit}
              onClick={handleCancelEdit}
              aria-label="Düzenlemeyi iptal et"
              className="min-w-[32px] min-h-[32px] rounded-full flex items-center justify-center text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200 hover:bg-blue-100/70 dark:hover:bg-blue-900/40 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Pre-send Image Preview Panel */}
        {pendingImage && (
          <div className="w-full max-w-3xl mx-auto mb-2.5 rounded-2xl border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 p-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <img
                src={pendingImage.previewUrl}
                alt="Seçilen görsel önizlemesi"
                className="w-16 h-16 rounded-xl object-cover shrink-0 border border-white dark:border-gray-800 shadow-xs"
              />
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold text-gray-900 dark:text-white truncate">
                  {pendingImage.file.name}
                </p>
                <p className="text-[11px] text-gray-500 dark:text-gray-400">
                  {formatFileSize(pendingImage.file.size)} • JPG, PNG, WEBP (Maks.{' '}
                  {MAX_IMAGE_SIZE_LABEL})
                </p>
                {uploadingImage ? (
                  <div className="mt-1.5 flex items-center gap-2 text-xs font-medium text-[#0066FF] dark:text-blue-300">
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    <span>Fotoğraf yükleniyor...</span>
                  </div>
                ) : (
                  <p className="mt-1 text-[11px] text-[#0066FF] dark:text-blue-300">
                    İsterseniz aşağıya açıklama ekleyip Gönder’e dokunun.
                  </p>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={uploadingImage}
                  onClick={clearPendingImage}
                  className="min-h-[36px] px-3 py-1.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors cursor-pointer disabled:opacity-50"
                >
                  Vazgeç
                </button>
                <button
                  type="button"
                  disabled={uploadingImage}
                  onClick={() => void handleSendPendingImage()}
                  className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {uploadingImage && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  <span>Gönder</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {isOfficialReadOnly ? (
          <div
            aria-disabled="true"
            className="relative w-full max-w-3xl mx-auto flex items-center gap-1.5 sm:gap-2 min-w-0 select-none"
          >
            <button
              type="button"
              disabled
              tabIndex={-1}
              aria-label="Emoji seç (devre dışı)"
              className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center shrink-0 text-gray-400 dark:text-gray-500 opacity-45 cursor-not-allowed pointer-events-none"
            >
              <Smile className="w-5 h-5" />
            </button>

            {onSendImage && (
              <button
                type="button"
                disabled
                tabIndex={-1}
                aria-label="Fotoğraf ekle (devre dışı)"
                className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center shrink-0 text-gray-400 dark:text-gray-500 opacity-45 cursor-not-allowed pointer-events-none"
              >
                <ImagePlus className="w-5 h-5" />
              </button>
            )}

            <div
              role="textbox"
              aria-readonly="true"
              aria-disabled="true"
              aria-label="Bu hesaba mesaj gönderilemez."
              className="flex-1 min-w-0 min-h-[44px] h-auto bg-gray-100/90 dark:bg-gray-800/80 border border-gray-200/80 dark:border-gray-700/70 rounded-2xl px-3.5 sm:px-4 py-2.5 text-[13.5px] sm:text-[15px] leading-snug text-gray-500 dark:text-gray-400 flex items-start sm:items-center gap-2 select-none pointer-events-none cursor-not-allowed"
            >
              <Lock
                className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0 text-[#0066FF]/75 dark:text-blue-400/80"
                aria-hidden="true"
              />
              <span className="min-w-0 whitespace-normal break-words">
                Bu hesaba mesaj gönderilemez.
              </span>
            </div>

            <button
              type="button"
              disabled
              tabIndex={-1}
              aria-label="Mesaj gönder (devre dışı)"
              className="min-w-[44px] min-h-[44px] p-3 bg-gray-300 dark:bg-gray-700 text-white rounded-full shrink-0 opacity-45 cursor-not-allowed pointer-events-none flex items-center justify-center"
            >
              <SendHorizontal className="w-5 h-5" />
            </button>
          </div>
        ) : voiceRecorder.state.phase !== 'idle' && !isOfficialReadOnly ? (
          <VoiceRecorderBar
            state={voiceRecorder.state}
            onCancel={voiceRecorder.cancelAll}
            onStopToPreview={voiceRecorder.stopToPreview}
            onSendPreview={voiceRecorder.sendPreview}
          />
        ) : (
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="relative w-full max-w-3xl mx-auto flex items-end gap-1.5 sm:gap-2 min-w-0"
          >
            {/* Group @Mention Autocomplete Popover */}
            <MentionAutocomplete
              open={isMentionMenuOpen}
              items={filteredMentionCandidates}
              activeIndex={mentionActiveIndex}
              verifiedBadgeUrl={verifiedBadgeUrl}
              onActiveIndexChange={setMentionActiveIndex}
              onSelect={handleSelectMention}
            />

            {/* Emoji Picker Popover */}
            <EmojiPicker
              open={emojiOpen}
              onSelectEmoji={handleInsertEmoji}
              onClose={() => setEmojiOpen(false)}
              anchorRef={emojiButtonRef}
            />

            <button
              ref={emojiButtonRef}
              type="button"
              onClick={() => setEmojiOpen((prev) => !prev)}
              aria-label="Emoji seç"
              aria-expanded={emojiOpen}
              disabled={isComposerBlocked || uploadingImage}
              className={`min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                emojiOpen
                  ? 'bg-blue-50 dark:bg-blue-950/60 text-[#0066FF] dark:text-blue-400'
                  : 'text-gray-500 hover:text-[#0066FF] dark:text-gray-400 dark:hover:text-blue-400 hover:bg-gray-100 dark:hover:bg-gray-800'
              }`}
            >
              <Smile className="w-5 h-5" />
            </button>

            {onSendImage && !editingMessage && (
              <>
                <input
                  ref={imageInputRef}
                  type="file"
                  accept={ALLOWED_IMAGE_ACCEPT}
                  onChange={handlePickImage}
                  className="hidden"
                  aria-label="Fotoğraf seç"
                />
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  disabled={
                    isComposerBlocked || uploadingImage || sending || savingEdit
                  }
                  aria-label="Fotoğraf ekle"
                  title={`Fotoğraf gönder (En fazla ${MAX_IMAGE_SIZE_LABEL})`}
                  className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-gray-500 hover:text-[#0066FF] dark:text-gray-400 dark:hover:text-blue-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <ImagePlus className="w-5 h-5" />
                </button>
              </>
            )}

            <textarea
              ref={textareaRef}
              rows={1}
              value={draft}
              onChange={(e) => {
                const nextValue = e.target.value;
                setDraft(nextValue);
                syncMentionState(nextValue, e.target.selectionStart);
                if (!editingMessage && !isComposerBlocked) {
                  signalTyping(nextValue);
                }
              }}
              onClick={(e) => {
                syncMentionState(
                  e.currentTarget.value,
                  e.currentTarget.selectionStart
                );
              }}
              onKeyUp={(e) => {
                if (
                  e.key === 'ArrowLeft' ||
                  e.key === 'ArrowRight' ||
                  e.key === 'Home' ||
                  e.key === 'End'
                ) {
                  syncMentionState(
                    e.currentTarget.value,
                    e.currentTarget.selectionStart
                  );
                }
              }}
              onBlur={() => {
                setMentionDismissed(true);
              }}
              onKeyDown={handleKeyDown}
              aria-expanded={mode === 'group' ? isMentionMenuOpen : undefined}
              aria-autocomplete={mode === 'group' ? 'list' : undefined}
              placeholder={
                targetIsBanned
                  ? 'Bu hesap banlandığı için mesaj gönderemezsiniz.'
                  : isMuted
                    ? 'Hesabınız susturulduğu için mesaj gönderemezsiniz.'
                    : editingMessage
                      ? editingMessage.isImage
                        ? 'Fotoğraf açıklamasını düzenleyin...'
                        : 'Mesajınızı düzenleyin...'
                      : pendingImage
                        ? 'Görsele açıklama ekleyin (isteğe bağlı)...'
                        : 'Mesajınızı yazın...'
              }
              aria-label={
                editingMessage ? 'Mesajınızı düzenleyin' : 'Mesajınızı yazın'
              }
              dir="auto"
              disabled={isComposerBlocked || uploadingImage || savingEdit}
              className="flex-1 min-w-0 min-h-[44px] max-h-32 bg-gray-100 dark:bg-gray-800 border border-transparent rounded-2xl px-4 py-2.5 text-[15px] leading-relaxed text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:bg-white dark:focus:bg-gray-900 focus:ring-2 focus:ring-[#0066FF] focus:outline-none transition-all resize-none overflow-y-auto break-words [overflow-wrap:anywhere] disabled:opacity-60 disabled:cursor-not-allowed"
            />

            {editingMessage ? (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={handleCancelEdit}
                  className="min-h-[44px] px-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors cursor-pointer disabled:opacity-50"
                >
                  İptal
                </button>
                <button
                  type="submit"
                  disabled={!canSaveEdit}
                  className="min-h-[44px] px-3.5 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:bg-gray-300 dark:disabled:bg-gray-700 disabled:cursor-not-allowed"
                >
                  {savingEdit && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Kaydet</span>
                </button>
              </div>
            ) : !pendingImage && !draft.trim() && onSendVoice ? (
              <VoiceMicTriggerButton
                disabled={isComposerBlocked || sending || uploadingImage}
                onStartTap={voiceRecorder.startTapRecording}
                onStartHold={voiceRecorder.startHoldRecording}
                onHoldMove={voiceRecorder.handleHoldMove}
                onHoldEnd={voiceRecorder.handleHoldEnd}
                onHoldCancel={voiceRecorder.handleHoldCancel}
              />
            ) : (
              <button
                type="submit"
                disabled={!canSend}
                aria-label="Mesaj gönder"
                className="min-w-[44px] min-h-[44px] p-3 bg-[#0066FF] hover:bg-[#0052CC] text-white rounded-full transition-colors shrink-0 disabled:opacity-50 disabled:bg-gray-300 dark:disabled:bg-gray-700 cursor-pointer disabled:cursor-not-allowed flex items-center justify-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066FF]"
              >
                {sending || uploadingImage ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <SendHorizontal className="w-5 h-5" />
                )}
              </button>
            )}
          </form>
        )}
      </footer>

      {/* Fullscreen Lightbox Modal */}
      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Fotoğraf önizleme"
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 bg-black/88 backdrop-blur-xs flex flex-col items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            aria-label="Fotoğrafı kapat"
            className="fixed top-4 right-4 min-w-[44px] min-h-[44px] rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-6 h-6" />
          </button>

          <div
            className="max-w-4xl max-h-[90dvh] flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={lightboxImage.url}
              alt={lightboxImage.caption || 'Büyütülmüş sohbet görseli'}
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => {
                const path = lightboxImage.mediaPath;
                if (!path) return;
                void resolveChatMediaSignedUrl(path, {
                  forceRefresh: true,
                }).then((freshUrl) => {
                  if (freshUrl) {
                    setLightboxImage((prev) =>
                      prev && prev.mediaPath === path
                        ? { ...prev, url: freshUrl }
                        : prev
                    );
                  }
                });
              }}
              className="max-w-full max-h-[82dvh] w-auto h-auto object-contain rounded-2xl shadow-2xl"
            />
            {lightboxImage.caption && (
              <p
                dir="auto"
                className="text-sm text-white/95 text-center max-w-xl px-4 py-2 rounded-xl bg-black/50 break-words [overflow-wrap:anywhere]"
              >
                {lightboxImage.caption}
              </p>
            )}
          </div>
        </div>
      )}
      {/* Group Message Readers Modal */}
      <MessageReadersModal
        open={activeReadersModalData.open}
        readers={activeReadersModalData.readers}
        totalOtherMembers={otherParticipantReceipts.length}
        onlineUserIds={onlineUserIds}
        verifiedBadgeUrl={verifiedBadgeUrl}
        onClose={() => setReadersModalMessageId(null)}
        onSelectMember={onOpenMemberProfile}
      />

      {/* Delete for Everyone Confirmation Dialog */}
      {deleteConfirmMsg && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-message-confirm-title"
          onClick={() => {
            if (!deletingMessageId) setDeleteConfirmMsg(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3
                  id="delete-message-confirm-title"
                  className="font-display text-base font-semibold text-gray-900 dark:text-white"
                >
                  Mesaj herkesten silinsin mi?
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
                  Bu mesaj sohbetteki tüm katılımcılar için kalıcı olarak
                  kaldırılacak ve yerine “Bu mesaj silindi” görünecektir.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={Boolean(deletingMessageId)}
                onClick={() => setDeleteConfirmMsg(null)}
                className="min-h-[40px] px-4 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors cursor-pointer disabled:opacity-50"
              >
                İptal
              </button>
              <button
                type="button"
                disabled={Boolean(deletingMessageId)}
                onClick={() => void handleConfirmDelete()}
                className="min-h-[40px] px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
              >
                {deletingMessageId && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                )}
                <span>Herkesten sil</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unified Message Action Menu (Desktop Floating Context Menu + Mobile Bottom Sheet) */}
      {activeMenuContext && (
        <div
          onClick={closeMessageMenu}
          onContextMenu={(e) => {
            e.preventDefault();
            closeMessageMenu();
          }}
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px] sm:bg-transparent sm:backdrop-blur-none flex items-end justify-center p-3 sm:p-0 sm:block"
        >
          <div
            ref={actionMenuRef}
            role="menu"
            aria-label="Mesaj işlemleri"
            onClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
            className="w-full max-w-md sm:w-52 sm:max-w-none sm:fixed rounded-2xl sm:rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)] sm:pb-1 sm:py-1"
          >
            <div className="sm:hidden px-4 py-3 border-b border-gray-100 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-800/40">
              <p className="text-[11px] font-semibold text-[#0066FF] dark:text-blue-400 truncate">
                {activeMenuContext.isOutgoing
                  ? 'Sen'
                  : activeMenuContext.groupSender?.displayName ||
                    (activeMenuContext.groupSender?.username
                      ? `@${activeMenuContext.groupSender.username}`
                      : mode === 'chat'
                        ? resolvedTitle
                        : 'Grup Üyesi')}
              </p>
              <p
                dir="auto"
                className="text-xs text-gray-600 dark:text-gray-300 truncate mt-0.5"
              >
                {activeMenuContext.msg.body?.trim() || 'Fotoğraf'}
              </p>
            </div>

            <div className="divide-y divide-gray-100 dark:divide-gray-800 sm:divide-y-0">
              {activeMenuContext.canEdit && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => handleStartEdit(activeMenuContext.msg)}
                  className="w-full min-h-[48px] sm:min-h-[38px] px-4 sm:px-3 py-2.5 sm:py-2 text-left text-sm sm:text-xs font-medium text-gray-800 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-gray-800 active:bg-gray-100 dark:active:bg-gray-800 flex items-center gap-3 sm:gap-2.5 transition-colors cursor-pointer"
                >
                  <Pencil className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-[#0066FF] dark:text-blue-400 shrink-0" />
                  <span>Düzenle</span>
                </button>
              )}

              {activeMenuContext.canCopy && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() =>
                    void handleCopyMessageBody(activeMenuContext.msg.body)
                  }
                  className="w-full min-h-[48px] sm:min-h-[38px] px-4 sm:px-3 py-2.5 sm:py-2 text-left text-sm sm:text-xs font-medium text-gray-800 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-gray-800 active:bg-gray-100 dark:active:bg-gray-800 flex items-center gap-3 sm:gap-2.5 transition-colors cursor-pointer"
                >
                  <Copy className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-gray-500 dark:text-gray-400 shrink-0" />
                  <span>Kopyala</span>
                </button>
              )}

              {activeMenuContext.canViewProfile && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const sender = activeMenuContext.groupSender;
                    closeMessageMenu();
                    if (mode === 'group' && sender && onOpenMemberProfile) {
                      onOpenMemberProfile(sender);
                    } else if (mode === 'chat' && onOpenTargetProfile) {
                      onOpenTargetProfile();
                    }
                  }}
                  className="w-full min-h-[48px] sm:min-h-[38px] px-4 sm:px-3 py-2.5 sm:py-2 text-left text-sm sm:text-xs font-medium text-gray-800 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-gray-800 active:bg-gray-100 dark:active:bg-gray-800 flex items-center gap-3 sm:gap-2.5 transition-colors cursor-pointer"
                >
                  <User className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-[#0066FF] dark:text-blue-400 shrink-0" />
                  <span>Profili gör</span>
                </button>
              )}

              {activeMenuContext.canReport && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const target = activeMenuContext.msg;
                    closeMessageMenu();
                    setLocalActionError(null);
                    setLocalActionSuccess(null);
                    setReportReason('');
                    setReportTargetMsg(target);
                  }}
                  className="w-full min-h-[48px] sm:min-h-[38px] px-4 sm:px-3 py-2.5 sm:py-2 text-left text-sm sm:text-xs font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 active:bg-amber-50 dark:active:bg-amber-950/40 flex items-center gap-3 sm:gap-2.5 transition-colors cursor-pointer"
                >
                  <Flag className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
                  <span>İncelemeye gönder</span>
                </button>
              )}

              {activeMenuContext.canDelete && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const target = activeMenuContext.msg;
                    closeMessageMenu();
                    setDeleteConfirmMsg(target);
                  }}
                  className="w-full min-h-[48px] sm:min-h-[38px] px-4 sm:px-3 py-2.5 sm:py-2 text-left text-sm sm:text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 active:bg-red-50 dark:active:bg-red-950/40 flex items-center gap-3 sm:gap-2.5 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
                  <span>Herkesten sil</span>
                </button>
              )}
            </div>

            <div className="sm:hidden border-t border-gray-200 dark:border-gray-800">
              <button
                type="button"
                onClick={closeMessageMenu}
                className="w-full min-h-[48px] px-4 py-3 text-center text-sm font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 active:bg-gray-100 dark:active:bg-gray-800 transition-colors cursor-pointer"
              >
                İptal
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Report Message to Moderation Dialog */}
      {reportTargetMsg && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="report-message-title"
          onClick={() => {
            if (!submittingReport) setReportTargetMsg(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <Flag className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3
                  id="report-message-title"
                  className="font-display text-base font-semibold text-gray-900 dark:text-white"
                >
                  Mesajı İncelemeye Gönder
                </h3>
                <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                  Bu mesaj moderasyon ekibine inceleme talebi olarak iletilecektir.
                </p>
              </div>
            </div>

            <form
              onSubmit={(e) => void handleConfirmReport(e)}
              className="space-y-3"
            >
              <textarea
                rows={3}
                required
                maxLength={500}
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                placeholder="Bildirim nedenini yazın..."
                disabled={submittingReport}
                className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs text-gray-900 dark:text-white resize-none focus:ring-2 focus:ring-[#0066FF] outline-none"
              />

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={submittingReport}
                  onClick={() => setReportTargetMsg(null)}
                  className="min-h-[38px] px-4 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-semibold text-gray-700 dark:text-gray-200 cursor-pointer"
                >
                  İptal
                </button>
                <button
                  type="submit"
                  disabled={submittingReport || !reportReason.trim()}
                  className="min-h-[38px] px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {submittingReport && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  <span>Gönder</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {onChangeChatTheme && (
        <ChatThemeModal
          open={themeMenuOpen}
          chatTitle={resolvedTitle}
          activeChatTheme={activeChatTheme}
          activeWallpaper={activeChatWallpaper}
          activeWallpaperUrl={activeChatWallpaperUrl}
          onClose={() => setThemeMenuOpen(false)}
          onSelectColorTheme={handleSelectChatTheme}
          onSaveWallpaper={
            onSaveChatWallpaper ??
            (async () => 'Fotoğraf arka planı şu anda kullanılamıyor.')
          }
          onUpdateWallpaperSettings={
            onUpdateWallpaperSettings ??
            (async () => 'Arka plan ayarları şu anda güncellenemiyor.')
          }
          onRemoveWallpaper={
            onRemoveChatWallpaper ??
            (async () => 'Arka plan fotoğrafı şu anda kaldırılamıyor.')
          }
        />
      )}

      {mode === 'group' && targetKey && currentUserId && (
        <TalkoAiMemoryModal
          open={groupMemoryOpen}
          scope="group"
          userId={currentUserId}
          conversationId={targetKey}
          groupTitle={resolvedTitle}
          onClose={() => setGroupMemoryOpen(false)}
        />
      )}
    </div>
  );
};
