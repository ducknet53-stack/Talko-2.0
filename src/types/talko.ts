export type ActiveTab = 'chats' | 'users';

export type ThemeMode = 'light' | 'dark';

export type ModalKind = 'new-group' | null;

export type UserRole = 'user' | 'moderator' | 'admin';

export type AccountType = 'standard' | 'official';

export type MessageDeliveryStatus = 'sending' | 'sent' | 'failed';

export type MessageType = 'text' | 'image' | 'voice' | 'system';

export type GroupMemberRole = 'member' | 'co_admin';

export type GroupSystemEventKind =
  | 'member_removed'
  | 'member_joined'
  | 'member_left'
  | 'co_admin_promoted'
  | 'co_admin_demoted'
  | 'admin_transferred';

export interface GroupSystemEventPayload {
  kind: GroupSystemEventKind;
  actor_id?: string | null;
  actor_name?: string | null;
  target_id?: string | null;
  target_name?: string | null;
}

export type GiftCode = 'snow_surprise' | 'new_year_surprise';

export type GiftRewardCode =
  | 'ice_crystal'
  | 'mini_snowman'
  | 'legendary_ice_crown'
  | 'fireworks'
  | 'new_year_tree'
  | 'golden_star'
  | 'crown_2027';

export type GiftRewardRarity = 'Yaygın' | 'Ender' | 'Nadir' | 'Efsanevi';

export interface OfficialGiftDeliveryState {
  id: string;
  campaignId: string;
  senderId: string;
  recipientId: string;
  conversationId: string | null;
  giftCode: GiftCode;
  customMessage: string;
  deliveryStatus: 'sent' | 'failed';
  isOpened: boolean;
  openedAt: string | null;
  unlockAt?: string | null;
  rewardCode: GiftRewardCode | null;
  rewardName: string | null;
  rewardRarity: GiftRewardRarity | null;
  createdAt: string;
}

export interface PublicGiftShowcaseItem {
  rewardCode: GiftRewardCode;
  rewardName: string;
  rewardRarity: GiftRewardRarity;
  quantity: number;
}

export interface UserRewardShareState {
  id: string;
  senderId: string;
  recipientId: string;
  conversationId: string;
  rewardCode: GiftRewardCode;
  rewardName: string;
  rewardRarity: GiftRewardRarity;
  createdAt: string;
}

export interface UserRewardInventoryItem {
  rewardCode: GiftRewardCode;
  rewardName: string;
  rewardRarity: GiftRewardRarity;
  quantity: number;
  updatedAt: string;
}

export interface GiftOpenResult {
  giftDeliveryId: string;
  giftCode?: GiftCode;
  alreadyOpened: boolean;
  isOpened: boolean;
  openedAt: string;
  rewardCode: GiftRewardCode;
  rewardName: string;
  rewardRarity: GiftRewardRarity;
  inventoryQuantity: number;
}

export interface SendRewardToFriendResult {
  shareId: string;
  conversationId: string;
  messageId: string;
  rewardCode: GiftRewardCode;
  rewardName: string;
  rewardRarity: GiftRewardRarity;
  remainingQuantity: number;
  message: MessageRecord;
}

export interface ChatMessageItem {
  id: string;
  conversationId?: string;
  senderId?: string;
  body: string;
  messageType?: MessageType;
  mediaPath?: string | null;
  mediaUrl?: string | null;
  mediaMime?: string | null;
  mediaSize?: number | null;
  mediaDurationMs?: number | null;
  isAiMessage?: boolean;
  aiRequestId?: string | null;
  aiModel?: string | null;
  aiMetadata?: Record<string, unknown> | null;
  systemEvent?: GroupSystemEventPayload | null;
  isAnnouncement?: boolean;
  announcementId?: string | null;
  giftDeliveryId?: string | null;
  rewardShareId?: string | null;
  festivalEventId?: string | null;
  giftDelivery?: OfficialGiftDeliveryState | null;
  rewardShare?: UserRewardShareState | null;
  timestamp: string;
  createdAt?: string;
  editedAt?: string | null;
  deletedAt?: string | null;
  deletedBy?: string | null;
  direction: 'outgoing' | 'incoming';
  status?: MessageDeliveryStatus;
}

