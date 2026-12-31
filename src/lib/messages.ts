import type {
  ChatMessageItem,
  ChatSummary,
  ConversationParticipantReceipt,
  MessageRecord,
  MessageType,
  ProfileRecord,
  UserDirectoryItem,
} from '../types/talko';
import { hydrateGiftAndRewardRecords } from './gifts';
import {
  AVATARS_BUCKET,
  CHAT_MEDIA_BUCKET,
  extractStorageObjectPath,
  mapStorageError,
  validateImageFile,
} from './media';
import {
  fetchGroupMemberStatuses,
  logSupabaseError,
  mapProfileToDirectoryItem,
} from './profiles';
import { supabase } from './supabase';
import { putCachedVoiceBlob, removeCachedVoiceBlob } from './voiceCache';
import {
  VOICE_MESSAGES_BUCKET,
  evictVoiceSignedUrlCache,
  mapVoiceStorageError,
  validateVoiceRecording,
} from './voiceMedia';

const LEGACY_MESSAGE_SELECT_FIELDS =
  'id, conversation_id, sender_id, body, message_type, media_path, media_url, media_mime, media_size, created_at';

const BASE_MESSAGE_SELECT_FIELDS =
  'id, conversation_id, sender_id, body, message_type, media_path, media_url, media_mime, media_size, edited_at, deleted_at, deleted_by, created_at';

const ANNOUNCEMENT_MESSAGE_SELECT_FIELDS =
  `${BASE_MESSAGE_SELECT_FIELDS}, is_announcement, announcement_id`;

const GIFT_MESSAGE_SELECT_FIELDS =
  `${ANNOUNCEMENT_MESSAGE_SELECT_FIELDS}, gift_delivery_id, reward_share_id`;

const MESSAGE_SELECT_FIELDS =
  `${GIFT_MESSAGE_SELECT_FIELDS}, festival_event_id`;

const VOICE_MESSAGE_SELECT_FIELDS =
  `${MESSAGE_SELECT_FIELDS}, media_duration_ms`;

const AI_MESSAGE_SELECT_FIELDS =
  `${VOICE_MESSAGE_SELECT_FIELDS}, is_ai_message, ai_request_id, ai_model, ai_metadata`;

const SYSTEM_MESSAGE_SELECT_FIELDS =
  `${AI_MESSAGE_SELECT_FIELDS}, system_event`;

const SIGNED_URL_TTL_SECONDS = 3600;
const SIGNED_URL_CACHE_MS = 50 * 60 * 1000;

const signedUrlCache = new Map<
  string,
  { url: string; expiresAtMs: number }
>();
const pendingSignedUrlRequests = new Map<string, Promise<string | null>>();

export function evictChatMediaSignedUrlCache(
  mediaPath?: string | null
): void {
  const trimmed = mediaPath?.trim();
  if (trimmed) {
    signedUrlCache.delete(trimmed);
  } else if (mediaPath === undefined) {
    signedUrlCache.clear();
  }
}

interface ConversationRpcRow {
  conversation_id: string;
  is_group: boolean;
  title: string | null;
  avatar_url: string | null;
  other_user_id: string | null;
  other_display_name: string | null;
  other_username: string | null;
  other_avatar_url: string | null;
  other_about: string | null;
  other_last_seen_at?: string | null;
  other_is_verified?: boolean | null;
  other_is_banned?: boolean | null;
  other_is_official?: boolean | null;
  other_account_type?: string | null;
  last_message_text: string | null;
  last_message_at: string | null;
  last_message_sender_id: string | null;
  unread_count: number | string | null;
}

export function formatMessageTime(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleTimeString('tr-TR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatChatListTime(isoDate: string | null): string | null {
  if (!isoDate) return null;
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return null;

  const now = new Date();
  const sameDay =
    parsed.getFullYear() === now.getFullYear() &&
    parsed.getMonth() === now.getMonth() &&
    parsed.getDate() === now.getDate();

  if (sameDay) {
    return formatMessageTime(isoDate);
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    parsed.getFullYear() === yesterday.getFullYear() &&
    parsed.getMonth() === yesterday.getMonth() &&
    parsed.getDate() === yesterday.getDate();

  if (isYesterday) {
    return 'Dün';
  }

  return parsed.toLocaleDateString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
  });
}

