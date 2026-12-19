import winterHeroImg from '../assets/images/winter_festival_hero_1797271792943.jpg';
import snowyFrameImg from '../assets/images/cosmetic_snowy_frame_1797271792789.jpg';
import snowmanBadgeImg from '../assets/images/cosmetic_snowman_badge_1797271792422.jpg';
import iceCrystalEffectImg from '../assets/images/cosmetic_ice_crystal_effect_1797271792814.jpg';
import legendaryWinterProfileImg from '../assets/images/legendary_winter_festival_town.jpg';
import type {
  AnnouncementFailureItem,
  AnnouncementProgress,
  AnnouncementSendResult,
  ChatThemeKey,
  EquippedWinterCosmetics,
  OwnedWinterCosmetic,
  WinterCosmeticCode,
  WinterCosmeticSlot,
  WinterFestivalAdminEvent,
  WinterFestivalMissionKey,
  WinterFestivalUserState,
} from '../types/talko';
import { logSupabaseError } from './profiles';
import { supabase } from './supabase';

export const WINTER_FESTIVAL_HERO_IMAGE_URL = winterHeroImg;
export const LEGENDARY_WINTER_BANNER_IMAGE_URL = legendaryWinterProfileImg;

export const DEFAULT_FESTIVAL_ANNOUNCEMENT_TEMPLATE = `❄️ TALKO KAR FESTİVALİ BAŞLADI!

Merhaba Talko kullanıcıları! 💙

Kış festivali başladı!

Görevlerini tamamla, kar puanları kazan ve özel kış ödüllerinin kilidini aç!

Festivale katılmak için aşağıdaki etkinlik bağlantısına dokun.

Talko Ekibi 💙`;

export interface WinterCosmeticCatalogEntry {
  code: WinterCosmeticCode;
  slot: WinterCosmeticSlot;
  slotLabel: string;
  name: string;
  description: string;
  imageUrl: string;
  defaultPoints: number;
  accentClass: string;
}

export const WINTER_COSMETICS_CATALOG: Record<
  WinterCosmeticCode,
  WinterCosmeticCatalogEntry
> = {
  snowy_frame: {
    code: 'snowy_frame',
    slot: 'avatar_frame',
    slotLabel: 'Profil Çerçevesi',
    name: 'Karlı Profil Çerçevesi',
    description: 'Profil fotoğrafının çevresinde buzlu kar dokulu özel çerçeve.',
    imageUrl: snowyFrameImg,
    defaultPoints: 50,
    accentClass:
      'from-sky-500/20 via-cyan-400/15 to-blue-600/20 border-sky-300/60 dark:border-sky-500/40',
  },
  snowman_badge: {
    code: 'snowman_badge',
    slot: 'profile_badge',
    slotLabel: 'Profil Rozeti',
    name: 'Kardan Adam Rozeti',
    description: 'Profilinde ve profil kartında görünen özel kış rozeti.',
    imageUrl: snowmanBadgeImg,
    defaultPoints: 100,
    accentClass:
      'from-blue-500/20 via-indigo-400/15 to-cyan-500/20 border-blue-300/60 dark:border-blue-500/40',
  },
  ice_crystal_effect: {
    code: 'ice_crystal_effect',
    slot: 'avatar_effect',
    slotLabel: 'Avatar Efekti',
    name: 'Buz Kristali Avatar Efekti',
    description: 'Avatarının çevresinde parlayan mavi kristal ışık efekti.',
    imageUrl: iceCrystalEffectImg,
    defaultPoints: 200,
    accentClass:
      'from-cyan-500/25 via-sky-400/20 to-indigo-500/20 border-cyan-300/70 dark:border-cyan-500/50',
  },
  legendary_winter_profile: {
    code: 'legendary_winter_profile',
    slot: 'profile_theme',
    slotLabel: 'Profil Görünümü',
    name: 'Efsanevi Kış Profili',
    description:
      'Profil kapağında ışıklı karlı festival kasabası ve buz mimarisi temalı efsanevi görünüm.',
    imageUrl: legendaryWinterProfileImg,
    defaultPoints: 350,
    accentClass:
      'from-amber-400/18 via-sky-500/22 to-indigo-600/25 border-sky-300/65 dark:border-sky-400/50',
  },
};