export interface MessageRecord {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  message_type?: MessageType;
  media_path?: string | null;
  media_url?: string | null;
  media_mime?: string | null;
  media_size?: number | null;
  media_duration_ms?: number | null;
  is_ai_message?: boolean;
  ai_request_id?: string | null;
  ai_model?: string | null;
  ai_metadata?: Record<string, unknown> | null;
  system_event?: GroupSystemEventPayload | null;
  is_announcement?: boolean;
  announcement_id?: string | null;
  gift_delivery_id?: string | null;
  reward_share_id?: string | null;
  festival_event_id?: string | null;
  gift_delivery?: OfficialGiftDeliveryState | null;
  reward_share?: UserRewardShareState | null;
  edited_at?: string | null;
  deleted_at?: string | null;
  deleted_by?: string | null;
  created_at: string;
}

export type AnnouncementAudienceMode = 'all' | 'selected';

export interface AnnouncementRecipientOption {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  isVerified: boolean;
  lastSeenAt: string | null;
}

export interface AnnouncementFailureItem {
  recipientId: string;
  username: string;
  displayName: string;
  error: string;
}

export interface AnnouncementProgress {
  sentCount: number;
  failedCount: number;
  totalRecipients: number;
}

export interface AnnouncementSendResult {
  announcementId: string;
  alreadyCompleted: boolean;
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  status: 'pending' | 'sending' | 'completed' | 'partial_failed' | 'failed';
  failures: AnnouncementFailureItem[];
}

export interface GiftSendResult {
  campaignId: string;
  alreadyCompleted: boolean;
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  status: 'pending' | 'sending' | 'completed' | 'partial_failed' | 'failed';
  failures: AnnouncementFailureItem[];
}

export type WinterCosmeticCode =
  | 'snowy_frame'
  | 'snowman_badge'
  | 'ice_crystal_effect'
  | 'legendary_winter_profile';

export type WinterCosmeticSlot =
  | 'avatar_frame'
  | 'profile_badge'
  | 'avatar_effect'
  | 'profile_theme';

export type ChatThemeKey =
  | 'default'
  | 'ice_blue'
  | 'pine_night'
  | 'aurora_violet'
  | 'frost_amber';

export interface ChatWallpaperSettings {
  /** Karartma / arka plan koyuluk oranı (0 = orijinal, 80 = koyu) */
  dim: number;
  /** Yakınlaştırma oranı (1.0 - 3.0) */
  zoom: number;
  /** Yatay odak yüzdesi (0 - 100) */
  posX: number;
  /** Dikey odak yüzdesi (0 - 100) */
  posY: number;
}

export interface ConversationWallpaper {
  path: string;
  settings: ChatWallpaperSettings;
}

export interface EquippedWinterCosmetics {
  avatarFrame: WinterCosmeticCode | null;
  profileBadge: WinterCosmeticCode | null;
  avatarEffect: WinterCosmeticCode | null;
  profileTheme: WinterCosmeticCode | null;
}

export interface UserDirectoryItem {
  id: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  about?: string | null;
  role?: UserRole;
  isVerified?: boolean;
  isOfficial?: boolean;
  accountType?: AccountType;
  equippedAvatarFrame?: WinterCosmeticCode | null;
  equippedProfileBadge?: WinterCosmeticCode | null;
  equippedAvatarEffect?: WinterCosmeticCode | null;
  equippedProfileTheme?: WinterCosmeticCode | null;
  createdAt?: string | null;
  lastSeenAt?: string | null;
  isBanned?: boolean;
  isDeleted?: boolean;
}

