export type ActiveTab = 'chats' | 'users';

export type ThemeMode = 'light' | 'dark';

export type ModalKind = 'new-group' | null;

export type UserRole = 'user' | 'moderator' | 'admin';

export type AccountType = 'standard' | 'official';

export type MessageDeliveryStatus = 'sending' | 'sent' | 'failed';

export type MessageType = 'text' | 'image';

export type GiftCode = 'snow_surprise';

export type GiftRewardCode =
  | 'ice_crystal'
  | 'mini_snowman'
  | 'legendary_ice_crown';

export type GiftRewardRarity = 'Ender' | 'Nadir' | 'Efsanevi';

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
  rewardCode: GiftRewardCode | null;
  rewardName: string | null;
  rewardRarity: GiftRewardRarity | null;
  createdAt: string;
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
  isAnnouncement?: boolean;
  announcementId?: string | null;
  giftDeliveryId?: string | null;
  rewardShareId?: string | null;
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
  is_announcement?: boolean;
  announcement_id?: string | null;
  gift_delivery_id?: string | null;
  reward_share_id?: string | null;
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
  createdAt?: string | null;
  lastSeenAt?: string | null;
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
  verified_at?: string | null;
  verified_by?: string | null;
  last_seen_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface ConversationParticipantReceipt {
  userId: string;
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