export const WINTER_COSMETICS_ORDER: WinterCosmeticCatalogEntry[] = [
  WINTER_COSMETICS_CATALOG.snowy_frame,
  WINTER_COSMETICS_CATALOG.snowman_badge,
  WINTER_COSMETICS_CATALOG.ice_crystal_effect,
  WINTER_COSMETICS_CATALOG.legendary_winter_profile,
];

export const MISSION_KEY_META: Record<
  WinterFestivalMissionKey,
  { label: string; verificationHint: string }
> = {
  send_dm_message: {
    label: 'Arkadaşa Normal Mesaj',
    verificationHint:
      'Kullanıcı başka bir aktif üyeye normal DM mesajı veya fotoğraf gönderdiğinde doğrulanır (gün/kişi bazında tek sefer).',
  },
  send_group_message: {
    label: 'Grup Sohbetinde Mesaj',
    verificationHint:
      'Kullanıcı üyesi olduğu bir grupta normal mesaj paylaştığında doğrulanır (gün/grup bazında tek sefer).',
  },
  personalize_chat: {
    label: 'Sohbet Kişiselleştirme',
    verificationHint:
      'Kullanıcı bir sohbetinin tema rengini değiştirdiğinde doğrulanır.',
  },
  profile_personalization: {
    label: 'Profil Kişiselleştirme',
    verificationHint:
      'Kullanıcı profil adı, biyografi, avatar, tema, ses veya kozmetik ayarını değiştirdiğinde doğrulanır.',
  },
  friend_conversation: {
    label: 'Arkadaşla Normal Sohbet',
    verificationHint:
      'Kullanıcı ile bir arkadaşı birebir sohbette karşılıklı mesajlaştığında doğrulanır.',
  },
};

export interface ChatThemeOption {
  key: ChatThemeKey;
  label: string;
  swatchClass: string;
  viewportClass: string;
}

export const CHAT_THEME_OPTIONS: ChatThemeOption[] = [
  {
    key: 'default',
    label: 'Varsayılan',
    swatchClass: 'bg-slate-200 dark:bg-slate-700',
    viewportClass: 'bg-[#EFF4FB] dark:bg-[#0B1322]',
  },
  {
    key: 'ice_blue',
    label: 'Buz Mavisi',
    swatchClass: 'bg-gradient-to-br from-sky-400 to-blue-600',
    viewportClass:
      'bg-gradient-to-b from-[#EAF6FF] via-[#E3F1FD] to-[#EEF5FD] dark:from-[#081629] dark:via-[#0B1C33] dark:to-[#0A1526]',
  },
  {
    key: 'pine_night',
    label: 'Kış Çamı',
    swatchClass: 'bg-gradient-to-br from-emerald-500 to-teal-700',
    viewportClass:
      'bg-gradient-to-b from-[#EAF7F4] via-[#E6F4F1] to-[#EFF7F5] dark:from-[#071A1A] dark:via-[#0A2022] dark:to-[#08151A]',
  },
  {
    key: 'aurora_violet',
    label: 'Kuzey Işığı',
    swatchClass: 'bg-gradient-to-br from-indigo-500 to-violet-600',
    viewportClass:
      'bg-gradient-to-b from-[#EEF0FF] via-[#ECEEFF] to-[#F2F1FF] dark:from-[#10122A] dark:via-[#131634] dark:to-[#0D1024]',
  },
  {
    key: 'frost_amber',
    label: 'Kış Şöminesi',
    swatchClass: 'bg-gradient-to-br from-amber-400 to-orange-500',
    viewportClass:
      'bg-gradient-to-b from-[#FDF5EB] via-[#FAF1E6] to-[#F7EFE6] dark:from-[#1B1510] dark:via-[#1F1711] dark:to-[#15110E]',
  },
];

export function getChatThemeOption(
  key?: ChatThemeKey | string | null
): ChatThemeOption {
  return (
    CHAT_THEME_OPTIONS.find((item) => item.key === key) ??
    CHAT_THEME_OPTIONS[0]
  );
}

