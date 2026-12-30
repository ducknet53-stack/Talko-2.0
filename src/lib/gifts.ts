import snowGiftBoxImg from '../assets/images/snow_surprise_gift_box_1796836045477.jpg';
import iceCrystalImg from '../assets/images/reward_ice_crystal_1796836045617.jpg';
import miniSnowmanImg from '../assets/images/reward_mini_snowman_1796836046030.jpg';
import legendaryIceCrownImg from '../assets/images/reward_legendary_ice_crown_1796836046617.jpg';
import type {
  AnnouncementAudienceMode,
  AnnouncementFailureItem,
  AnnouncementProgress,
  GiftOpenResult,
  GiftRewardCode,
  GiftRewardRarity,
  GiftSendResult,
  MessageRecord,
  OfficialGiftDeliveryState,
  SendRewardToFriendResult,
  UserRewardInventoryItem,
  UserRewardShareState,
} from '../types/talko';
import { logSupabaseError } from './profiles';
import { supabase } from './supabase';
import { formatVoiceConversationPreview } from './voiceMedia';

const GIFT_CHUNK_SIZE = 50;

export const SNOW_SURPRISE_BOX_IMAGE_URL = snowGiftBoxImg;

export interface GiftRewardCatalogEntry {
  code: GiftRewardCode;
  name: string;
  emoji: string;
  rarity: GiftRewardRarity;
  dropRateLabel: string;
  imageUrl: string;
  animationClass: string;
  frameGradientClass: string;
  rarityPillClass: string;
}

export const GIFT_REWARDS_CATALOG: Record<
  GiftRewardCode,
  GiftRewardCatalogEntry
> = {
  ice_crystal: {
    code: 'ice_crystal',
    name: 'Buz Kristali',
    emoji: '❄️',
    rarity: 'Ender',
    dropRateLabel: '%70',
    imageUrl: iceCrystalImg,
    animationClass: 'talko-reward-crystal',
    frameGradientClass:
      'from-cyan-500/20 via-sky-400/15 to-blue-500/20 border-cyan-300/60 dark:border-cyan-500/40',
    rarityPillClass:
      'bg-cyan-500/15 text-cyan-700 dark:bg-cyan-500/20 dark:text-cyan-200 border border-cyan-400/40',
  },
  mini_snowman: {
    code: 'mini_snowman',
    name: 'Mini Kardan Adam',
    emoji: '☃️',
    rarity: 'Nadir',
    dropRateLabel: '%25',
    imageUrl: miniSnowmanImg,
    animationClass: 'talko-reward-snowman',
    frameGradientClass:
      'from-indigo-500/20 via-purple-400/15 to-sky-500/20 border-indigo-300/60 dark:border-indigo-500/40',
    rarityPillClass:
      'bg-indigo-500/15 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200 border border-indigo-400/40',
  },
  legendary_ice_crown: {
    code: 'legendary_ice_crown',
    name: 'Efsanevi Buz Tacı',
    emoji: '👑',
    rarity: 'Efsanevi',
    dropRateLabel: '%5',
    imageUrl: legendaryIceCrownImg,
    animationClass: 'talko-reward-crown',
    frameGradientClass:
      'from-amber-400/25 via-fuchsia-400/15 to-cyan-400/25 border-amber-300/75 dark:border-amber-400/50',
    rarityPillClass:
      'bg-amber-500/15 text-amber-800 dark:bg-amber-400/20 dark:text-amber-200 border border-amber-400/50',
  },
};

export const GIFT_REWARDS_ORDER: GiftRewardCatalogEntry[] = [
  GIFT_REWARDS_CATALOG.ice_crystal,
  GIFT_REWARDS_CATALOG.mini_snowman,
  GIFT_REWARDS_CATALOG.legendary_ice_crown,
];

export function isValidGiftRewardCode(value: unknown): value is GiftRewardCode {
  return (
    value === 'ice_crystal' ||
    value === 'mini_snowman' ||
    value === 'legendary_ice_crown'
  );
}

export function getRewardCatalogEntry(
  code: string | null | undefined
): GiftRewardCatalogEntry | null {
  if (!isValidGiftRewardCode(code)) return null;
  return GIFT_REWARDS_CATALOG[code];
}