export interface ProfileRecord {
  id: string;
  username: string;
  display_name: string;
  about: string;
  avatar_url: string | null;
  role?: UserRole;
  is_verified?: boolean;
  is_official?: boolean;
  account_type?: AccountType;
  equipped_avatar_frame?: WinterCosmeticCode | null;
  equipped_profile_badge?: WinterCosmeticCode | null;
  equipped_avatar_effect?: WinterCosmeticCode | null;
  equipped_profile_theme?: WinterCosmeticCode | null;
  verified_at?: string | null;
  verified_by?: string | null;
  last_seen_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export type WinterFestivalMissionKey =
  | 'send_dm_message'
  | 'send_group_message'
  | 'personalize_chat'
  | 'profile_personalization'
  | 'friend_conversation';

export type WinterFestivalEventStatus = 'draft' | 'active' | 'ended';

export interface WinterFestivalUserMission {
  id: string;
  missionId: string;
  missionKey: WinterFestivalMissionKey;
  title: string;
  description: string;
  progressCount: number;
  targetCount: number;
  pointsReward: number;
  isCompleted: boolean;
  completedAt: string | null;
  assignedAt: string;
}

export interface WinterFestivalRewardItem {
  id: string;
  cosmeticCode: WinterCosmeticCode;
  cosmeticSlot: WinterCosmeticSlot;
  title: string;
  description: string;
  pointsRequired: number;
  sortOrder: number;
  isClaimed: boolean;
  claimedAt: string | null;
  isOwned: boolean;
}

export interface OwnedWinterCosmetic {
  cosmeticCode: WinterCosmeticCode;
  cosmeticSlot: WinterCosmeticSlot;
  unlockedAt: string;
}

export interface WinterFestivalPublicEvent {
  id: string;
  title: string;
  description: string;
  status: 'active' | 'ended';
  startsAt: string;
  endsAt: string;
  startedAt: string | null;
  endedAt: string | null;
}

export interface WinterFestivalUserState {
  event: WinterFestivalPublicEvent | null;
  totalPoints: number;
  missions: WinterFestivalUserMission[];
  rewards: WinterFestivalRewardItem[];
  ownedCosmetics: OwnedWinterCosmetic[];
}

export interface WinterFestivalAdminMission {
  id: string;
  eventId: string;
  missionKey: WinterFestivalMissionKey;
  title: string;
  description: string;
  points: number;
  targetCount: number;
  isActive: boolean;
  sortOrder: number;
  assignedCount: number;
  completedCount: number;
}

export interface WinterFestivalAdminReward {
  id: string;
  eventId: string;
  cosmeticCode: WinterCosmeticCode;
  cosmeticSlot: WinterCosmeticSlot;
  title: string;
  description: string;
  pointsRequired: number;
  sortOrder: number;
  claimsCount: number;
}

export interface WinterFestivalAdminEvent {
  id: string;
  title: string;
  description: string;
  status: WinterFestivalEventStatus;
  startsAt: string;
  endsAt: string;
  startedAt: string | null;
  endedAt: string | null;
  announcementId: string | null;
  createdAt: string;
  updatedAt: string;
  stats: {
    participantCount: number;
    assignedMissionsCount: number;
    completedMissionsCount: number;
    totalPointsAwarded: number;
    totalClaimsCount: number;
  };
  missions: WinterFestivalAdminMission[];
  rewards: WinterFestivalAdminReward[];
}

export interface ConversationParticipantReceipt {
  userId: string;
  groupRole?: GroupMemberRole;
  joinedAt: string | null;
  lastDeliveredAt: string | null;
  lastReadAt: string | null;
}

export interface ChatSummary {
  id: string;
  displayName: string;
  username?: string;
  otherUserId?: string | null;
  otherAbout?: string | null;
  otherLastSeenAt?: string | null;
  otherIsVerified?: boolean;
  otherIsBanned?: boolean;
  otherIsOfficial?: boolean;
  otherAccountType?: AccountType;
  avatarUrl: string | null;
  lastMessagePreview: string | null;
  lastMessageAt: string | null;
  lastMessageAtIso?: string | null;
  unreadCount: number;
  isGroup: boolean;
}

export interface ActiveBanInfo {
  id: string;
  reason: string;
  durationMinutes: number | null;
  isPermanent: boolean;
  createdAt: string;
  expiresAt: string | null;
  bannedByName: string;
}

export interface ActiveMuteInfo {
  id: string;
  reason: string;
  durationMinutes: number | null;
  isPermanent: boolean;
  createdAt: string;
  expiresAt: string | null;
  mutedByName: string;
}

export interface MyModerationStatus {
  role: UserRole;
  isVerified: boolean;
  isOfficial: boolean;
  accountType: AccountType;
  verifiedBadgeUrl: string | null;
  activeBan: ActiveBanInfo | null;
  activeMute: ActiveMuteInfo | null;
}

export interface StaffManagedUser {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  role: UserRole;
  isVerified: boolean;
  isOfficial: boolean;
  accountType: AccountType;
  lastSeenAt: string | null;
  createdAt: string | null;
  email: string | null;
  activeBanId: string | null;
  banReason: string | null;
  banCreatedAt: string | null;
  banExpiresAt: string | null;
  banIsPermanent: boolean;
  bannedByName: string | null;
  activeMuteId: string | null;
  muteReason: string | null;
  muteCreatedAt: string | null;
  muteExpiresAt: string | null;
  muteIsPermanent: boolean;
  mutedByName: string | null;
}

export type ModerationReportStatus = 'pending' | 'reviewed' | 'dismissed';

export interface ModerationReportItem {
  id: string;
  reporterId: string;
  reporterName: string;
  reporterUsername: string;
  reportedUserId: string;
  reportedName: string;
  reportedUsername: string;
  conversationId: string | null;
  conversationTitle: string;
  isGroup: boolean;
  messageId: string | null;
  messageExcerpt: string;
  messageDeleted: boolean;
  reason: string;
  status: ModerationReportStatus;
  reviewedBy: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
}

export interface ChatLogEntry {
  messageId: string;
  conversationId: string;
  isGroup: boolean;
  conversationLabel: string;
  senderId: string | null;
  senderName: string;
  senderUsername: string;
  senderIsVerified: boolean;
  body: string;
  messageType: MessageType;
  hasMedia: boolean;
  editedAt: string | null;
  deletedAt: string | null;
  deletedBy: string | null;
  deletedByName: string | null;
  createdAt: string;
}

export type AdminChatLogTypeFilter = 'all' | 'dm' | 'group';

export interface AdminChatLogParticipant {
  id: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  isVerified: boolean;
  isGroupAdmin: boolean;
}

export interface AdminChatLogConversation {
  conversationId: string;
  isGroup: boolean;
  title: string | null;
  avatarUrl: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  lastMessageText: string | null;
  lastMessageAt: string | null;
  lastMessageSenderName: string | null;
  messageCount: number;
  memberCount: number;
  participants: AdminChatLogParticipant[];
}

export interface AdminChatLogMessage {
  messageId: string;
  conversationId: string;
  senderId: string | null;
  senderName: string;
  senderUsername: string;
  senderAvatarUrl: string | null;
  senderIsVerified: boolean;
  body: string;
  messageType: MessageType;
  hasMedia: boolean;
  mediaPath: string | null;
  mediaUrl: string | null;
  editedAt: string | null;
  deletedAt: string | null;
  deletedBy: string | null;
  deletedByName: string | null;
  createdAt: string;
}

export type AuditEventType =
  | 'message_sent'
  | 'message_edited'
  | 'message_deleted'
  | 'user_banned'
  | 'user_unbanned'
  | 'user_muted'
  | 'user_unmuted'
  | 'verified_granted'
  | 'verified_revoked'
  | 'badge_asset_updated'
  | 'moderator_assigned'
  | 'moderator_revoked'
  | 'report_created'
  | 'report_reviewed';

export interface AuditLogEntry {
  id: string;
  eventType: AuditEventType;
  actorId: string | null;
  actorName: string;
  actorUsername: string;
  actorRole: UserRole;
  targetUserId: string | null;
  targetName: string | null;
  targetUsername: string | null;
  conversationId: string | null;
  targetMessageId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface TalkoAiActionPayload {
  type: 'bio_draft' | 'message_draft' | 'poll_draft' | 'group_activity';
  title?: string;
  bio?: string;
  text?: string;
  question?: string;
  options?: string[];
  description?: string;
}

export interface TalkoAiConfig {
  id: number;
  avatar_url: string | null;
  avatar_path: string | null;
  avatar_version: number;
  updated_by?: string | null;
  updated_at?: string;
}

export interface TalkoAiStatus {
  configured: boolean;
  visionSupported: boolean;
  imageGenerationAvailable: boolean;
  dailyQuotaLimit: number;
  dailyQuotaUsed: number;
  dailyQuotaRemaining: number;
  isFounder: boolean;
}

export interface TalkoAiDmMessage {
  id: string;
  user_id: string;
  role: 'user' | 'assistant';
  body: string;
  media_path?: string | null;
  media_mime?: string | null;
  ai_request_id?: string | null;
  ai_model?: string | null;
  ai_metadata?: { action?: TalkoAiActionPayload | null } | null;
  created_at: string;
}

export interface TalkoAiMemoryItem {
  id: string;
  scope: 'personal' | 'group';
  user_id: string | null;
  conversation_id: string | null;
  content: string;
  created_by: string | null;
  created_at: string;
}

export interface GroupAiStreamState {
  conversationId: string;
  requestId: string;
  phase: 'preparing' | 'streaming' | 'error';
  text: string;
  lastSeq: number;
  model?: string;
  error?: string | null;
  updatedAt: number;
}