export function isValidChatThemeKey(value: unknown): value is ChatThemeKey {
  return (
    typeof value === 'string' &&
    CHAT_THEME_OPTIONS.some((item) => item.key === value)
  );
}

export function getCosmeticCatalogEntry(
  code?: string | null
): WinterCosmeticCatalogEntry | null {
  if (!code) return null;
  if (code in WINTER_COSMETICS_CATALOG) {
    return WINTER_COSMETICS_CATALOG[code as WinterCosmeticCode];
  }
  return null;
}

export function createFestivalLaunchIdempotencyKey(): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  return `fest-${randomPart}`;
}

function mapFestivalRpcError(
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
    return 'Kar Festivali veritabanı tabloları henüz yüklenmemiş. Lütfen supabase/migrations/20261214_winter_festival_system.sql dosyasını Supabase SQL Editor üzerinden çalıştırın.';
  }
  return raw || fallback;
}

function isMissingFestivalSchema(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  const lower = (error.message ?? '').toLowerCase();
  return (
    error.code === '42883' ||
    error.code === 'PGRST202' ||
    error.code === '42P01' ||
    lower.includes('does not exist') ||
    lower.includes('could not find the function')
  );
}

export async function fetchMyWinterFestivalState(
  eventId?: string | null
): Promise<{ state: WinterFestivalUserState; error: string | null }> {
  const emptyState: WinterFestivalUserState = {
    event: null,
    totalPoints: 0,
    missions: [],
    rewards: [],
    ownedCosmetics: [],
  };
  if (!supabase) {
    return {
      state: emptyState,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  try {
    const { data, error } = await supabase.rpc('get_my_winter_festival_state', {
      p_event_id: eventId ?? null,
    });

    if (error) {
      if (isMissingFestivalSchema(error)) {
        return { state: emptyState, error: null };
      }
      logSupabaseError('get_my_winter_festival_state', error);
      return {
        state: emptyState,
        error: mapFestivalRpcError(error, 'Kar Festivali verileri yüklenemedi.'),
      };
    }

    const row = (data ?? {}) as {
      event?: {
        id: string;
        title: string;
        description: string;
        status: 'active' | 'ended';
        starts_at: string;
        ends_at: string;
        started_at: string | null;
        ended_at: string | null;
      } | null;
      total_points?: number;
      missions?: Array<{
        id: string;
        mission_id: string;
        mission_key: WinterFestivalMissionKey;
        title: string;
        description: string;
        progress_count: number;
        target_count: number;
        points_reward: number;
        is_completed: boolean;
        completed_at: string | null;
        assigned_at: string;
      }>;
      rewards?: Array<{
        id: string;
        cosmetic_code: WinterCosmeticCode;
        cosmetic_slot: WinterCosmeticSlot;
        title: string;
        description: string;
        points_required: number;
        sort_order: number;
        is_claimed: boolean;
        claimed_at: string | null;
        is_owned: boolean;
      }>;
      owned_cosmetics?: Array<{
        cosmetic_code: WinterCosmeticCode;
        cosmetic_slot: WinterCosmeticSlot;
        unlocked_at: string;
      }>;
    };

    return {
      state: {
        event: row.event
          ? {
              id: row.event.id,
              title: row.event.title,
              description: row.event.description,
              status: row.event.status,
              startsAt: row.event.starts_at,
              endsAt: row.event.ends_at,
              startedAt: row.event.started_at,
              endedAt: row.event.ended_at,
            }
          : null,
        totalPoints: Number(row.total_points ?? 0),
        missions: (row.missions ?? []).map((m) => ({
          id: m.id,
          missionId: m.mission_id,
          missionKey: m.mission_key,
          title: m.title,
          description: m.description,
          progressCount: Number(m.progress_count ?? 0),
          targetCount: Number(m.target_count ?? 1),
          pointsReward: Number(m.points_reward ?? 0),
          isCompleted: Boolean(m.is_completed),
          completedAt: m.completed_at ?? null,
          assignedAt: m.assigned_at,
        })),
        rewards: (row.rewards ?? []).map((r) => ({
          id: r.id,
          cosmeticCode: r.cosmetic_code,
          cosmeticSlot: r.cosmetic_slot,
          title: r.title,
          description: r.description,
          pointsRequired: Number(r.points_required ?? 0),
          sortOrder: Number(r.sort_order ?? 0),
          isClaimed: Boolean(r.is_claimed),
          claimedAt: r.claimed_at ?? null,
          isOwned: Boolean(r.is_owned),
        })),
        ownedCosmetics: (row.owned_cosmetics ?? []).map((c) => ({
          cosmeticCode: c.cosmetic_code,
          cosmeticSlot: c.cosmetic_slot,
          unlockedAt: c.unlocked_at,
        })),
      },
      error: null,
    };
  } catch (err) {
    logSupabaseError('fetchMyWinterFestivalState exception', err);
    return {
      state: emptyState,
      error: 'Kar Festivali bilgileri alınırken bağlantı hatası oluştu.',
    };
  }
}

export async function claimWinterFestivalReward(params: {
  eventId: string;
  rewardId: string;
}): Promise<{
  ok: boolean;
  cosmeticCode?: WinterCosmeticCode;
  rewardTitle?: string;
  error: string | null;
}> {
  if (!supabase) {
    return {
      ok: false,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  try {
    const { data, error } = await supabase.rpc('claim_winter_festival_reward', {
      p_event_id: params.eventId,
      p_reward_id: params.rewardId,
    });

    if (error) {
      logSupabaseError('claim_winter_festival_reward', error);
      return {
        ok: false,
        error: mapFestivalRpcError(error, 'Ödül talep edilemedi.'),
      };
    }

    const row = (data ?? {}) as {
      cosmetic_code?: WinterCosmeticCode;
      reward_title?: string;
    };

    return {
      ok: true,
      cosmeticCode: row.cosmetic_code,
      rewardTitle: row.reward_title,
      error: null,
    };
  } catch (err) {
    logSupabaseError('claimWinterFestivalReward exception', err);
    return {
      ok: false,
      error: 'Ödül talep edilirken bağlantı hatası oluştu.',
    };
  }
}

export async function fetchMyWinterCosmetics(): Promise<{
  owned: OwnedWinterCosmetic[];
  equipped: EquippedWinterCosmetics;
  error: string | null;
}> {
  const emptyEquipped: EquippedWinterCosmetics = {
    avatarFrame: null,
    profileBadge: null,
    avatarEffect: null,
    profileTheme: null,
  };
  if (!supabase) {
    return {
      owned: [],
      equipped: emptyEquipped,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  try {
    const { data, error } = await supabase.rpc('get_my_winter_cosmetics');
    if (error) {
      if (isMissingFestivalSchema(error)) {
        return { owned: [], equipped: emptyEquipped, error: null };
      }
      logSupabaseError('get_my_winter_cosmetics', error);
      return {
        owned: [],
        equipped: emptyEquipped,
        error: mapFestivalRpcError(error, 'Kozmetikler yüklenemedi.'),
      };
    }

    const row = (data ?? {}) as {
      owned?: Array<{
        cosmetic_code: WinterCosmeticCode;
        cosmetic_slot: WinterCosmeticSlot;
        unlocked_at: string;
      }>;
      equipped?: {
        avatar_frame?: WinterCosmeticCode | null;
        profile_badge?: WinterCosmeticCode | null;
        avatar_effect?: WinterCosmeticCode | null;
        profile_theme?: WinterCosmeticCode | null;
      };
    };

    return {
      owned: (row.owned ?? []).map((c) => ({
        cosmeticCode: c.cosmetic_code,
        cosmeticSlot: c.cosmetic_slot,
        unlockedAt: c.unlocked_at,
      })),
      equipped: {
        avatarFrame: row.equipped?.avatar_frame ?? null,
        profileBadge: row.equipped?.profile_badge ?? null,
        avatarEffect: row.equipped?.avatar_effect ?? null,
        profileTheme: row.equipped?.profile_theme ?? null,
      },
      error: null,
    };
  } catch (err) {
    logSupabaseError('fetchMyWinterCosmetics exception', err);
    return {
      owned: [],
      equipped: emptyEquipped,
      error: 'Kozmetikler yüklenirken bağlantı hatası oluştu.',
    };
  }
}

export async function equipWinterCosmetic(params: {
  slot: WinterCosmeticSlot;
  cosmeticCode: WinterCosmeticCode | null;
}): Promise<{
  equipped: EquippedWinterCosmetics | null;
  error: string | null;
}> {
  if (!supabase) {
    return {
      equipped: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  try {
    const { data, error } = await supabase.rpc('equip_winter_cosmetic', {
      p_slot: params.slot,
      p_cosmetic_code: params.cosmeticCode,
    });

    if (error) {
      logSupabaseError('equip_winter_cosmetic', error);
      return {
        equipped: null,
        error: mapFestivalRpcError(error, 'Kozmetik güncellenemedi.'),
      };
    }

    const row = (data ?? {}) as {
      equipped?: {
        avatar_frame?: WinterCosmeticCode | null;
        profile_badge?: WinterCosmeticCode | null;
        avatar_effect?: WinterCosmeticCode | null;
        profile_theme?: WinterCosmeticCode | null;
      };
    };

    return {
      equipped: {
        avatarFrame: row.equipped?.avatar_frame ?? null,
        profileBadge: row.equipped?.profile_badge ?? null,
        avatarEffect: row.equipped?.avatar_effect ?? null,
        profileTheme: row.equipped?.profile_theme ?? null,
      },
      error: null,
    };
  } catch (err) {
    logSupabaseError('equipWinterCosmetic exception', err);
    return {
      equipped: null,
      error: 'Kozmetik ayarlanırken bağlantı hatası oluştu.',
    };
  }
}

export async function fetchMyConversationThemes(): Promise<
  Record<string, ChatThemeKey>
> {
  if (!supabase) return {};
  try {
    const { data, error } = await supabase.rpc('get_my_conversation_themes');
    if (error) {
      if (!isMissingFestivalSchema(error)) {
        logSupabaseError('get_my_conversation_themes', error);
      }
      return {};
    }
    const map: Record<string, ChatThemeKey> = {};
    for (const row of (data as Array<{
      conversation_id: string;
      chat_theme: ChatThemeKey;
    }> | null) ?? []) {
      if (row.conversation_id && row.chat_theme) {
        map[row.conversation_id] = row.chat_theme;
      }
    }
    return map;
  } catch {
    return {};
  }
}

export async function setConversationChatTheme(params: {
  conversationId: string;
  chatTheme: ChatThemeKey;
}): Promise<{ chatTheme: ChatThemeKey | null; error: string | null }> {
  if (!supabase) {
    return {
      chatTheme: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }
  try {
    const { data, error } = await supabase.rpc('set_conversation_chat_theme', {
      p_conversation_id: params.conversationId,
      p_chat_theme: params.chatTheme,
    });
    if (error) {
      logSupabaseError('set_conversation_chat_theme', error);
      return {
        chatTheme: null,
        error: mapFestivalRpcError(error, 'Sohbet teması kaydedilemedi.'),
      };
    }
    return {
      chatTheme: (typeof data === 'string'
        ? data
        : params.chatTheme) as ChatThemeKey,
      error: null,
    };
  } catch (err) {
    logSupabaseError('setConversationChatTheme exception', err);
    return {
      chatTheme: null,
      error: 'Sohbet teması güncellenirken bağlantı hatası oluştu.',
    };
  }
}

export async function recordProfilePreferencePersonalization(
  settingKey: 'theme_mode' | 'sent_sound' | 'received_sound'
): Promise<void> {
  if (!supabase) return;
  try {
    await supabase.rpc('record_profile_preference_personalization', {
      p_setting_key: settingKey,
    });
  } catch {
    // Sessizce yoksay (aktif festival yoksa veya şema henüz yoksa akışı bozma)
  }
}

// ---------------------------------------------------------------------
// Resmî @talko Kar Festivali Yönetim Fonksiyonları
// ---------------------------------------------------------------------
export async function fetchOfficialWinterFestivalDashboard(): Promise<{
  events: WinterFestivalAdminEvent[];
  error: string | null;
}> {
  if (!supabase) {
    return {
      events: [],
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  try {
    const { data, error } = await supabase.rpc(
      'official_get_winter_festival_dashboard'
    );
    if (error) {
      logSupabaseError('official_get_winter_festival_dashboard', error);
      return {
        events: [],
        error: mapFestivalRpcError(
          error,
          'Kar Festivali yönetim verileri yüklenemedi.'
        ),
      };
    }

    const rawEvents = ((data as { events?: unknown[] } | null)?.events ??
      []) as Array<{
      id: string;
      title: string;
      description: string;
      status: 'draft' | 'active' | 'ended';
      starts_at: string;
      ends_at: string;
      started_at: string | null;
      ended_at: string | null;
      announcement_id: string | null;
      created_at: string;
      updated_at: string;
      stats: {
        participant_count: number;
        assigned_missions_count: number;
        completed_missions_count: number;
        total_points_awarded: number;
        total_claims_count: number;
      };
      missions: Array<{
        id: string;
        event_id: string;
        mission_key: WinterFestivalMissionKey;
        title: string;
        description: string;
        points: number;
        target_count: number;
        is_active: boolean;
        sort_order: number;
        assigned_count: number;
        completed_count: number;
      }>;
      rewards: Array<{
        id: string;
        event_id: string;
        cosmetic_code: WinterCosmeticCode;
        cosmetic_slot: WinterCosmeticSlot;
        title: string;
        description: string;
        points_required: number;
        sort_order: number;
        claims_count: number;
      }>;
    }>;

    return {
      events: rawEvents.map((e) => ({
        id: e.id,
        title: e.title,
        description: e.description,
        status: e.status,
        startsAt: e.starts_at,
        endsAt: e.ends_at,
        startedAt: e.started_at,
        endedAt: e.ended_at,
        announcementId: e.announcement_id,
        createdAt: e.created_at,
        updatedAt: e.updated_at,
        stats: {
          participantCount: Number(e.stats?.participant_count ?? 0),
          assignedMissionsCount: Number(e.stats?.assigned_missions_count ?? 0),
          completedMissionsCount: Number(e.stats?.completed_missions_count ?? 0),
          totalPointsAwarded: Number(e.stats?.total_points_awarded ?? 0),
          totalClaimsCount: Number(e.stats?.total_claims_count ?? 0),
        },
        missions: (e.missions ?? []).map((m) => ({
          id: m.id,
          eventId: m.event_id,
          missionKey: m.mission_key,
          title: m.title,
          description: m.description,
          points: Number(m.points ?? 0),
          targetCount: Number(m.target_count ?? 1),
          isActive: Boolean(m.is_active),
          sortOrder: Number(m.sort_order ?? 0),
          assignedCount: Number(m.assigned_count ?? 0),
          completedCount: Number(m.completed_count ?? 0),
        })),
        rewards: (e.rewards ?? []).map((r) => ({
          id: r.id,
          eventId: r.event_id,
          cosmeticCode: r.cosmetic_code,
          cosmeticSlot: r.cosmetic_slot,
          title: r.title,
          description: r.description,
          pointsRequired: Number(r.points_required ?? 0),
          sortOrder: Number(r.sort_order ?? 0),
          claimsCount: Number(r.claims_count ?? 0),
        })),
      })),
      error: null,
    };
  } catch (err) {
    logSupabaseError('fetchOfficialWinterFestivalDashboard exception', err);
    return {
      events: [],
      error: 'Kar Festivali yönetim paneli yüklenirken bağlantı hatası oluştu.',
    };
  }
}

export async function upsertOfficialWinterFestivalEvent(params: {
  eventId?: string | null;
  title: string;
  description: string;
  startsAt: string;
  endsAt: string;
}): Promise<{ eventId: string | null; error: string | null }> {
  if (!supabase) {
    return {
      eventId: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  try {
    const { data, error } = await supabase.rpc(
      'official_upsert_winter_festival_event',
      {
        p_event_id: params.eventId ?? null,
        p_title: params.title,
        p_description: params.description,
        p_starts_at: params.startsAt,
        p_ends_at: params.endsAt,
      }
    );
    if (error) {
      logSupabaseError('official_upsert_winter_festival_event', error);
      return {
        eventId: null,
        error: mapFestivalRpcError(error, 'Etkinlik kaydedilemedi.'),
      };
    }
    return {
      eventId: typeof data === 'string' ? data : null,
      error: null,
    };
  } catch (err) {
    logSupabaseError('upsertOfficialWinterFestivalEvent exception', err);
    return {
      eventId: null,
      error: 'Etkinlik kaydedilirken bağlantı hatası oluştu.',
    };
  }
}

export async function upsertOfficialWinterFestivalMission(params: {
  eventId: string;
  missionId?: string | null;
  missionKey: WinterFestivalMissionKey;
  title: string;
  description: string;
  points: number;
  targetCount: number;
  isActive: boolean;
}): Promise<{ missionId: string | null; error: string | null }> {
  if (!supabase) {
    return {
      missionId: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }
  try {
    const { data, error } = await supabase.rpc(
      'official_upsert_winter_festival_mission',
      {
        p_event_id: params.eventId,
        p_mission_id: params.missionId ?? null,
        p_mission_key: params.missionKey,
        p_title: params.title,
        p_description: params.description,
        p_points: params.points,
        p_target_count: params.targetCount,
        p_is_active: params.isActive,
      }
    );
    if (error) {
      logSupabaseError('official_upsert_winter_festival_mission', error);
      return {
        missionId: null,
        error: mapFestivalRpcError(error, 'Görev kaydedilemedi.'),
      };
    }
    return {
      missionId: typeof data === 'string' ? data : null,
      error: null,
    };
  } catch (err) {
    logSupabaseError('upsertOfficialWinterFestivalMission exception', err);
    return {
      missionId: null,
      error: 'Görev kaydedilirken bağlantı hatası oluştu.',
    };
  }
}

export async function deleteOfficialWinterFestivalMission(
  missionId: string
): Promise<{ error: string | null }> {
  if (!supabase) {
    return { error: 'Supabase bağlantısı henüz yapılandırılmadı.' };
  }
  try {
    const { error } = await supabase.rpc(
      'official_delete_winter_festival_mission',
      { p_mission_id: missionId }
    );
    if (error) {
      logSupabaseError('official_delete_winter_festival_mission', error);
      return { error: mapFestivalRpcError(error, 'Görev silinemedi.') };
    }
    return { error: null };
  } catch (err) {
    logSupabaseError('deleteOfficialWinterFestivalMission exception', err);
    return { error: 'Görev silinirken bağlantı hatası oluştu.' };
  }
}

export async function upsertOfficialWinterFestivalReward(params: {
  rewardId: string;
  title: string;
  description: string;
  pointsRequired: number;
}): Promise<{ error: string | null }> {
  if (!supabase) {
    return { error: 'Supabase bağlantısı henüz yapılandırılmadı.' };
  }
  try {
    const { error } = await supabase.rpc(
      'official_upsert_winter_festival_reward',
      {
        p_reward_id: params.rewardId,
        p_title: params.title,
        p_description: params.description,
        p_points_required: params.pointsRequired,
      }
    );
    if (error) {
      logSupabaseError('official_upsert_winter_festival_reward', error);
      return {
        error: mapFestivalRpcError(error, 'Ödül ayarları güncellenemedi.'),
      };
    }
    return { error: null };
  } catch (err) {
    logSupabaseError('upsertOfficialWinterFestivalReward exception', err);
    return { error: 'Ödül güncellenirken bağlantı hatası oluştu.' };
  }
}

export async function distributeOfficialWinterFestivalMissions(
  eventId: string
): Promise<{
  newlyAssignedUsers: number;
  newlyAssignedMissions: number;
  error: string | null;
}> {
  if (!supabase) {
    return {
      newlyAssignedUsers: 0,
      newlyAssignedMissions: 0,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }
  try {
    const { data, error } = await supabase.rpc(
      'official_distribute_winter_festival_missions',
      { p_event_id: eventId }
    );
    if (error) {
      logSupabaseError('official_distribute_winter_festival_missions', error);
      return {
        newlyAssignedUsers: 0,
        newlyAssignedMissions: 0,
        error: mapFestivalRpcError(error, 'Görev dağıtımı yapılamadı.'),
      };
    }
    const row = (data ?? {}) as {
      newly_assigned_users?: number;
      newly_assigned_missions?: number;
    };
    return {
      newlyAssignedUsers: Number(row.newly_assigned_users ?? 0),
      newlyAssignedMissions: Number(row.newly_assigned_missions ?? 0),
      error: null,
    };
  } catch (err) {
    logSupabaseError(
      'distributeOfficialWinterFestivalMissions exception',
      err
    );
    return {
      newlyAssignedUsers: 0,
      newlyAssignedMissions: 0,
      error: 'Görev dağıtımı sırasında bağlantı hatası oluştu.',
    };
  }
}

export async function launchOfficialWinterFestival(params: {
  eventId: string;
  idempotencyKey: string;
  announcementBody: string;
  onProgress?: (progress: AnnouncementProgress) => void;
}): Promise<{ result: AnnouncementSendResult | null; error: string | null }> {
  if (!supabase) {
    return {
      result: null,
      error: 'Supabase bağlantısı henüz yapılandırılmadı.',
    };
  }

  try {
    const { data: prepData, error: prepError } = await supabase.rpc(
      'official_launch_winter_festival',
      {
        p_event_id: params.eventId,
        p_idempotency_key: params.idempotencyKey,
        p_announcement_body: params.announcementBody,
      }
    );

    if (prepError) {
      logSupabaseError('official_launch_winter_festival', prepError);
      return {
        result: null,
        error: mapFestivalRpcError(
          prepError,
          'Kar Festivali başlatılamadı.'
        ),
      };
    }

    const prep = prepData as {
      announcement_id: string | null;
      already_completed: boolean;
      status: AnnouncementSendResult['status'];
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

    if (
      !prep.announcement_id ||
      prep.already_completed ||
      recipientIds.length === 0
    ) {
      return {
        result: {
          announcementId: prep.announcement_id ?? '',
          alreadyCompleted: true,
          totalRecipients,
          sentCount: totalSent,
          failedCount: totalFailed,
          status: finalStatus ?? 'completed',
          failures: [],
        },
        error: null,
      };
    }

    const CHUNK_SIZE = 50;
    for (let i = 0; i < recipientIds.length; i += CHUNK_SIZE) {
      const chunk = recipientIds.slice(i, i + CHUNK_SIZE);
      const { data: chunkData, error: chunkError } = await supabase.rpc(
        'official_send_announcement_chunk',
        {
          p_announcement_id: prep.announcement_id,
          p_recipient_ids: chunk,
        }
      );

      if (chunkError) {
        logSupabaseError('official_send_announcement_chunk', chunkError);
        return {
          result: {
            announcementId: prep.announcement_id,
            alreadyCompleted: false,
            totalRecipients,
            sentCount: totalSent,
            failedCount: totalFailed,
            status: 'partial_failed',
            failures: allFailures,
          },
          error: mapFestivalRpcError(
            chunkError,
            'Festival duyurusu gönderilirken hata oluştu.'
          ),
        };
      }

      const chunkResult = chunkData as {
        total_sent: number;
        total_failed: number;
        status: AnnouncementSendResult['status'];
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
        announcementId: prep.announcement_id,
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
    logSupabaseError('launchOfficialWinterFestival exception', err);
    return {
      result: null,
      error: 'Kar Festivali başlatılırken bağlantı hatası oluştu.',
    };
  }
}

export async function endOfficialWinterFestival(
  eventId: string
): Promise<{ error: string | null }> {
  if (!supabase) {
    return { error: 'Supabase bağlantısı henüz yapılandırılmadı.' };
  }
  try {
    const { error } = await supabase.rpc('official_end_winter_festival', {
      p_event_id: eventId,
    });
    if (error) {
      logSupabaseError('official_end_winter_festival', error);
      return { error: mapFestivalRpcError(error, 'Etkinlik bitirilemedi.') };
    }
    return { error: null };
  } catch (err) {
    logSupabaseError('endOfficialWinterFestival exception', err);
    return { error: 'Etkinlik sonlandırılırken bağlantı hatası oluştu.' };
  }
}