export function createGiftIdempotencyKey(): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  return `gift-${randomPart}`;
}

export function formatGiftConversationPreview(record: MessageRecord): string {
  if (record.message_type === 'system') {
    return (record.body ?? '').trim();
  }
  if (record.deleted_at) {
    return 'Bu mesaj silindi';
  }
  if (record.gift_delivery_id) {
    return '❄️ Kar Sürprizi 🎁';
  }
  if (record.reward_share_id) {
    const clean = record.body?.trim();
    return clean ? `🎁 ${clean}` : '🎁 Hediye Ödül';
  }
  if (record.message_type === 'image') {
    return record.body?.trim() ? `📷 ${record.body.trim()}` : '📷 Fotoğraf';
  }
  if (record.is_ai_message) {
    const clean = (record.body ?? '').trim();
    return clean ? `Talko Spark: ${clean}` : 'Talko Spark';
  }
  if (record.message_type === 'voice') {
    return formatVoiceConversationPreview(record.media_duration_ms);
  }
  return record.body ?? '';
}

function mapGiftRpcError(
  error: { code?: string; message?: string } | null | undefined,
  fallback: string
): string {
  const raw = (error?.message ?? '').trim();
  const lower = raw.toLowerCase();
  if (
    error?.code === '42883' ||
    error?.code === 'PGRST202' ||
    error?.code === '42P01' ||
    lower.includes('does not exist') ||
    lower.includes('could not find the function')
  ) {
    return 'Kar Sürprizi veritabanı tabloları/fonksiyonları henüz yüklenmemiş. Lütfen supabase/migrations/20261209_snow_surprise_gift_system.sql betiğini Supabase SQL Editor’da çalıştırın.';
  }
  if (
    lower.includes('yalnızca doğrulanmış') ||
    lower.includes('yetkiniz') ||
    error?.code === '42501'
  ) {
    return raw || 'Bu işlem için yetkiniz bulunmuyor.';
  }
  return raw || fallback;
}