export function getLocalDateKey(isoDate?: string | null): string | null {
  if (!isoDate) return null;
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return null;
  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const day = String(parsed.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatMessageDateSeparator(
  isoDate?: string | null,
  now: Date = new Date()
): string | null {
  if (!isoDate) return null;
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime()) || Number.isNaN(now.getTime())) {
    return null;
  }

  const parsedYear = parsed.getFullYear();
  const parsedMonth = parsed.getMonth();
  const parsedDay = parsed.getDate();

  const nowYear = now.getFullYear();
  const nowMonth = now.getMonth();
  const nowDay = now.getDate();

  if (parsedYear === nowYear && parsedMonth === nowMonth && parsedDay === nowDay) {
    return 'Bugün';
  }

  const yesterday = new Date(nowYear, nowMonth, nowDay - 1);
  if (
    parsedYear === yesterday.getFullYear() &&
    parsedMonth === yesterday.getMonth() &&
    parsedDay === yesterday.getDate()
  ) {
    return 'Dün';
  }

  if (parsedYear === nowYear) {
    return parsed.toLocaleDateString('tr-TR', {
      day: 'numeric',
      month: 'long',
    });
  }

  return parsed.toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function mapMessageRecordToItem(
  record: MessageRecord,
  currentUserId: string
): ChatMessageItem {
  const isOutgoing = record.sender_id === currentUserId;
  const isDeleted = Boolean(record.deleted_at);
  const inferredType =
    record.message_type ??
    (!isDeleted && (record.media_path || record.media_url) ? 'image' : 'text');
  return {
    id: record.id,
    conversationId: record.conversation_id,
    senderId: record.sender_id,
    body: isDeleted ? '' : (record.body ?? ''),
    messageType: inferredType,
    mediaPath: isDeleted ? null : (record.media_path ?? null),
    mediaUrl: isDeleted ? null : (record.media_url ?? null),
    mediaMime: isDeleted ? null : (record.media_mime ?? null),
    mediaSize: isDeleted ? null : (record.media_size ?? null),
    mediaDurationMs: isDeleted ? null : (record.media_duration_ms ?? null),
    isAnnouncement: Boolean(record.is_announcement),
    announcementId: record.announcement_id ?? null,
    giftDeliveryId: isDeleted ? null : (record.gift_delivery_id ?? null),
    rewardShareId: isDeleted ? null : (record.reward_share_id ?? null),
    festivalEventId: record.festival_event_id ?? null,
    isAiMessage: Boolean(record.is_ai_message),
    aiRequestId: record.ai_request_id ?? null,
    aiModel: record.ai_model ?? null,
    aiMetadata: record.ai_metadata ?? null,
    systemEvent: record.system_event ?? null,
    giftDelivery: isDeleted ? null : (record.gift_delivery ?? null),
    rewardShare: isDeleted ? null : (record.reward_share ?? null),
    createdAt: record.created_at,
    editedAt: isDeleted ? null : (record.edited_at ?? null),
    deletedAt: record.deleted_at ?? null,
    deletedBy: record.deleted_by ?? null,
    timestamp: formatMessageTime(record.created_at),
    direction:
      record.is_ai_message || inferredType === 'system'
        ? 'incoming'
        : isOutgoing
          ? 'outgoing'
          : 'incoming',
    status:
      !record.is_ai_message && inferredType !== 'system' && isOutgoing
        ? 'sent'
        : undefined,
  };
}

export function mergeAndSortMessages(
  messages: ChatMessageItem[]
): ChatMessageItem[] {
  if (messages.length <= 1) return messages;

  const byId = new Map<string, ChatMessageItem>();
  for (const msg of messages) {
    const existing = byId.get(msg.id);
    if (!existing) {
      byId.set(msg.id, msg);
      continue;
    }

    const isDeleted = Boolean(msg.deletedAt || existing.deletedAt);
    byId.set(msg.id, {
      ...existing,
      ...msg,
      isAnnouncement: msg.isAnnouncement ?? existing.isAnnouncement ?? false,
      announcementId: msg.announcementId ?? existing.announcementId ?? null,
      giftDeliveryId: isDeleted
        ? null
        : (msg.giftDeliveryId ?? existing.giftDeliveryId ?? null),
      rewardShareId: isDeleted
        ? null
        : (msg.rewardShareId ?? existing.rewardShareId ?? null),
      giftDelivery: isDeleted
        ? null
        : (msg.giftDelivery ?? existing.giftDelivery ?? null),
      rewardShare: isDeleted
        ? null
        : (msg.rewardShare ?? existing.rewardShare ?? null),
      body: isDeleted ? '' : msg.body,
      mediaPath: isDeleted ? null : (msg.mediaPath || existing.mediaPath || null),
      mediaUrl: isDeleted ? null : (msg.mediaUrl || existing.mediaUrl || null),
      mediaDurationMs: isDeleted
        ? null
        : (msg.mediaDurationMs ?? existing.mediaDurationMs ?? null),
      isAiMessage: msg.isAiMessage ?? existing.isAiMessage ?? false,
      aiRequestId: msg.aiRequestId ?? existing.aiRequestId ?? null,
      aiModel: msg.aiModel ?? existing.aiModel ?? null,
      aiMetadata: msg.aiMetadata ?? existing.aiMetadata ?? null,
      systemEvent: msg.systemEvent ?? existing.systemEvent ?? null,
      editedAt: isDeleted ? null : (msg.editedAt ?? existing.editedAt ?? null),
      deletedAt: msg.deletedAt ?? existing.deletedAt ?? null,
      deletedBy: msg.deletedBy ?? existing.deletedBy ?? null,
    });
  }

  return Array.from(byId.values())
    .map((msg, index) => {
      const parsedMs = msg.createdAt ? Date.parse(msg.createdAt) : Number.NaN;
      return {
        msg,
        index,
        ms: Number.isFinite(parsedMs) ? parsedMs : Number.MAX_SAFE_INTEGER,
        isTemp:
          msg.id.startsWith('temp-') ||
          msg.status === 'sending' ||
          msg.status === 'failed',
      };
    })
    .sort((a, b) => {
      if (a.ms !== b.ms) {
        return a.ms - b.ms;
      }
      if (a.isTemp !== b.isTemp) {
        return a.isTemp ? 1 : -1;
      }
      if (!a.isTemp && !b.isTemp && a.msg.id !== b.msg.id) {
        return a.msg.id.localeCompare(b.msg.id);
      }
      return a.index - b.index;
    })
    .map((entry) => entry.msg);
}

export async function resolveChatMediaSignedUrl(
  mediaPath: string | null | undefined,
  options?: { forceRefresh?: boolean }
): Promise<string | null> {
  const path = mediaPath?.trim();
  if (!supabase || !path) return null;

  if (options?.forceRefresh) {
    signedUrlCache.delete(path);
  } else {
    const cached = signedUrlCache.get(path);
    if (cached && cached.expiresAtMs > Date.now()) {
      return cached.url;
    }
    const pending = pendingSignedUrlRequests.get(path);
    if (pending) {
      return pending;
    }
  }

  const client = supabase;
  let request: Promise<string | null> | null = null;
  request = (async () => {
    try {
      const { data, error } = await client.storage
        .from(CHAT_MEDIA_BUCKET)
        .createSignedUrl(path, SIGNED_URL_TTL_SECONDS);

      if (error) {
        logSupabaseError('resolveChatMediaSignedUrl', error);
        return null;
      }

      const signedUrl = data?.signedUrl ?? null;
      if (signedUrl) {
        signedUrlCache.set(path, {
          url: signedUrl,
          expiresAtMs: Date.now() + SIGNED_URL_CACHE_MS,
        });
      }
      return signedUrl;
    } catch (err) {
      logSupabaseError('resolveChatMediaSignedUrl exception', err);
      return null;
    } finally {
      if (pendingSignedUrlRequests.get(path) === request) {
        pendingSignedUrlRequests.delete(path);
      }
    }
  })();

  pendingSignedUrlRequests.set(path, request);
  return request;
}

async function attachSignedUrlsToRecords(
  records: MessageRecord[]
): Promise<MessageRecord[]> {
  if (!supabase || records.length === 0) return records;

  const uniquePaths = Array.from(
    new Set(
      records
        .filter((rec) => !rec.deleted_at && rec.message_type !== 'voice')
        .map((rec) => rec.media_path?.trim())
        .filter((path): path is string => Boolean(path))
    )
  );

  if (uniquePaths.length === 0) return records;

  const now = Date.now();
  const signedByPath = new Map<string, string>();
  const pathsToSign: string[] = [];

  for (const path of uniquePaths) {
    const cached = signedUrlCache.get(path);
    if (cached && cached.expiresAtMs > now) {
      signedByPath.set(path, cached.url);
    } else {
      pathsToSign.push(path);
    }
  }

  if (pathsToSign.length > 0) {
    try {
      const { data, error } = await supabase.storage
        .from(CHAT_MEDIA_BUCKET)
        .createSignedUrls(pathsToSign, SIGNED_URL_TTL_SECONDS);

      if (error) {
        logSupabaseError('createSignedUrls', error);
      } else {
        const cachedAt = Date.now() + SIGNED_URL_CACHE_MS;
        for (const item of data ?? []) {
          if (item.path && item.signedUrl) {
            signedByPath.set(item.path, item.signedUrl);
            signedUrlCache.set(item.path, {
              url: item.signedUrl,
              expiresAtMs: cachedAt,
            });
          }
        }
      }

      const missingPaths = pathsToSign.filter((path) => !signedByPath.has(path));
      if (missingPaths.length > 0) {
        await Promise.all(
          missingPaths.map(async (path) => {
            const url = await resolveChatMediaSignedUrl(path);
            if (url) {
              signedByPath.set(path, url);
            }
          })
        );
      }
    } catch (err) {
      logSupabaseError('attachSignedUrlsToRecords exception', err);
    }
  }

  return records.map((rec) => {
    if (rec.deleted_at || rec.message_type === 'voice') return rec;
    const path = rec.media_path?.trim();
    if (!path) return rec;
    const signedUrl = signedByPath.get(path);
    return signedUrl ? { ...rec, media_url: signedUrl } : rec;
  });
}

function mapSchemaOrDbError(
  error: { code?: string; message?: string },
  fallback: string
): string {
  const rawMessage = (error.message ?? '').trim();
  const msg = rawMessage.toLowerCase();
  if (
    error.code === '42P01' ||
    error.code === '42883' ||
    error.code === 'PGRST202' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the function')
  ) {
    return 'Mesajlaşma tabloları veya fonksiyonları veritabanında bulunamadı. Lütfen güncel supabase/schema.sql betiğini Supabase SQL Editor’da çalıştırın.';
  }
  if (
    error.code === '42501' ||
    msg.includes('row-level security') ||
    msg.includes('permission denied')
  ) {
    return 'Bu sohbete şu anda mesaj gönderilemez.';
  }
  if (
    msg.includes('banland') ||
    msg.includes('susturuldu') ||
    msg.includes('mesaj gönderilemez') ||
    msg.includes('silinmiş') ||
    msg.includes('silindi') ||
    msg.includes('sohbet başlatılamaz')
  ) {
    return rawMessage;
  }
  return rawMessage ? `${fallback} (${rawMessage})` : fallback;
}

export function sortChatsByLatest(chats: ChatSummary[]): ChatSummary[] {
  if (chats.length <= 1) return chats;
  return chats
    .map((chat, index) => ({
      chat,
      index,
      ts: chat.lastMessageAtIso ? Date.parse(chat.lastMessageAtIso) : Number.NaN,
    }))
    .sort((a, b) => {
      const aValid = Number.isFinite(a.ts);
      const bValid = Number.isFinite(b.ts);
      if (aValid && bValid && b.ts !== a.ts) {
        return b.ts - a.ts;
      }
      if (aValid !== bValid) {
        return bValid ? 1 : -1;
      }
      return a.index - b.index;
    })
    .map((entry) => entry.chat);
}

export async function fetchMyConversations(): Promise<{
  chats: ChatSummary[];
  error: string | null;
}> {
  if (!supabase) {
    return {
      chats: [],
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  try {
    const { data, error } = await supabase.rpc('list_my_conversations');

    if (error) {
      logSupabaseError('list_my_conversations', error);
      return {
        chats: [],
        error: mapSchemaOrDbError(error, 'Sohbet listesi yüklenemedi.'),
      };
    }

    const rows = (data as ConversationRpcRow[] | null) ?? [];
    const chats: ChatSummary[] = rows
      .filter((row) => {
        if (row.is_group) return true;
        const otherIsBanned = Boolean(row.other_is_banned);
        if (otherIsBanned) return true;
        if (!row.other_user_id) return false;
        const hasIdentity = Boolean(
          row.other_display_name?.trim() || row.other_username?.trim()
        );
        return hasIdentity;
      })
      .map((row) => {
        const otherIsBanned = !row.is_group && Boolean(row.other_is_banned);
        const otherIsOfficial =
          !row.is_group &&
          !otherIsBanned &&
          (Boolean(row.other_is_official) ||
            row.other_account_type === 'official');
        const displayName = row.is_group
          ? row.title?.trim() || 'Grup Sohbeti'
          : row.other_display_name?.trim() ||
            row.other_username?.trim() ||
            'Banlı Kullanıcı';

        return {
          id: row.conversation_id,
          isGroup: row.is_group,
          displayName,
          username: row.is_group
            ? undefined
            : (row.other_username ?? undefined),
          otherUserId: row.is_group ? null : row.other_user_id,
          otherAbout: row.is_group ? null : row.other_about,
          otherLastSeenAt:
            row.is_group || otherIsBanned
              ? null
              : (row.other_last_seen_at ?? null),
          otherIsVerified:
            row.is_group || otherIsBanned
              ? false
              : Boolean(row.other_is_verified),
          otherIsBanned,
          otherIsOfficial,
          otherAccountType: otherIsOfficial ? 'official' : 'standard',
          avatarUrl: row.is_group ? row.avatar_url : row.other_avatar_url,
          lastMessagePreview: row.last_message_text,
          lastMessageAt: formatChatListTime(row.last_message_at),
          lastMessageAtIso: row.last_message_at,
          unreadCount: Math.max(0, Number(row.unread_count ?? 0)),
        };
      });

    return { chats: sortChatsByLatest(chats), error: null };
  } catch (err) {
    logSupabaseError('list_my_conversations exception', err);
    return {
      chats: [],
      error: 'Sohbet listesi yüklenirken bağlantı hatası oluştu.',
    };
  }
}

export async function findDirectConversation(otherUserId: string): Promise<{
  conversationId: string | null;
  error: string | null;
}> {
  if (!supabase) {
    return {
      conversationId: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  try {
    const { data, error } = await supabase.rpc('find_direct_conversation', {
      p_other_user_id: otherUserId,
    });

    if (error) {
      logSupabaseError('find_direct_conversation', error);
      return {
        conversationId: null,
        error: mapSchemaOrDbError(error, 'Sohbet kontrolü yapılamadı.'),
      };
    }

    return { conversationId: (data as string | null) ?? null, error: null };
  } catch (err) {
    logSupabaseError('find_direct_conversation exception', err);
    return {
      conversationId: null,
      error: 'Sohbet bilgisi alınırken bağlantı hatası oluştu.',
    };
  }
}

export async function fetchConversationMessages(
  conversationId: string,
  currentUserId: string,
  options?: {
    limit?: number;
    beforeCreatedAt?: string;
  }
): Promise<{
  messages: ChatMessageItem[];
  hasMore: boolean;
  error: string | null;
}> {
  if (!supabase) {
    return {
      messages: [],
      hasMore: false,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  const pageSize = Math.min(Math.max(options?.limit ?? 200, 20), 500);

  try {
    const buildQuery = (fields: string) => {
      let query = supabase!
        .from('messages')
        .select(fields)
        .eq('conversation_id', conversationId);

      if (options?.beforeCreatedAt) {
        query = query.lte('created_at', options.beforeCreatedAt);
      }

      return query
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(pageSize + 1);
    };

    let rawRecords: MessageRecord[] = [];
    let primaryRes = await buildQuery(SYSTEM_MESSAGE_SELECT_FIELDS);

    if (
      primaryRes.error &&
      isMissingRpcOrColumnError(primaryRes.error, 'system_event')
    ) {
      primaryRes = await buildQuery(AI_MESSAGE_SELECT_FIELDS);
    }

    if (
      primaryRes.error &&
      (isMissingRpcOrColumnError(primaryRes.error, 'is_ai_message') ||
        isMissingRpcOrColumnError(primaryRes.error, 'ai_request_id') ||
        isMissingRpcOrColumnError(primaryRes.error, 'ai_model') ||
        isMissingRpcOrColumnError(primaryRes.error, 'ai_metadata'))
    ) {
      primaryRes = await buildQuery(VOICE_MESSAGE_SELECT_FIELDS);
    }

    if (
      primaryRes.error &&
      isMissingRpcOrColumnError(primaryRes.error, 'media_duration_ms')
    ) {
      primaryRes = await buildQuery(MESSAGE_SELECT_FIELDS);
    }

    if (primaryRes.error) {
      if (
        isMissingRpcOrColumnError(primaryRes.error, 'festival_event_id') ||
        isMissingRpcOrColumnError(primaryRes.error, 'gift_delivery_id') ||
        isMissingRpcOrColumnError(primaryRes.error, 'reward_share_id') ||
        isMissingRpcOrColumnError(primaryRes.error, 'is_announcement') ||
        isMissingRpcOrColumnError(primaryRes.error, 'announcement_id') ||
        isMissingRpcOrColumnError(primaryRes.error, 'edited_at') ||
        isMissingRpcOrColumnError(primaryRes.error, 'deleted_at')
      ) {
        const useLegacy =
          isMissingRpcOrColumnError(primaryRes.error, 'edited_at') ||
          isMissingRpcOrColumnError(primaryRes.error, 'deleted_at');
        const useBase =
          isMissingRpcOrColumnError(primaryRes.error, 'is_announcement') ||
          isMissingRpcOrColumnError(primaryRes.error, 'announcement_id');
        const useAnnouncementOnly =
          isMissingRpcOrColumnError(primaryRes.error, 'gift_delivery_id') ||
          isMissingRpcOrColumnError(primaryRes.error, 'reward_share_id');
        let fallbackRes = await buildQuery(
          useLegacy
            ? LEGACY_MESSAGE_SELECT_FIELDS
            : useBase
              ? BASE_MESSAGE_SELECT_FIELDS
              : useAnnouncementOnly
                ? ANNOUNCEMENT_MESSAGE_SELECT_FIELDS
                : GIFT_MESSAGE_SELECT_FIELDS
        );

        if (
          fallbackRes.error &&
          !useLegacy &&
          (isMissingRpcOrColumnError(fallbackRes.error, 'is_announcement') ||
            isMissingRpcOrColumnError(fallbackRes.error, 'announcement_id') ||
            isMissingRpcOrColumnError(fallbackRes.error, 'edited_at') ||
            isMissingRpcOrColumnError(fallbackRes.error, 'deleted_at'))
        ) {
          const nextUseLegacy =
            isMissingRpcOrColumnError(fallbackRes.error, 'edited_at') ||
            isMissingRpcOrColumnError(fallbackRes.error, 'deleted_at');
          fallbackRes = await buildQuery(
            nextUseLegacy
              ? LEGACY_MESSAGE_SELECT_FIELDS
              : BASE_MESSAGE_SELECT_FIELDS
          );
        }

        if (fallbackRes.error) {
          logSupabaseError('fetchConversationMessages fallback', fallbackRes.error);
          return {
            messages: [],
            hasMore: false,
            error: mapSchemaOrDbError(
              fallbackRes.error,
              'Mesaj geçmişi yüklenemedi.'
            ),
          };
        }
        rawRecords = (fallbackRes.data as unknown as MessageRecord[] | null) ?? [];
      } else {
        logSupabaseError('fetchConversationMessages', primaryRes.error);
        return {
          messages: [],
          hasMore: false,
          error: mapSchemaOrDbError(
            primaryRes.error,
            'Mesaj geçmişi yüklenemedi.'
          ),
        };
      }
    } else {
      rawRecords = (primaryRes.data as unknown as MessageRecord[] | null) ?? [];
    }

    const hasMore = rawRecords.length > pageSize;
    const boundedRecords = hasMore ? rawRecords.slice(0, pageSize) : rawRecords;
    const chronologicalRecords = [...boundedRecords].reverse();
    const withMedia = await attachSignedUrlsToRecords(chronologicalRecords);
    const hydratedRecords = await hydrateGiftAndRewardRecords(withMedia);

    return {
      messages: mergeAndSortMessages(
        hydratedRecords.map((rec) => mapMessageRecordToItem(rec, currentUserId))
      ),
      hasMore,
      error: null,
    };
  } catch (err) {
    logSupabaseError('fetchConversationMessages exception', err);
    return {
      messages: [],
      hasMore: false,
      error: 'Mesajlar yüklenirken bağlantı hatası oluştu.',
    };
  }
}

export async function sendPersistentMessage(params: {
  currentUserId: string;
  recipientId?: string | null;
  conversationId?: string | null;
  body: string;
}): Promise<{ message: MessageRecord | null; error: string | null }> {
  if (!supabase) {
    return {
      message: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  const trimmed = params.body.trim();
  if (!trimmed || trimmed.length > 4000) {
    return {
      message: null,
      error: 'Mesaj 1 ile 4000 karakter arasında olmalıdır.',
    };
  }

  try {
    if (params.conversationId) {
      const payload = {
        conversation_id: params.conversationId,
        sender_id: params.currentUserId,
        body: trimmed,
        message_type: 'text',
      };

      const primaryInsert = await supabase
        .from('messages')
        .insert(payload)
        .select(MESSAGE_SELECT_FIELDS)
        .single();

      if (primaryInsert.error) {
        if (
          isMissingRpcOrColumnError(primaryInsert.error, 'festival_event_id') ||
          isMissingRpcOrColumnError(primaryInsert.error, 'gift_delivery_id') ||
          isMissingRpcOrColumnError(primaryInsert.error, 'reward_share_id') ||
          isMissingRpcOrColumnError(primaryInsert.error, 'is_announcement') ||
          isMissingRpcOrColumnError(primaryInsert.error, 'announcement_id') ||
          isMissingRpcOrColumnError(primaryInsert.error, 'edited_at') ||
          isMissingRpcOrColumnError(primaryInsert.error, 'deleted_at')
        ) {
          const useLegacy =
            isMissingRpcOrColumnError(primaryInsert.error, 'edited_at') ||
            isMissingRpcOrColumnError(primaryInsert.error, 'deleted_at');
          const useBase =
            isMissingRpcOrColumnError(primaryInsert.error, 'is_announcement') ||
            isMissingRpcOrColumnError(primaryInsert.error, 'announcement_id');
          const useAnnouncementOnly =
            isMissingRpcOrColumnError(primaryInsert.error, 'gift_delivery_id') ||
            isMissingRpcOrColumnError(primaryInsert.error, 'reward_share_id');
          const fallbackInsert = await supabase
            .from('messages')
            .insert(payload)
            .select(
              useLegacy
                ? LEGACY_MESSAGE_SELECT_FIELDS
                : useBase
                  ? BASE_MESSAGE_SELECT_FIELDS
                  : useAnnouncementOnly
                    ? ANNOUNCEMENT_MESSAGE_SELECT_FIELDS
                    : GIFT_MESSAGE_SELECT_FIELDS
            )
            .single();

          if (fallbackInsert.error) {
            logSupabaseError('sendMessage insert fallback', fallbackInsert.error);
            return {
              message: null,
              error: mapSchemaOrDbError(fallbackInsert.error, 'Mesaj gönderilemedi.'),
            };
          }

          return {
            message: fallbackInsert.data as unknown as MessageRecord,
            error: null,
          };
        }

        logSupabaseError('sendMessage insert', primaryInsert.error);
        return {
          message: null,
          error: mapSchemaOrDbError(primaryInsert.error, 'Mesaj gönderilemedi.'),
        };
      }

      return {
        message: primaryInsert.data as unknown as MessageRecord,
        error: null,
      };
    }

    if (!params.recipientId) {
      return {
        message: null,
        error: 'Mesaj göndermek için bir alıcı seçilmelidir.',
      };
    }

    const { data, error } = await supabase.rpc('send_direct_message', {
      p_recipient_id: params.recipientId,
      p_body: trimmed,
    });

    if (error) {
      logSupabaseError('send_direct_message', error);
      return {
        message: null,
        error: mapSchemaOrDbError(error, 'Mesaj gönderilemedi.'),
      };
    }

    const record = (Array.isArray(data) ? data[0] : data) as
      | MessageRecord
      | undefined;

    if (!record?.id) {
      return {
        message: null,
        error: 'Mesaj kaydedildi ancak sunucu yanıtı doğrulanamadı.',
      };
    }

    return { message: record, error: null };
  } catch (err) {
    logSupabaseError('sendPersistentMessage exception', err);
    return {
      message: null,
      error: 'Mesaj gönderilirken bağlantı hatası oluştu.',
    };
  }
}

export async function sendDirectImageMessage(params: {
  currentUserId: string;
  recipientId?: string | null;
  conversationId?: string | null;
  file: File;
  caption?: string;
}): Promise<{ message: MessageRecord | null; error: string | null }> {
  if (!supabase) {
    return {
      message: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  const validation = validateImageFile(params.file);
  if (!validation.valid || !validation.mimeType || !validation.extension) {
    return {
      message: null,
      error: validation.error || 'Geçersiz görsel dosyası.',
    };
  }

  const trimmedCaption = (params.caption ?? '').trim();
  if (trimmedCaption.length > 4000) {
    return {
      message: null,
      error: 'Görsel açıklaması en fazla 4000 karakter olabilir.',
    };
  }

  try {
    let targetConversationId = params.conversationId ?? null;

    if (!targetConversationId) {
      if (!params.recipientId) {
        return {
          message: null,
          error: 'Görsel göndermek için bir alıcı seçilmelidir.',
        };
      }

      const { data: convData, error: convError } = await supabase.rpc(
        'get_or_create_direct_conversation',
        { p_recipient_id: params.recipientId }
      );

      if (convError || typeof convData !== 'string' || !convData) {
        logSupabaseError('get_or_create_direct_conversation', convError);
        return {
          message: null,
          error: mapSchemaOrDbError(
            convError ?? {},
            'Sohbet kanalı hazırlanamadı.'
          ),
        };
      }

      targetConversationId = convData;
    }

    const randomSuffix = Math.random().toString(36).slice(2, 8);
    const objectPath = `${targetConversationId}/${params.currentUserId}/img-${Date.now()}-${randomSuffix}.${validation.extension}`;

    const { error: uploadError } = await supabase.storage
      .from(CHAT_MEDIA_BUCKET)
      .upload(objectPath, params.file, {
        contentType: validation.mimeType,
        cacheControl: '3600',
        upsert: false,
      });

    if (uploadError) {
      logSupabaseError('sendDirectImageMessage storage', uploadError);
      return {
        message: null,
        error: mapStorageError(uploadError, 'Görsel yüklenemedi.'),
      };
    }

    // Pre-sign before DB insert so Realtime INSERT and sender state share one cached URL
    const preSignedUrl = await resolveChatMediaSignedUrl(objectPath);

    const imagePayload = {
      conversation_id: targetConversationId,
      sender_id: params.currentUserId,
      body: trimmedCaption,
      message_type: 'image',
      media_path: objectPath,
      media_mime: validation.mimeType,
      media_size: params.file.size,
    };

    let inserted: MessageRecord | null = null;
    let insertError: { code?: string; message?: string } | null = null;

    const primaryInsert = await supabase
      .from('messages')
      .insert(imagePayload)
      .select(MESSAGE_SELECT_FIELDS)
      .single();

    if (
      primaryInsert.error &&
      (isMissingRpcOrColumnError(primaryInsert.error, 'festival_event_id') ||
        isMissingRpcOrColumnError(primaryInsert.error, 'gift_delivery_id') ||
        isMissingRpcOrColumnError(primaryInsert.error, 'reward_share_id') ||
        isMissingRpcOrColumnError(primaryInsert.error, 'is_announcement') ||
        isMissingRpcOrColumnError(primaryInsert.error, 'announcement_id') ||
        isMissingRpcOrColumnError(primaryInsert.error, 'edited_at') ||
        isMissingRpcOrColumnError(primaryInsert.error, 'deleted_at'))
    ) {
      const useLegacy =
        isMissingRpcOrColumnError(primaryInsert.error, 'edited_at') ||
        isMissingRpcOrColumnError(primaryInsert.error, 'deleted_at');
      const useBase =
        isMissingRpcOrColumnError(primaryInsert.error, 'is_announcement') ||
        isMissingRpcOrColumnError(primaryInsert.error, 'announcement_id');
      const useAnnouncementOnly =
        isMissingRpcOrColumnError(primaryInsert.error, 'gift_delivery_id') ||
        isMissingRpcOrColumnError(primaryInsert.error, 'reward_share_id');
      const fallbackInsert = await supabase
        .from('messages')
        .insert(imagePayload)
        .select(
          useLegacy
            ? LEGACY_MESSAGE_SELECT_FIELDS
            : useBase
              ? BASE_MESSAGE_SELECT_FIELDS
              : useAnnouncementOnly
                ? ANNOUNCEMENT_MESSAGE_SELECT_FIELDS
                : GIFT_MESSAGE_SELECT_FIELDS
        )
        .single();

      inserted = (fallbackInsert.data as unknown as MessageRecord | null) ?? null;
      insertError = fallbackInsert.error;
    } else {
      inserted = (primaryInsert.data as unknown as MessageRecord | null) ?? null;
      insertError = primaryInsert.error;
    }

    if (insertError || !inserted) {
      logSupabaseError('sendDirectImageMessage insert', insertError);
      evictChatMediaSignedUrlCache(objectPath);
      // Rollback uploaded file so orphaned images do not linger in private bucket
      await supabase.storage.from(CHAT_MEDIA_BUCKET).remove([objectPath]);
      return {
        message: null,
        error: mapSchemaOrDbError(
          insertError ?? {},
          'Görsel mesajı veritabanına kaydedilemedi.'
        ),
      };
    }

    const record = inserted;
    const signedUrl =
      preSignedUrl || (await resolveChatMediaSignedUrl(objectPath));

    return {
      message: {
        ...record,
        media_url: signedUrl || record.media_url || null,
      },
      error: null,
    };
  } catch (err) {
    logSupabaseError('sendDirectImageMessage exception', err);
    return {
      message: null,
      error: 'Görsel gönderilirken bağlantı hatası oluştu.',
    };
  }
}

export async function sendVoiceMessage(params: {
  currentUserId: string;
  recipientId?: string | null;
  conversationId?: string | null;
  blob: Blob;
  durationMs: number;
  mimeType: string;
}): Promise<{ message: MessageRecord | null; error: string | null }> {
  if (!supabase) {
    return {
      message: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  const validation = validateVoiceRecording({
    blob: params.blob,
    durationMs: params.durationMs,
    mimeType: params.mimeType,
  });

  if (!validation.valid || !validation.baseMimeType || !validation.extension) {
    return {
      message: null,
      error: validation.error || 'Ses kaydı doğrulanamadı.',
    };
  }

  let uploadedPath: string | null = null;

  try {
    let targetConversationId = params.conversationId?.trim() || null;

    if (!targetConversationId) {
      if (!params.recipientId) {
        return {
          message: null,
          error: 'Sesli mesaj göndermek için geçerli bir alıcı seçilmelidir.',
        };
      }

      const { data: convData, error: convError } = await supabase.rpc(
        'get_or_create_direct_conversation',
        { p_recipient_id: params.recipientId }
      );

      if (convError || typeof convData !== 'string' || !convData) {
        logSupabaseError('get_or_create_direct_conversation voice', convError);
        return {
          message: null,
          error: mapSchemaOrDbError(
            convError ?? {},
            'Sohbet kanalı hazırlanamadı.'
          ),
        };
      }

      targetConversationId = convData;
    }

    const randomSuffix = Math.random().toString(36).slice(2, 8);
    const objectPath = `${targetConversationId}/${params.currentUserId}/voice-${Date.now()}-${randomSuffix}.${validation.extension}`;
    const safeDurationMs = Math.min(
      125_000,
      Math.max(1, Math.round(params.durationMs))
    );

    const { error: uploadError } = await supabase.storage
      .from(VOICE_MESSAGES_BUCKET)
      .upload(objectPath, params.blob, {
        contentType: validation.baseMimeType,
        cacheControl: '3600',
        upsert: false,
      });

    if (uploadError) {
      logSupabaseError('sendVoiceMessage storage', uploadError);
      return {
        message: null,
        error: mapVoiceStorageError(uploadError, 'Ses dosyası yüklenemedi.'),
      };
    }

    uploadedPath = objectPath;

    const voicePayload = {
      conversation_id: targetConversationId,
      sender_id: params.currentUserId,
      body: '',
      message_type: 'voice' as const,
      media_path: objectPath,
      media_url: null,
      media_mime: validation.baseMimeType,
      media_size: params.blob.size,
      media_duration_ms: safeDurationMs,
    };

    const insertRes = await supabase
      .from('messages')
      .insert(voicePayload)
      .select(VOICE_MESSAGE_SELECT_FIELDS)
      .single();

    if (insertRes.error || !insertRes.data) {
      logSupabaseError('sendVoiceMessage insert', insertRes.error);
      evictVoiceSignedUrlCache(objectPath);
      await supabase.storage.from(VOICE_MESSAGES_BUCKET).remove([objectPath]);
      uploadedPath = null;
      return {
        message: null,
        error: mapVoiceStorageError(
          insertRes.error ?? {},
          'Sesli mesaj kaydedilemedi. Lütfen migration betiğinin uygulandığını kontrol edin.'
        ),
      };
    }

    const record = insertRes.data as unknown as MessageRecord;

    // Cache sender's own recorded clip locally so replay uses zero download egress
    void putCachedVoiceBlob({
      userId: params.currentUserId,
      mediaPath: objectPath,
      blob: params.blob,
      mimeType: validation.baseMimeType,
    });

    return { message: record, error: null };
  } catch (err) {
    logSupabaseError('sendVoiceMessage exception', err);
    if (uploadedPath && supabase) {
      evictVoiceSignedUrlCache(uploadedPath);
      void supabase.storage
        .from(VOICE_MESSAGES_BUCKET)
        .remove([uploadedPath])
        .catch(() => {});
    }
    return {
      message: null,
      error: 'Sesli mesaj gönderilirken bağlantı hatası oluştu.',
    };
  }
}

export async function editMessage(params: {
  messageId: string;
  body: string;
}): Promise<{ message: MessageRecord | null; error: string | null }> {
  if (!supabase) {
    return {
      message: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  const trimmed = params.body.trim();
  if (trimmed.length > 4000) {
    return {
      message: null,
      error: 'Mesaj en fazla 4000 karakter olabilir.',
    };
  }

  try {
    const { data, error } = await supabase.rpc('edit_message', {
      p_message_id: params.messageId,
      p_body: trimmed,
    });

    if (error) {
      logSupabaseError('edit_message', error);
      return {
        message: null,
        error: mapSchemaOrDbError(error, 'Mesaj düzenlenemedi.'),
      };
    }

    const record = (Array.isArray(data) ? data[0] : data) as
      | MessageRecord
      | undefined;

    if (!record?.id) {
      return {
        message: null,
        error: 'Mesaj güncellendi ancak sunucu yanıtı doğrulanamadı.',
      };
    }

    return { message: record, error: null };
  } catch (err) {
    logSupabaseError('editMessage exception', err);
    return {
      message: null,
      error: 'Mesaj düzenlenirken bağlantı hatası oluştu.',
    };
  }
}

export async function deleteMessageForEveryone(params: {
  messageId: string;
  mediaPath?: string | null;
  messageType?: MessageType | null;
}): Promise<{ message: MessageRecord | null; error: string | null }> {
  if (!supabase) {
    return {
      message: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  try {
    const { data, error } = await supabase.rpc('delete_message_for_everyone', {
      p_message_id: params.messageId,
    });

    if (error) {
      logSupabaseError('delete_message_for_everyone', error);
      return {
        message: null,
        error: mapSchemaOrDbError(error, 'Mesaj herkesten silinemedi.'),
      };
    }

    const record = (Array.isArray(data) ? data[0] : data) as
      | MessageRecord
      | undefined;

    if (!record?.id) {
      return {
        message: null,
        error: 'Mesaj silindi ancak sunucu yanıtı doğrulanamadı.',
      };
    }

    if (params.mediaPath) {
      const isVoice = params.messageType === 'voice';
      if (isVoice) {
        evictVoiceSignedUrlCache(params.mediaPath);
        void removeCachedVoiceBlob(params.mediaPath);
        void supabase.storage
          .from(VOICE_MESSAGES_BUCKET)
          .remove([params.mediaPath])
          .catch((cleanupErr) => {
            logSupabaseError('deleteMessage voice cleanup', cleanupErr);
          });
      } else {
        evictChatMediaSignedUrlCache(params.mediaPath);
        if (!params.mediaPath.startsWith('announcements/')) {
          void supabase.storage
            .from(CHAT_MEDIA_BUCKET)
            .remove([params.mediaPath])
            .catch((cleanupErr) => {
              logSupabaseError('deleteMessage media cleanup', cleanupErr);
            });
        }
      }
    }

    return { message: record, error: null };
  } catch (err) {
    logSupabaseError('deleteMessageForEveryone exception', err);
    return {
      message: null,
      error: 'Mesaj silinirken bağlantı hatası oluştu.',
    };
  }
}

function isMissingRpcOrColumnError(
  error: { code?: string; message?: string } | null | undefined,
  needle?: string
): boolean {
  if (!error) return false;
  const msg = (error.message ?? '').toLowerCase();
  if (
    error.code === '42883' ||
    error.code === 'PGRST202' ||
    error.code === '42703' ||
    msg.includes('could not find the function')
  ) {
    return true;
  }
  return needle ? msg.includes(needle.toLowerCase()) : false;
}

export async function markConversationsDelivered(
  conversationIds: string[]
): Promise<void> {
  if (!supabase) return;
  const uniqueIds = Array.from(
    new Set(conversationIds.map((id) => id.trim()).filter(Boolean))
  );
  if (uniqueIds.length === 0) return;

  try {
    const { error } = await supabase.rpc('mark_conversations_delivered', {
      p_conversation_ids: uniqueIds,
    });

    if (error && !isMissingRpcOrColumnError(error)) {
      logSupabaseError('markConversationsDelivered', error);
    }
  } catch (err) {
    logSupabaseError('markConversationsDelivered exception', err);
  }
}

export async function markConversationRead(
  conversationId: string,
  currentUserId: string
): Promise<void> {
  if (!supabase || !conversationId) return;
  try {
    const { error } = await supabase.rpc('mark_conversation_read', {
      p_conversation_id: conversationId,
    });

    if (!error) {
      return;
    }

    if (isMissingRpcOrColumnError(error)) {
      const { error: fallbackError } = await supabase
        .from('conversation_participants')
        .update({ last_read_at: new Date().toISOString() })
        .eq('conversation_id', conversationId)
        .eq('user_id', currentUserId);

      if (fallbackError) {
        logSupabaseError('markConversationRead fallback', fallbackError);
      }
      return;
    }

    logSupabaseError('markConversationRead', error);
  } catch (err) {
    logSupabaseError('markConversationRead exception', err);
  }
}

export async function createGroupConversation(params: {
  title: string;
  memberIds: string[];
}): Promise<{
  conversationId: string | null;
  title: string | null;
  error: string | null;
}> {
  if (!supabase) {
    return {
      conversationId: null,
      title: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  const trimmedTitle = params.title.trim();
  if (trimmedTitle.length < 1 || trimmedTitle.length > 60) {
    return {
      conversationId: null,
      title: null,
      error: 'Grup adı 1 ile 60 karakter arasında olmalıdır.',
    };
  }

  const uniqueMembers = Array.from(
    new Set(params.memberIds.map((id) => id.trim()).filter(Boolean))
  );

  if (uniqueMembers.length < 1) {
    return {
      conversationId: null,
      title: null,
      error: 'Gruba en az 1 kullanıcı eklemelisiniz.',
    };
  }

  try {
    const { data, error } = await supabase.rpc('create_group_conversation', {
      p_title: trimmedTitle,
      p_member_ids: uniqueMembers,
    });

    if (error) {
      logSupabaseError('create_group_conversation', error);
      return {
        conversationId: null,
        title: null,
        error: mapSchemaOrDbError(error, 'Grup oluşturulamadı.'),
      };
    }

    const row = (Array.isArray(data) ? data[0] : data) as
      | { id?: string; title?: string | null }
      | undefined;

    if (!row?.id) {
      return {
        conversationId: null,
        title: null,
        error: 'Grup oluşturuldu ancak sunucu yanıtı doğrulanamadı.',
      };
    }

    return {
      conversationId: row.id,
      title: row.title ?? trimmedTitle,
      error: null,
    };
  } catch (err) {
    logSupabaseError('createGroupConversation exception', err);
    return {
      conversationId: null,
      title: null,
      error: 'Grup oluşturulurken bağlantı hatası oluştu.',
    };
  }
}

export async function fetchConversationParticipants(
  conversationId: string
): Promise<{
  members: UserDirectoryItem[];
  receipts: ConversationParticipantReceipt[];
  error: string | null;
}> {
  if (!supabase) {
    return {
      members: [],
      receipts: [],
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  type ParticipantRpcRow = {
    user_id: string;
    group_role?: string | null;
    joined_at?: string | null;
    last_delivered_at?: string | null;
    last_read_at?: string | null;
    username?: string | null;
    display_name?: string | null;
    about?: string | null;
    avatar_url?: string | null;
    role?: string | null;
    is_verified?: boolean | null;
    is_official?: boolean | null;
    account_type?: string | null;
    last_seen_at?: string | null;
    created_at?: string | null;
    is_banned?: boolean | null;
    is_deleted?: boolean | null;
  };

  type ParticipantQueryRow = {
    user_id: string;
    group_role?: string | null;
    joined_at?: string | null;
    last_delivered_at?: string | null;
    last_read_at?: string | null;
    profiles: ProfileRecord | ProfileRecord[] | null;
  };

  try {
    // 1. Tek SQL sorgusu (RPC): katılımcılar + grup rolü + ban/silinme durumu
    const rpcRes = await supabase.rpc('list_conversation_participants', {
      p_conversation_id: conversationId,
    });

    if (!rpcRes.error && Array.isArray(rpcRes.data)) {
      const rpcRows = rpcRes.data as ParticipantRpcRow[];
      const members: UserDirectoryItem[] = [];
      const receipts: ConversationParticipantReceipt[] = [];

      for (const row of rpcRows) {
        if (!row?.user_id) continue;
        receipts.push({
          userId: row.user_id,
          groupRole: row.group_role === 'co_admin' ? 'co_admin' : 'member',
          joinedAt: row.joined_at ?? null,
          lastDeliveredAt: row.last_delivered_at ?? row.last_read_at ?? null,
          lastReadAt: row.last_read_at ?? null,
        });
        if (!row.is_deleted || row.display_name || row.username) {
          const isOfficial =
            Boolean(row.is_official) || row.account_type === 'official';
          members.push({
            id: row.user_id,
            displayName: row.display_name ?? '',
            username: row.username ?? '',
            avatarUrl: row.avatar_url ?? null,
            about: row.about ?? '',
            role:
              row.role === 'admin' || row.role === 'moderator'
                ? row.role
                : 'user',
            isVerified: Boolean(row.is_verified),
            isOfficial,
            accountType: isOfficial ? 'official' : 'standard',
            createdAt: row.created_at ?? null,
            lastSeenAt: row.last_seen_at ?? null,
            isBanned: Boolean(row.is_banned),
            isDeleted: Boolean(row.is_deleted),
          });
        }
      }

      members.sort((a, b) =>
        a.displayName.localeCompare(b.displayName, 'tr-TR')
      );

      return { members, receipts, error: null };
    }

    if (rpcRes.error && !isMissingRpcOrColumnError(rpcRes.error, 'list_conversation_participants')) {
      logSupabaseError('list_conversation_participants', rpcRes.error);
    }

    // 2. Tek sunucu isteği (fallback): RPC henüz canlıya alınmadıysa üye + ban durumu birlikte gelir
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token ?? null;
      if (token) {
        const apiRes = await fetch(
          `/api/conversations/${encodeURIComponent(conversationId)}/participants`,
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );
        if (apiRes.ok) {
          const payload = (await apiRes.json()) as {
            members?: UserDirectoryItem[];
            receipts?: ConversationParticipantReceipt[];
          };
          if (Array.isArray(payload.members) && Array.isArray(payload.receipts)) {
            return {
              members: payload.members,
              receipts: payload.receipts,
              error: null,
            };
          }
        }
      }
    } catch {
      // Sunucu yolu erişilemezse aşağıdaki doğrudan sorguya düş
    }

    // 3. Doğrudan tablo sorgusu + ban durumu paralel beklenip TEK seferde döndürülür (flash olmaz)
    const runDirectQuery = async () => {
      let primaryRes = await supabase!
        .from('conversation_participants')
        .select(
          'user_id, group_role, joined_at, last_delivered_at, last_read_at, profiles (id, username, display_name, about, avatar_url, role, is_verified, is_official, account_type, last_seen_at, created_at)'
        )
        .eq('conversation_id', conversationId);

      if (
        primaryRes.error &&
        isMissingRpcOrColumnError(primaryRes.error, 'group_role')
      ) {
        primaryRes = (await supabase!
          .from('conversation_participants')
          .select(
            'user_id, joined_at, last_delivered_at, last_read_at, profiles (id, username, display_name, about, avatar_url, role, is_verified, is_official, account_type, last_seen_at, created_at)'
          )
          .eq('conversation_id', conversationId)) as typeof primaryRes;
      }

      if (primaryRes.error) {
        if (
          isMissingRpcOrColumnError(primaryRes.error, 'last_delivered_at') ||
          isMissingRpcOrColumnError(primaryRes.error, 'is_verified') ||
          isMissingRpcOrColumnError(primaryRes.error, 'is_official') ||
          isMissingRpcOrColumnError(primaryRes.error, 'account_type') ||
          isMissingRpcOrColumnError(primaryRes.error, 'role')
        ) {
          const fallbackRes = await supabase!
            .from('conversation_participants')
            .select(
              'user_id, joined_at, last_read_at, profiles (id, username, display_name, about, avatar_url, last_seen_at, created_at)'
            )
            .eq('conversation_id', conversationId);

          if (fallbackRes.error) {
            return { rows: null, error: fallbackRes.error, usedFallback: true };
          }

          return {
            rows:
              (fallbackRes.data as unknown as ParticipantQueryRow[] | null) ?? [],
            error: null,
            usedFallback: true,
          };
        }

        return { rows: null, error: primaryRes.error, usedFallback: false };
      }

      return {
        rows: (primaryRes.data as unknown as ParticipantQueryRow[] | null) ?? [],
        error: null,
        usedFallback: false,
      };
    };

    const [queryRes, statuses] = await Promise.all([
      runDirectQuery(),
      fetchGroupMemberStatuses(conversationId),
    ]);

    if (queryRes.error || !queryRes.rows) {
      logSupabaseError(
        queryRes.usedFallback
          ? 'fetchConversationParticipants fallback'
          : 'fetchConversationParticipants',
        queryRes.error
      );
      return {
        members: [],
        receipts: [],
        error: mapSchemaOrDbError(
          queryRes.error ?? {},
          'Katılımcılar yüklenemedi.'
        ),
      };
    }

    const members: UserDirectoryItem[] = [];
    const receipts: ConversationParticipantReceipt[] = [];

    for (const row of queryRes.rows) {
      const prof = Array.isArray(row.profiles)
        ? row.profiles[0]
        : row.profiles;
      const st = statuses[row.user_id];
      if (prof?.id) {
        const mapped = mapProfileToDirectoryItem(prof);
        if (st) {
          mapped.isBanned = st.isBanned;
          mapped.isDeleted = st.isDeleted;
        }
        members.push(mapped);
      }
      if (row.user_id) {
        receipts.push({
          userId: row.user_id,
          groupRole: row.group_role === 'co_admin' ? 'co_admin' : 'member',
          joinedAt: row.joined_at ?? null,
          lastDeliveredAt: row.last_delivered_at ?? row.last_read_at ?? null,
          lastReadAt: row.last_read_at ?? null,
        });
      }
    }

    members.sort((a, b) =>
      a.displayName.localeCompare(b.displayName, 'tr-TR')
    );

    return { members, receipts, error: null };
  } catch (err) {
    logSupabaseError('fetchConversationParticipants exception', err);
    return {
      members: [],
      receipts: [],
      error: 'Katılımcılar alınırken bağlantı hatası oluştu.',
    };
  }
}

export interface GroupDetails {
  id: string;
  title: string;
  avatarUrl: string | null;
  createdBy: string | null;
}

export async function fetchGroupDetails(
  conversationId: string
): Promise<{ group: GroupDetails | null; error: string | null }> {
  if (!supabase) {
    return {
      group: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  try {
    const { data, error } = await supabase
      .from('conversations')
      .select('id, is_group, title, avatar_url, created_by')
      .eq('id', conversationId)
      .maybeSingle();

    if (error) {
      logSupabaseError('fetchGroupDetails', error);
      return {
        group: null,
        error: mapSchemaOrDbError(error, 'Grup bilgileri yüklenemedi.'),
      };
    }

    if (!data || !data.is_group) {
      return {
        group: null,
        error: 'Grup bulunamadı veya artık bu grubun üyesi değilsiniz.',
      };
    }

    return {
      group: {
        id: data.id as string,
        title: (data.title as string | null)?.trim() || 'Grup Sohbeti',
        avatarUrl: (data.avatar_url as string | null) ?? null,
        createdBy: (data.created_by as string | null) ?? null,
      },
      error: null,
    };
  } catch (err) {
    logSupabaseError('fetchGroupDetails exception', err);
    return {
      group: null,
      error: 'Grup bilgileri alınırken bağlantı hatası oluştu.',
    };
  }
}

async function cleanupStaleGroupAvatarFiles(
  userId: string,
  conversationId: string,
  keepObjectPath?: string | null
): Promise<void> {
  if (!supabase) return;
  const prefix = `group-${conversationId}-`;
  try {
    const { data: listed, error: listError } = await supabase.storage
      .from(AVATARS_BUCKET)
      .list(userId, { limit: 100 });

    if (listError) {
      logSupabaseError('cleanupStaleGroupAvatarFiles list', listError);
      return;
    }

    const targets = (listed ?? [])
      .filter((item) => item.name && item.name.startsWith(prefix))
      .map((item) => `${userId}/${item.name}`)
      .filter((fullPath) => !keepObjectPath || fullPath !== keepObjectPath);

    if (targets.length === 0) return;

    const { error: removeError } = await supabase.storage
      .from(AVATARS_BUCKET)
      .remove(targets);

    if (removeError) {
      logSupabaseError('cleanupStaleGroupAvatarFiles remove', removeError);
    }
  } catch (err) {
    logSupabaseError('cleanupStaleGroupAvatarFiles exception', err);
  }
}

export async function updateGroupTitle(params: {
  conversationId: string;
  title: string;
}): Promise<{ group: GroupDetails | null; error: string | null }> {
  if (!supabase) {
    return {
      group: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  const trimmedTitle = params.title.trim();
  if (trimmedTitle.length < 1 || trimmedTitle.length > 60) {
    return {
      group: null,
      error: 'Grup adı 1 ile 60 karakter arasında olmalıdır.',
    };
  }

  try {
    const { data, error } = await supabase.rpc('update_group_info', {
      p_conversation_id: params.conversationId,
      p_title: trimmedTitle,
    });

    if (error) {
      logSupabaseError('updateGroupTitle', error);
      return {
        group: null,
        error: mapSchemaOrDbError(error, 'Grup adı güncellenemedi.'),
      };
    }

    const row = (Array.isArray(data) ? data[0] : data) as
      | {
          id?: string;
          title?: string | null;
          avatar_url?: string | null;
          created_by?: string | null;
        }
      | undefined;

    if (!row?.id) {
      return {
        group: null,
        error: 'Grup güncellemesi doğrulanamadı.',
      };
    }

    return {
      group: {
        id: row.id,
        title: row.title?.trim() || trimmedTitle,
        avatarUrl: row.avatar_url ?? null,
        createdBy: row.created_by ?? null,
      },
      error: null,
    };
  } catch (err) {
    logSupabaseError('updateGroupTitle exception', err);
    return {
      group: null,
      error: 'Grup adı güncellenirken bağlantı hatası oluştu.',
    };
  }
}

export async function uploadGroupAvatar(params: {
  userId: string;
  conversationId: string;
  file: File;
  previousAvatarUrl?: string | null;
}): Promise<{ group: GroupDetails | null; error: string | null }> {
  if (!supabase) {
    return {
      group: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  const validation = validateImageFile(params.file);
  if (!validation.valid || !validation.mimeType || !validation.extension) {
    return {
      group: null,
      error: validation.error || 'Geçersiz görsel dosyası.',
    };
  }

  const randomSuffix = Math.random().toString(36).slice(2, 8);
  const objectPath = `${params.userId}/group-${params.conversationId}-${Date.now()}-${randomSuffix}.${validation.extension}`;

  try {
    const { error: uploadError } = await supabase.storage
      .from(AVATARS_BUCKET)
      .upload(objectPath, params.file, {
        contentType: validation.mimeType,
        cacheControl: '3600',
        upsert: false,
      });

    if (uploadError) {
      logSupabaseError('uploadGroupAvatar storage', uploadError);
      return {
        group: null,
        error: mapStorageError(uploadError, 'Grup fotoğrafı yüklenemedi.'),
      };
    }

    const { data: urlData } = supabase.storage
      .from(AVATARS_BUCKET)
      .getPublicUrl(objectPath);

    const { data, error: rpcError } = await supabase.rpc('update_group_info', {
      p_conversation_id: params.conversationId,
      p_avatar_url: urlData.publicUrl,
      p_clear_avatar: false,
    });

    if (rpcError) {
      logSupabaseError('uploadGroupAvatar rpc', rpcError);
      await supabase.storage.from(AVATARS_BUCKET).remove([objectPath]);
      return {
        group: null,
        error: mapSchemaOrDbError(rpcError, 'Grup fotoğrafı kaydedilemedi.'),
      };
    }

    const row = (Array.isArray(data) ? data[0] : data) as
      | {
          id?: string;
          title?: string | null;
          avatar_url?: string | null;
          created_by?: string | null;
        }
      | undefined;

    if (!row?.id) {
      await supabase.storage.from(AVATARS_BUCKET).remove([objectPath]);
      return {
        group: null,
        error: 'Grup fotoğrafı güncellemesi doğrulanamadı.',
      };
    }

    const previousPath = extractStorageObjectPath(
      params.previousAvatarUrl,
      AVATARS_BUCKET
    );
    if (
      previousPath &&
      previousPath !== objectPath &&
      previousPath.startsWith(`${params.userId}/`)
    ) {
      await supabase.storage.from(AVATARS_BUCKET).remove([previousPath]);
    }
    await cleanupStaleGroupAvatarFiles(
      params.userId,
      params.conversationId,
      objectPath
    );

    return {
      group: {
        id: row.id,
        title: row.title?.trim() || 'Grup Sohbeti',
        avatarUrl: row.avatar_url ?? urlData.publicUrl,
        createdBy: row.created_by ?? null,
      },
      error: null,
    };
  } catch (err) {
    logSupabaseError('uploadGroupAvatar exception', err);
    return {
      group: null,
      error: 'Grup fotoğrafı yüklenirken bağlantı hatası oluştu.',
    };
  }
}

export async function removeGroupAvatar(params: {
  userId: string;
  conversationId: string;
  previousAvatarUrl?: string | null;
}): Promise<{ group: GroupDetails | null; error: string | null }> {
  if (!supabase) {
    return {
      group: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  try {
    const { data, error } = await supabase.rpc('update_group_info', {
      p_conversation_id: params.conversationId,
      p_clear_avatar: true,
    });

    if (error) {
      logSupabaseError('removeGroupAvatar rpc', error);
      return {
        group: null,
        error: mapSchemaOrDbError(error, 'Grup fotoğrafı kaldırılamadı.'),
      };
    }

    const row = (Array.isArray(data) ? data[0] : data) as
      | {
          id?: string;
          title?: string | null;
          avatar_url?: string | null;
          created_by?: string | null;
        }
      | undefined;

    if (!row?.id) {
      return {
        group: null,
        error: 'Grup fotoğrafı kaldırılamadı.',
      };
    }

    const previousPath = extractStorageObjectPath(
      params.previousAvatarUrl,
      AVATARS_BUCKET
    );
    if (previousPath && previousPath.startsWith(`${params.userId}/`)) {
      await supabase.storage.from(AVATARS_BUCKET).remove([previousPath]);
    }
    await cleanupStaleGroupAvatarFiles(
      params.userId,
      params.conversationId,
      null
    );

    return {
      group: {
        id: row.id,
        title: row.title?.trim() || 'Grup Sohbeti',
        avatarUrl: null,
        createdBy: row.created_by ?? null,
      },
      error: null,
    };
  } catch (err) {
    logSupabaseError('removeGroupAvatar exception', err);
    return {
      group: null,
      error: 'Grup fotoğrafı kaldırılırken bağlantı hatası oluştu.',
    };
  }
}

export async function addGroupMembers(params: {
  conversationId: string;
  memberIds: string[];
}): Promise<{ ok: boolean; error: string | null }> {
  if (!supabase) {
    return {
      ok: false,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  const uniqueIds = Array.from(
    new Set(params.memberIds.map((id) => id.trim()).filter(Boolean))
  );
  if (uniqueIds.length === 0) {
    return {
      ok: false,
      error: 'Lütfen eklemek için en az 1 kullanıcı seçin.',
    };
  }

  try {
    const { error } = await supabase.rpc('add_group_members', {
      p_conversation_id: params.conversationId,
      p_member_ids: uniqueIds,
    });

    if (error) {
      logSupabaseError('addGroupMembers', error);
      return {
        ok: false,
        error: mapSchemaOrDbError(error, 'Üyeler eklenemedi.'),
      };
    }

    return { ok: true, error: null };
  } catch (err) {
    logSupabaseError('addGroupMembers exception', err);
    return {
      ok: false,
      error: 'Üyeler eklenirken bağlantı hatası oluştu.',
    };
  }
}

export async function setGroupCoAdmin(params: {
  conversationId: string;
  memberId: string;
  makeCoAdmin: boolean;
}): Promise<{ ok: boolean; groupRole?: 'member' | 'co_admin'; error: string | null }> {
  if (!supabase) {
    return {
      ok: false,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  try {
    const { data, error } = await supabase.rpc('set_group_co_admin', {
      p_conversation_id: params.conversationId,
      p_member_id: params.memberId,
      p_make_co_admin: params.makeCoAdmin,
    });

    if (!error) {
      const nextRole =
        data === 'co_admin' || data === 'member'
          ? data
          : params.makeCoAdmin
            ? 'co_admin'
            : 'member';
      return { ok: true, groupRole: nextRole, error: null };
    }

    if (isMissingRpcOrColumnError(error, 'set_group_co_admin')) {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) {
        return {
          ok: false,
          error: 'Oturum doğrulanamadı. Lütfen yeniden giriş yapın.',
        };
      }
      const res = await fetch(
        `/api/groups/${encodeURIComponent(params.conversationId)}/co-admin`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            memberId: params.memberId,
            makeCoAdmin: params.makeCoAdmin,
          }),
        }
      );
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        groupRole?: 'member' | 'co_admin';
        error?: string;
      };
      if (!res.ok || !payload.ok) {
        return {
          ok: false,
          error:
            payload.error || 'Yardımcı yönetici rolü güncellenemedi.',
        };
      }
      return {
        ok: true,
        groupRole:
          payload.groupRole ?? (params.makeCoAdmin ? 'co_admin' : 'member'),
        error: null,
      };
    }

    logSupabaseError('setGroupCoAdmin', error);
    return {
      ok: false,
      error: mapSchemaOrDbError(error, 'Yardımcı yönetici rolü güncellenemedi.'),
    };
  } catch (err) {
    logSupabaseError('setGroupCoAdmin exception', err);
    return {
      ok: false,
      error: 'Rol güncellenirken bağlantı hatası oluştu.',
    };
  }
}

export async function removeGroupMember(params: {
  conversationId: string;
  memberId: string;
}): Promise<{ ok: boolean; error: string | null }> {
  if (!supabase) {
    return {
      ok: false,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  try {
    const { error } = await supabase.rpc('remove_group_member', {
      p_conversation_id: params.conversationId,
      p_member_id: params.memberId,
    });

    if (error) {
      if (isMissingRpcOrColumnError(error, 'remove_group_member')) {
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData.session?.access_token;
        if (token) {
          const res = await fetch(
            `/api/groups/${encodeURIComponent(params.conversationId)}/remove-member`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({ memberId: params.memberId }),
            }
          );
          const payload = (await res.json().catch(() => ({}))) as {
            ok?: boolean;
            error?: string;
          };
          if (res.ok && payload.ok) {
            return { ok: true, error: null };
          }
          return {
            ok: false,
            error: payload.error || 'Üye gruptan çıkarılamadı.',
          };
        }
      }
      logSupabaseError('removeGroupMember', error);
      return {
        ok: false,
        error: mapSchemaOrDbError(error, 'Üye gruptan çıkarılamadı.'),
      };
    }

    return { ok: true, error: null };
  } catch (err) {
    logSupabaseError('removeGroupMember exception', err);
    return {
      ok: false,
      error: 'Üye çıkarılırken bağlantı hatası oluştu.',
    };
  }
}

export async function leaveGroupConversation(
  conversationId: string
): Promise<{ ok: boolean; error: string | null }> {
  if (!supabase) {
    return {
      ok: false,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  try {
    const { error } = await supabase.rpc('leave_group_conversation', {
      p_conversation_id: conversationId,
    });

    if (error) {
      logSupabaseError('leaveGroupConversation', error);
      return {
        ok: false,
        error: mapSchemaOrDbError(error, 'Gruptan ayrılma işlemi başarısız.'),
      };
    }

    return { ok: true, error: null };
  } catch (err) {
    logSupabaseError('leaveGroupConversation exception', err);
    return {
      ok: false,
      error: 'Gruptan ayrılırken bağlantı hatası oluştu.',
    };
  }
}