export async function sendSnowSurpriseGiftBroadcast(params: {
  idempotencyKey: string;
  audienceMode: AnnouncementAudienceMode;
  selectedRecipientIds?: string[];
  customMessage: string;
  onProgress?: (progress: AnnouncementProgress) => void;
}): Promise<{ result: GiftSendResult | null; error: string | null }> {
  if (!supabase) {
    return {
      result: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  const trimmedCustomMessage = params.customMessage.trim();
  if (trimmedCustomMessage.length > 1000) {
    return {
      result: null,
      error: 'Özel hediye mesajı en fazla 1000 karakter olabilir.',
    };
  }

  try {
    const { data: prepData, error: prepError } = await supabase.rpc(
      'official_prepare_snow_surprise_gift',
      {
        p_idempotency_key: params.idempotencyKey,
        p_audience_mode: params.audienceMode,
        p_selected_recipient_ids:
          params.audienceMode === 'selected'
            ? (params.selectedRecipientIds ?? [])
            : null,
        p_custom_message: trimmedCustomMessage,
      }
    );

    if (prepError) {
      logSupabaseError('official_prepare_snow_surprise_gift', prepError);
      return {
        result: null,
        error: mapGiftRpcError(
          prepError,
          'Kar Sürprizi gönderimi başlatılamadı.'
        ),
      };
    }

    const prep = prepData as {
      campaign_id: string;
      already_existed: boolean;
      already_completed: boolean;
      status: GiftSendResult['status'];
      total_recipients: number;
      sent_count: number;
      failed_count: number;
      recipient_ids: string[];
    };

    const recipientIds = Array.isArray(prep.recipient_ids)
      ? prep.recipient_ids
      : [];
    const totalRecipients = Number(prep.total_recipients ?? recipientIds.length);
    let totalSent = Number(prep.sent_count ?? 0);
    let totalFailed = Number(prep.failed_count ?? 0);
    let finalStatus = prep.status;
    const allFailures: AnnouncementFailureItem[] = [];

    params.onProgress?.({
      sentCount: totalSent,
      failedCount: totalFailed,
      totalRecipients,
    });

    if (prep.already_completed || recipientIds.length === 0) {
      return {
        result: {
          campaignId: prep.campaign_id,
          alreadyCompleted: true,
          totalRecipients,
          sentCount: totalSent,
          failedCount: totalFailed,
          status: finalStatus,
          failures: [],
        },
        error: null,
      };
    }

    for (
      let offset = 0;
      offset < recipientIds.length;
      offset += GIFT_CHUNK_SIZE
    ) {
      const chunk = recipientIds.slice(offset, offset + GIFT_CHUNK_SIZE);
      const { data: chunkData, error: chunkError } = await supabase.rpc(
        'official_send_snow_surprise_chunk',
        {
          p_campaign_id: prep.campaign_id,
          p_recipient_ids: chunk,
        }
      );

      if (chunkError) {
        logSupabaseError('official_send_snow_surprise_chunk', chunkError);
        return {
          result: {
            campaignId: prep.campaign_id,
            alreadyCompleted: false,
            totalRecipients,
            sentCount: totalSent,
            failedCount: totalFailed,
            status: 'partial_failed',
            failures: allFailures,
          },
          error: mapGiftRpcError(
            chunkError,
            'Hediye gönderimi sırasında hata oluştu.'
          ),
        };
      }

      const chunkResult = chunkData as {
        total_sent: number;
        total_failed: number;
        status: GiftSendResult['status'];
        failures?: Array<{
          recipient_id?: string;
          username?: string;
          display_name?: string;
          error?: string;
        }>;
      };

      totalSent = Number(chunkResult.total_sent ?? totalSent);
      totalFailed = Number(chunkResult.total_failed ?? totalFailed);
      finalStatus = chunkResult.status ?? finalStatus;

      if (Array.isArray(chunkResult.failures)) {
        for (const f of chunkResult.failures) {
          allFailures.push({
            recipientId: f.recipient_id ?? '',
            username: f.username ?? '',
            displayName: f.display_name || 'Kullanıcı',
            error: f.error || 'Teslimat başarısız.',
          });
        }
      }

      params.onProgress?.({
        sentCount: totalSent,
        failedCount: totalFailed,
        totalRecipients,
      });
    }

    return {
      result: {
        campaignId: prep.campaign_id,
        alreadyCompleted: false,
        totalRecipients,
        sentCount: totalSent,
        failedCount: totalFailed,
        status: finalStatus,
        failures: allFailures,
      },
      error: null,
    };
  } catch (err) {
    logSupabaseError('sendSnowSurpriseGiftBroadcast exception', err);
    return {
      result: null,
      error: 'Kar Sürprizi gönderilirken bağlantı hatası oluştu.',
    };
  }
}

export async function openOfficialGift(
  giftDeliveryId: string
): Promise<{ result: GiftOpenResult | null; error: string | null }> {
  if (!supabase) {
    return {
      result: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  try {
    const { data, error } = await supabase.rpc('open_official_gift', {
      p_gift_delivery_id: giftDeliveryId,
    });

    if (error) {
      logSupabaseError('open_official_gift', error);
      return {
        result: null,
        error: mapGiftRpcError(error, 'Hediye açılamadı.'),
      };
    }

    const row = data as {
      gift_delivery_id?: string;
      already_opened?: boolean;
      is_opened?: boolean;
      opened_at?: string;
      reward_code?: GiftRewardCode;
      reward_name?: string;
      reward_rarity?: GiftOpenResult['rewardRarity'];
      inventory_quantity?: number;
    } | null;

    if (!row?.gift_delivery_id || !row.reward_code) {
      return {
        result: null,
        error: 'Hediye açılış yanıtı doğrulanamadı.',
      };
    }

    return {
      result: {
        giftDeliveryId: row.gift_delivery_id,
        alreadyOpened: Boolean(row.already_opened),
        isOpened: Boolean(row.is_opened),
        openedAt: row.opened_at ?? new Date().toISOString(),
        rewardCode: row.reward_code,
        rewardName: row.reward_name || 'Ödül',
        rewardRarity: row.reward_rarity || 'Ender',
        inventoryQuantity: Number(row.inventory_quantity ?? 1),
      },
      error: null,
    };
  } catch (err) {
    logSupabaseError('openOfficialGift exception', err);
    return {
      result: null,
      error: 'Hediye açılırken bağlantı hatası oluştu.',
    };
  }
}

export async function fetchMyRewardInventory(): Promise<{
  items: UserRewardInventoryItem[];
  error: string | null;
}> {
  if (!supabase) {
    return {
      items: [],
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  try {
    const { data, error } = await supabase.rpc('get_my_reward_inventory');

    if (error) {
      if (
        error.code === '42883' ||
        error.code === 'PGRST202' ||
        error.code === '42P01'
      ) {
        return { items: [], error: null };
      }
      logSupabaseError('get_my_reward_inventory', error);
      return {
        items: [],
        error: mapGiftRpcError(error, 'Envanter yüklenemedi.'),
      };
    }

    const rows = (Array.isArray(data) ? data : []) as Array<{
      reward_code: string;
      reward_name: string;
      reward_rarity: GiftRewardRarity;
      quantity: number;
      updated_at: string;
    }>;

    const items: UserRewardInventoryItem[] = rows
      .filter(
        (r) => isValidGiftRewardCode(r.reward_code) && Number(r.quantity) > 0
      )
      .map((r) => ({
        rewardCode: r.reward_code as GiftRewardCode,
        rewardName: r.reward_name,
        rewardRarity: r.reward_rarity,
        quantity: Number(r.quantity),
        updatedAt: r.updated_at,
      }));

    return { items, error: null };
  } catch (err) {
    logSupabaseError('fetchMyRewardInventory exception', err);
    return {
      items: [],
      error: 'Envanter yüklenirken bağlantı hatası oluştu.',
    };
  }
}

export async function sendInventoryRewardToFriend(params: {
  recipientId: string;
  rewardCode: GiftRewardCode;
}): Promise<{ result: SendRewardToFriendResult | null; error: string | null }> {
  if (!supabase) {
    return {
      result: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  try {
    const { data, error } = await supabase.rpc(
      'send_inventory_reward_to_friend',
      {
        p_recipient_id: params.recipientId,
        p_reward_code: params.rewardCode,
      }
    );

    if (error) {
      logSupabaseError('send_inventory_reward_to_friend', error);
      return {
        result: null,
        error: mapGiftRpcError(error, 'Ödül gönderilemedi.'),
      };
    }

    const row = data as {
      share_id?: string;
      conversation_id?: string;
      message_id?: string;
      reward_code?: GiftRewardCode;
      reward_name?: string;
      reward_rarity?: GiftRewardRarity;
      remaining_quantity?: number;
      message?: MessageRecord;
    } | null;

    if (!row?.share_id || !row?.conversation_id || !row?.message) {
      return {
        result: null,
        error: 'Ödül gönderildi ancak sunucu yanıtı doğrulanamadı.',
      };
    }

    return {
      result: {
        shareId: row.share_id,
        conversationId: row.conversation_id,
        messageId: row.message_id || row.message.id,
        rewardCode: row.reward_code ?? params.rewardCode,
        rewardName:
          row.reward_name ??
          GIFT_REWARDS_CATALOG[params.rewardCode]?.name ??
          'Ödül',
        rewardRarity:
          row.reward_rarity ??
          GIFT_REWARDS_CATALOG[params.rewardCode]?.rarity ??
          'Ender',
        remainingQuantity: Number(row.remaining_quantity ?? 0),
        message: row.message,
      },
      error: null,
    };
  } catch (err) {
    logSupabaseError('sendInventoryRewardToFriend exception', err);
    return {
      result: null,
      error: 'Ödül gönderilirken bağlantı hatası oluştu.',
    };
  }
}

interface GiftDeliveryDbRow {
  id: string;
  campaign_id: string;
  sender_id: string;
  recipient_id: string;
  conversation_id: string | null;
  gift_code: 'snow_surprise';
  custom_message: string | null;
  delivery_status: 'sent' | 'failed';
  is_opened: boolean;
  opened_at: string | null;
  reward_code: GiftRewardCode | null;
  reward_name: string | null;
  reward_rarity: GiftRewardRarity | null;
  created_at: string;
}

interface RewardShareDbRow {
  id: string;
  sender_id: string;
  recipient_id: string;
  conversation_id: string;
  reward_code: GiftRewardCode;
  reward_name: string;
  reward_rarity: GiftRewardRarity;
  created_at: string;
}

export function mapGiftDeliveryRow(
  row: GiftDeliveryDbRow
): OfficialGiftDeliveryState {
  return {
    id: row.id,
    campaignId: row.campaign_id,
    senderId: row.sender_id,
    recipientId: row.recipient_id,
    conversationId: row.conversation_id ?? null,
    giftCode: row.gift_code ?? 'snow_surprise',
    customMessage: row.custom_message ?? '',
    deliveryStatus: row.delivery_status ?? 'sent',
    isOpened: Boolean(row.is_opened),
    openedAt: row.opened_at ?? null,
    rewardCode: isValidGiftRewardCode(row.reward_code) ? row.reward_code : null,
    rewardName: row.reward_name ?? null,
    rewardRarity: row.reward_rarity ?? null,
    createdAt: row.created_at,
  };
}

export function mapRewardShareRow(
  row: RewardShareDbRow
): UserRewardShareState {
  return {
    id: row.id,
    senderId: row.sender_id,
    recipientId: row.recipient_id,
    conversationId: row.conversation_id,
    rewardCode: row.reward_code,
    rewardName: row.reward_name,
    rewardRarity: row.reward_rarity,
    createdAt: row.created_at,
  };
}

export async function hydrateGiftAndRewardRecords(
  records: MessageRecord[]
): Promise<MessageRecord[]> {
  if (!supabase || records.length === 0) return records;

  const giftIds = Array.from(
    new Set(
      records
        .filter((r) => !r.deleted_at && Boolean(r.gift_delivery_id))
        .map((r) => r.gift_delivery_id!.trim())
    )
  );

  const shareIds = Array.from(
    new Set(
      records
        .filter((r) => !r.deleted_at && Boolean(r.reward_share_id))
        .map((r) => r.reward_share_id!.trim())
    )
  );

  if (giftIds.length === 0 && shareIds.length === 0) {
    return records;
  }

  const deliveriesById = new Map<string, OfficialGiftDeliveryState>();
  const sharesById = new Map<string, UserRewardShareState>();

  try {
    await Promise.all([
      giftIds.length > 0
        ? supabase
            .from('official_gift_deliveries')
            .select(
              'id, campaign_id, sender_id, recipient_id, conversation_id, gift_code, custom_message, delivery_status, is_opened, opened_at, reward_code, reward_name, reward_rarity, created_at'
            )
            .in('id', giftIds)
            .then(({ data, error }) => {
              if (error) {
                if (error.code !== '42P01') {
                  logSupabaseError('hydrateGiftDeliveries', error);
                }
                return;
              }
              for (const row of (data as GiftDeliveryDbRow[] | null) ?? []) {
                deliveriesById.set(row.id, mapGiftDeliveryRow(row));
              }
            })
        : Promise.resolve(),
      shareIds.length > 0
        ? supabase
            .from('user_reward_shares')
            .select(
              'id, sender_id, recipient_id, conversation_id, reward_code, reward_name, reward_rarity, created_at'
            )
            .in('id', shareIds)
            .then(({ data, error }) => {
              if (error) {
                if (error.code !== '42P01') {
                  logSupabaseError('hydrateRewardShares', error);
                }
                return;
              }
              for (const row of (data as RewardShareDbRow[] | null) ?? []) {
                sharesById.set(row.id, mapRewardShareRow(row));
              }
            })
        : Promise.resolve(),
    ]);
  } catch (err) {
    logSupabaseError('hydrateGiftAndRewardRecords exception', err);
  }

  if (deliveriesById.size === 0 && sharesById.size === 0) {
    return records;
  }

  return records.map((rec) => {
    const giftDelivery = rec.gift_delivery_id
      ? (deliveriesById.get(rec.gift_delivery_id) ?? rec.gift_delivery ?? null)
      : null;
    const rewardShare = rec.reward_share_id
      ? (sharesById.get(rec.reward_share_id) ?? rec.reward_share ?? null)
      : null;

    if (!giftDelivery && !rewardShare) return rec;
    return {
      ...rec,
      gift_delivery: giftDelivery,
      reward_share: rewardShare,
    };
  });
}
