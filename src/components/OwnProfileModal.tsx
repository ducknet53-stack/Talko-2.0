import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Camera,
  CheckCircle2,
  Eye,
  Gift,
  Loader2,
  LogOut,
  Megaphone,
  Moon,
  Pencil,
  RefreshCw,
  Search,
  SendHorizontal,
  Shield,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Sun,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  fetchMyRewardInventory,
  getRewardCatalogEntry,
  sendInventoryRewardToFriend,
} from '../lib/gifts';
import { ALLOWED_IMAGE_ACCEPT, MAX_IMAGE_SIZE_LABEL } from '../lib/media';
import {
  removeOwnAvatar,
  uploadOwnAvatar,
  upsertOwnProfile,
} from '../lib/profiles';
import {
  equipWinterCosmetic,
  fetchMyWinterCosmetics,
  getCosmeticCatalogEntry,
} from '../lib/winterFestival';
import type {
  EquippedWinterCosmetics,
  OwnedWinterCosmetic,
  ProfileRecord,
  SendRewardToFriendResult,
  ThemeMode,
  UserDirectoryItem,
  UserRewardInventoryItem,
  UserRole,
  WinterCosmeticCode,
  WinterCosmeticSlot,
} from '../types/talko';
import { OfficialBadge } from './OfficialBadge';
import { UserAvatar } from './UserAvatar';
import { VerifiedBadge } from './VerifiedBadge';
import {
  CosmeticAvatarFrame,
  CosmeticProfileBadge,
  CosmeticProfileCover,
} from './WinterCosmeticDecor';
import {
  WinterRewardPreviewModal,
  type WinterRewardPreviewItem,
} from './WinterRewardPreviewModal';

interface OwnProfileModalProps {
  open: boolean;
  onClose: () => void;
  userId: string;
  userEmail: string | null;
  profile: ProfileRecord | null;
  profileError: string | null;
  userRole?: UserRole;
  isVerified?: boolean;
  isOfficial?: boolean;
  canSendAnnouncements?: boolean;
  verifiedBadgeUrl?: string | null;
  onProfileUpdated: (next: ProfileRecord) => void;
  onOpenStaffPanel?: () => void;
  onOpenAnnouncementPanel?: () => void;
  directoryUsers?: UserDirectoryItem[];
  onRewardSentToFriend?: (
    result: SendRewardToFriendResult,
    recipient: UserDirectoryItem
  ) => Promise<void> | void;
  theme: ThemeMode;
  onThemeChange: (theme: ThemeMode) => void;
  sentSoundEnabled: boolean;
  receivedSoundEnabled: boolean;
  onSentSoundChange: (enabled: boolean) => void;
  onReceivedSoundChange: (enabled: boolean) => void;
  hasPublicWinterFestival?: boolean;
  winterFestivalActive?: boolean;
  onOpenWinterFestival?: () => void;
  onCosmeticsChanged?: (equipped: EquippedWinterCosmetics) => void;
  onSignOut: () => Promise<void>;
}

export const OwnProfileModal: React.FC<OwnProfileModalProps> = ({
  open,
  onClose,
  userId,
  userEmail,
  profile,
  profileError,
  userRole,
  isVerified,
  isOfficial,
  canSendAnnouncements = false,
  verifiedBadgeUrl,
  onProfileUpdated,
  onOpenStaffPanel,
  onOpenAnnouncementPanel,
  directoryUsers = [],
  onRewardSentToFriend,
  theme,
  onThemeChange,
  sentSoundEnabled,
  receivedSoundEnabled,
  onSentSoundChange,
  onReceivedSoundChange,
  hasPublicWinterFestival = false,
  winterFestivalActive = false,
  onOpenWinterFestival,
  onCosmeticsChanged,
  onSignOut,
}) => {
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [about, setAbout] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [inventory, setInventory] = useState<UserRewardInventoryItem[]>([]);
  const [ownedCosmetics, setOwnedCosmetics] = useState<OwnedWinterCosmetic[]>(
    []
  );
  const [equippedCosmetics, setEquippedCosmetics] =
    useState<EquippedWinterCosmetics>({
      avatarFrame: null,
      profileBadge: null,
      avatarEffect: null,
      profileTheme: null,
    });
  const [equippingCode, setEquippingCode] = useState<WinterCosmeticCode | null>(
    null
  );
  const [inventoryLoading, setInventoryLoading] = useState(false);
  const [inventoryError, setInventoryError] = useState<string | null>(null);
  const [inventoryNotice, setInventoryNotice] = useState<string | null>(null);
  const [activeShareReward, setActiveShareReward] =
    useState<UserRewardInventoryItem | null>(null);
  const [friendSearch, setFriendSearch] = useState('');
  const [selectedFriend, setSelectedFriend] =
    useState<UserDirectoryItem | null>(null);
  const [sendingReward, setSendingReward] = useState(false);
  const [failedRewardImages, setFailedRewardImages] = useState<
    Record<string, boolean>
  >({});
  const [previewCosmetic, setPreviewCosmetic] =
    useState<WinterRewardPreviewItem | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const modalBodyScrollRef = useRef<HTMLDivElement | null>(null);

  const loadInventory = useCallback(async () => {
    setInventoryLoading(true);
    setInventoryError(null);
    const [res, cosRes] = await Promise.all([
      fetchMyRewardInventory(),
      fetchMyWinterCosmetics(),
    ]);
    setInventoryLoading(false);
    if (res.error) {
      setInventoryError(res.error);
    } else {
      setInventory(res.items);
    }
    if (!cosRes.error) {
      setOwnedCosmetics(cosRes.owned);
      setEquippedCosmetics(cosRes.equipped);
    }
  }, []);

  useEffect(() => {
    if (!open) {
      setPreviewCosmetic(null);
      return;
    }
    setDisplayName(profile?.display_name ?? '');
    setUsername(profile?.username ?? '');
    setAbout(profile?.about ?? '');
    setEditing(!profile);
    setFormError(null);
    setFormSuccess(null);
    setInventoryError(null);
    setInventoryNotice(null);
    setActiveShareReward(null);
    setSelectedFriend(null);
    setFriendSearch('');
    setEquippedCosmetics({
      avatarFrame: profile?.equipped_avatar_frame ?? null,
      profileBadge: profile?.equipped_profile_badge ?? null,
      avatarEffect: profile?.equipped_avatar_effect ?? null,
      profileTheme: profile?.equipped_profile_theme ?? null,
    });
    void loadInventory();
  }, [open, profile, loadInventory]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (previewCosmetic) return;
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose, previewCosmetic]);

  const eligibleFriends = useMemo(() => {
    const q = friendSearch.trim().toLowerCase();
    return directoryUsers.filter((u) => {
      if (u.id === userId || u.isOfficial || u.accountType === 'official') {
        return false;
      }
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q)
      );
    });
  }, [directoryUsers, friendSearch, userId]);

  if (!open) return null;

  const effectiveOfficial = Boolean(
    isOfficial ?? (profile?.is_official || profile?.account_type === 'official')
  );
  const shownName = profile?.display_name || 'Profil';
  const shownUsername = profile?.username ? `@${profile.username}` : '';

  const handleAvatarFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || uploadingAvatar) return;

    setFormError(null);
    setFormSuccess(null);
    setUploadingAvatar(true);

    const { profile: updated, error } = await uploadOwnAvatar(
      userId,
      file,
      profile?.avatar_url
    );

    setUploadingAvatar(false);

    if (error || !updated) {
      setFormError(error || 'Profil fotoğrafı yüklenemedi.');
      return;
    }

    onProfileUpdated(updated);
    setFormSuccess('Profil fotoğrafı güncellendi.');
  };

  const handleRemoveAvatar = async () => {
    if (!profile?.avatar_url || uploadingAvatar) return;

    setFormError(null);
    setFormSuccess(null);
    setUploadingAvatar(true);

    const { profile: updated, error } = await removeOwnAvatar(
      userId,
      profile.avatar_url
    );

    setUploadingAvatar(false);

    if (error || !updated) {
      setFormError(error || 'Profil fotoğrafı kaldırılamadı.');
      return;
    }

    onProfileUpdated(updated);
    setFormSuccess('Profil fotoğrafı kaldırıldı.');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);
    setSaving(true);

    const { profile: updated, error } = await upsertOwnProfile({
      id: userId,
      display_name: displayName,
      username,
      about,
    });

    setSaving(false);

    if (error || !updated) {
      setFormError(error || 'Profil kaydedilemedi.');
      return;
    }

    onProfileUpdated(updated);
    setEditing(false);
    setFormSuccess('Profil bilgileri güncellendi.');
  };

  const handleSendReward = async () => {
    if (!activeShareReward || !selectedFriend || sendingReward) return;
    setSendingReward(true);
    setInventoryError(null);
    setInventoryNotice(null);

    const targetFriend = selectedFriend;
    const rewardToSend = activeShareReward;

    const { result, error } = await sendInventoryRewardToFriend({
      recipientId: targetFriend.id,
      rewardCode: rewardToSend.rewardCode,
    });

    setSendingReward(false);

    if (error || !result) {
      setInventoryError(error || 'Ödül gönderilemedi.');
      return;
    }

    setInventory((prev) =>
      prev
        .map((item) =>
          item.rewardCode === result.rewardCode
            ? { ...item, quantity: result.remainingQuantity }
            : item
        )
        .filter((item) => item.quantity > 0)
    );

    setActiveShareReward(null);
    setSelectedFriend(null);
    setFriendSearch('');
    setInventoryNotice(
      `${targetFriend.displayName} kullanıcısına 1 adet ${result.rewardName} gönderildi.`
    );
    await onRewardSentToFriend?.(result, targetFriend);
  };

  const handleToggleCosmetic = async (
    slot: WinterCosmeticSlot,
    code: WinterCosmeticCode,
    isCurrentlyEquipped: boolean
  ) => {
    if (equippingCode) return;
    setEquippingCode(code);
    setInventoryError(null);
    setInventoryNotice(null);

    const res = await equipWinterCosmetic({
      slot,
      cosmeticCode: isCurrentlyEquipped ? null : code,
    });

    setEquippingCode(null);

    if (res.error || !res.equipped) {
      setInventoryError(res.error || 'Kozmetik güncellenemedi.');
      return;
    }

    setEquippedCosmetics(res.equipped);
    onCosmeticsChanged?.(res.equipped);
    if (profile) {
      onProfileUpdated({
        ...profile,
        equipped_avatar_frame: res.equipped.avatarFrame,
        equipped_profile_badge: res.equipped.profileBadge,
        equipped_avatar_effect: res.equipped.avatarEffect,
        equipped_profile_theme: res.equipped.profileTheme,
      });
    }

    const meta = getCosmeticCatalogEntry(code);
    setInventoryNotice(
      isCurrentlyEquipped
        ? `${meta?.name ?? 'Kozmetik'} profilinden kaldırıldı.`
        : `${meta?.name ?? 'Kozmetik'} profilinde etkinleştirildi!`
    );
  };

  const handleLogoutClick = async () => {
    setSigningOut(true);
    try {
      await onSignOut();
      onClose();
    } finally {
      setSigningOut(false);
    }
  };

  const activeAvatarFrame =
    equippedCosmetics.avatarFrame ?? profile?.equipped_avatar_frame ?? null;
  const activeProfileBadge =
    equippedCosmetics.profileBadge ?? profile?.equipped_profile_badge ?? null;
  const activeAvatarEffect =
    equippedCosmetics.avatarEffect ?? profile?.equipped_avatar_effect ?? null;
  const activeProfileTheme =
    equippedCosmetics.profileTheme ?? profile?.equipped_profile_theme ?? null;

  const isCosmeticEquipped = (
    slot: WinterCosmeticSlot,
    code: WinterCosmeticCode
  ): boolean => {
    if (slot === 'avatar_frame') return activeAvatarFrame === code;
    if (slot === 'profile_badge') return activeProfileBadge === code;
    if (slot === 'avatar_effect') return activeAvatarEffect === code;
    return activeProfileTheme === code;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="own-profile-title"
    >
      <div
        className="w-full sm:max-w-md max-h-[90dvh] flex flex-col bg-white dark:bg-gray-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-gray-100 dark:border-gray-800 overflow-hidden transition-colors"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-2.5 border-b border-gray-100 dark:border-gray-800 shrink-0">
          <div className="flex items-center gap-1.5 flex-1 min-w-0 p-1 rounded-2xl bg-slate-100/90 dark:bg-gray-800/85 border border-slate-200/75 dark:border-gray-700/75">
            <button
              type="button"
              aria-pressed="true"
              onClick={() =>
                modalBodyScrollRef.current?.scrollTo({
                  top: 0,
                  behavior: 'smooth',
                })
              }
              className="flex-1 min-w-0 min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3.5 rounded-xl bg-white dark:bg-gray-900 text-gray-900 dark:text-white border border-gray-200/80 dark:border-gray-700/80 shadow-xs flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066FF]"
            >
              <span
                id="own-profile-title"
                className="font-display text-xs sm:text-sm font-bold truncate"
              >
                Profilim
              </span>
            </button>

            <a
              href="https://aboutplus.devs.surf"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Talko PLUS tanıtım sayfasını tarayıcıda aç (Yakında)"
              className="group relative flex-1 min-w-0 min-h-[38px] sm:min-h-[40px] px-2 sm:px-3 rounded-xl overflow-hidden flex items-center justify-center gap-1.5 bg-gradient-to-r from-[#0066FF] via-[#4F46E5] to-[#7C3AED] text-white shadow-[0_3px_12px_rgba(79,70,229,0.28)] hover:shadow-[0_4px_18px_rgba(99,102,241,0.42)] active:scale-[0.985] transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 overflow-hidden"
              >
                <span className="talko-plus-sheen block h-full w-1/2 bg-gradient-to-r from-transparent via-white/35 to-transparent" />
              </span>
              <span className="relative z-10 flex items-center justify-center gap-1 sm:gap-1.5 min-w-0">
                <span className="font-display text-xs sm:text-sm font-extrabold tracking-[0.06em] whitespace-nowrap">
                  PLUS
                </span>
                <span className="px-1.5 py-0.5 rounded-md bg-white/18 border border-white/25 text-[8.5px] sm:text-[9px] font-bold tracking-wider uppercase leading-none whitespace-nowrap">
                  YAKINDA
                </span>
                <ArrowUpRight
                  className="hidden min-[370px]:block w-3.5 h-3.5 shrink-0 opacity-85 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform duration-150"
                  aria-hidden="true"
                />
              </span>
            </a>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="min-w-[44px] min-h-[44px] -mr-1.5 flex items-center justify-center rounded-full text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div ref={modalBodyScrollRef} className="overflow-y-auto talko-scroll">
          <CosmeticProfileCover
            profileTheme={activeProfileTheme}
            heightClass="h-24"
          />
          <div className="px-5 pb-5">
            <div className="flex items-end justify-between gap-3 -mt-10 mb-3">
              <div className="relative shrink-0">
                <CosmeticAvatarFrame
                  size="xl"
                  avatarFrame={activeAvatarFrame}
                  avatarEffect={activeAvatarEffect}
                  innerClassName="bg-blue-100 dark:bg-gray-800 border-4 border-white dark:border-gray-900 text-[#0066FF] dark:text-blue-400 shadow-sm"
                >
                  <UserAvatar
                    src={profile?.avatar_url}
                    alt={shownName}
                    iconClassName="w-9 h-9"
                    iconStrokeWidth={1.75}
                  />
                  {uploadingAvatar && (
                    <div
                      aria-label="Fotoğraf yükleniyor"
                      className="absolute inset-0 bg-black/50 flex items-center justify-center text-white"
                    >
                      <Loader2 className="w-5 h-5 animate-spin" />
                    </div>
                  )}
                </CosmeticAvatarFrame>
              </div>

              {profile && !editing && (
                <button
                  type="button"
                  onClick={() => {
                    setFormError(null);
                    setFormSuccess(null);
                    setEditing(true);
                  }}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 text-xs font-semibold text-gray-800 dark:text-gray-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5 text-[#0066FF] dark:text-blue-400" />
                  <span>Profili Düzenle</span>
                </button>
              )}
            </div>

            {/* Profile Photo Controls */}
            {profile && (
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ALLOWED_IMAGE_ACCEPT}
                  onChange={(e) => void handleAvatarFileChange(e)}
                  className="hidden"
                  aria-label="Profil fotoğrafı seç"
                />
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/50 dark:hover:bg-blue-900/50 text-[#0066FF] dark:text-blue-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {uploadingAvatar ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Camera className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {profile.avatar_url
                      ? 'Fotoğrafı Değiştir'
                      : 'Fotoğraf Ekle'}
                  </span>
                </button>

                {profile.avatar_url && (
                  <button
                    type="button"
                    disabled={uploadingAvatar}
                    onClick={() => void handleRemoveAvatar()}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-red-200 dark:border-red-900/40 bg-red-50/70 hover:bg-red-100 dark:bg-red-950/20 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Kaldır</span>
                  </button>
                )}

                <span className="text-[11px] text-gray-400 dark:text-gray-500">
                  JPG, PNG, WEBP • En fazla {MAX_IMAGE_SIZE_LABEL}
                </span>
              </div>
            )}

            {profileError && (
              <div
                role="alert"
                className="mb-4 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 p-3 flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{profileError}</span>
              </div>
            )}

            {formError && (
              <div
                role="alert"
                className="mb-4 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-3 flex items-start gap-2 text-xs text-red-700 dark:text-red-300"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            {formSuccess && (
              <div
                role="status"
                className="mb-4 rounded-xl border border-blue-200 dark:border-blue-900/50 bg-blue-50 dark:bg-blue-950/30 p-3 flex items-start gap-2 text-xs text-[#0066FF] dark:text-blue-300"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{formSuccess}</span>
              </div>
            )}

            {editing ? (
              <form onSubmit={handleSave} className="space-y-3.5 mb-5">
                <div className="space-y-1">
                  <label
                    htmlFor="profile-display-name"
                    className="block text-xs font-semibold text-gray-700 dark:text-gray-300"
                  >
                    Görünen Ad
                  </label>
                  <input
                    id="profile-display-name"
                    type="text"
                    required
                    maxLength={40}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Görünen adınız"
                    className="w-full h-11 px-3.5 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm text-gray-900 dark:text-white focus:bg-white dark:focus:bg-gray-900 focus:ring-2 focus:ring-[#0066FF] focus:border-transparent outline-none transition-all"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="profile-username"
                    className="block text-xs font-semibold text-gray-700 dark:text-gray-300"
                  >
                    Kullanıcı Adı
                  </label>
                  <div className="relative flex items-center">
                    <span className="absolute left-3.5 text-sm font-medium text-gray-400 dark:text-gray-500">
                      @
                    </span>
                    <input
                      id="profile-username"
                      type="text"
                      required
                      maxLength={24}
                      disabled={effectiveOfficial}
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="kullanici_adi"
                      className="w-full h-11 pl-8 pr-3.5 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm text-gray-900 dark:text-white focus:bg-white dark:focus:bg-gray-900 focus:ring-2 focus:ring-[#0066FF] focus:border-transparent outline-none transition-all disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>
                  {effectiveOfficial && (
                    <p className="text-[11px] text-gray-500 dark:text-gray-400">
                      Resmî hesap kullanıcı adı (@talko) değiştirilemez.
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="profile-about"
                    className="block text-xs font-semibold text-gray-700 dark:text-gray-300"
                  >
                    Hakkımda
                  </label>
                  <textarea
                    id="profile-about"
                    rows={2}
                    maxLength={160}
                    value={about}
                    onChange={(e) => setAbout(e.target.value)}
                    placeholder="Kendinizden kısaca bahsedin..."
                    className="w-full px-3.5 py-2 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm text-gray-900 dark:text-white focus:bg-white dark:focus:bg-gray-900 focus:ring-2 focus:ring-[#0066FF] focus:border-transparent outline-none transition-all resize-none"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  {profile && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(false);
                        setFormError(null);
                      }}
                      className="min-h-[42px] px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-semibold text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer"
                    >
                      İptal
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={saving}
                    className="min-h-[42px] px-5 py-2 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Kaydet</span>
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-1 min-w-0 mb-5">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <p className="font-display text-lg font-bold text-gray-900 dark:text-white break-words [overflow-wrap:anywhere]">
                    {shownName}
                  </p>
                  {effectiveOfficial ? (
                    <OfficialBadge isOfficial size="md" />
                  ) : (
                    <VerifiedBadge
                      isVerified={isVerified ?? profile?.is_verified}
                      badgeUrl={verifiedBadgeUrl}
                      size="md"
                    />
                  )}
                  <CosmeticProfileBadge
                    profileBadge={activeProfileBadge}
                    size="md"
                  />
                  {(userRole ?? profile?.role) === 'admin' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-gray-900 text-white dark:bg-blue-600">
                      <ShieldCheck className="w-3 h-3" />
                      Yönetici
                    </span>
                  )}
                  {(userRole ?? profile?.role) === 'moderator' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-100 text-[#0066FF] dark:bg-blue-950/60 dark:text-blue-300">
                      <Shield className="w-3 h-3" />
                      Moderatör
                    </span>
                  )}
                </div>
                {effectiveOfficial && (
                  <p className="text-xs font-semibold text-[#0066FF] dark:text-blue-400">
                    Resmî Hesap
                  </p>
                )}
                {shownUsername && (
                  <p className="text-sm font-medium text-[#0066FF] dark:text-blue-400 break-words [overflow-wrap:anywhere]">
                    {shownUsername}
                  </p>
                )}
                {userEmail && (
                  <p className="text-xs text-gray-500 dark:text-gray-400 break-words [overflow-wrap:anywhere]">
                    {userEmail}
                  </p>
                )}
                {profile?.about && (
                  <p className="text-xs text-gray-600 dark:text-gray-300 pt-1.5 leading-relaxed break-words [overflow-wrap:anywhere]">
                    {profile.about}
                  </p>
                )}
              </div>
            )}

            {canSendAnnouncements && onOpenAnnouncementPanel && (
              <div className="pb-4 mb-4 border-b border-gray-100 dark:border-gray-800">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAnnouncementPanel();
                  }}
                  className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Megaphone className="w-4 h-4" />
                  <span>Duyuru Gönderme Panelini Aç</span>
                </button>
              </div>
            )}

            {((userRole ?? profile?.role) === 'admin' ||
              (userRole ?? profile?.role) === 'moderator') &&
              onOpenStaffPanel && (
                <div className="pb-4 mb-4 border-b border-gray-100 dark:border-gray-800">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenStaffPanel();
                    }}
                    className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-gray-900 hover:bg-gray-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    {(userRole ?? profile?.role) === 'admin' ? (
                      <>
                        <ShieldCheck className="w-4 h-4" />
                        <span>Yönetici Panelini Aç</span>
                      </>
                    ) : (
                      <>
                        <Shield className="w-4 h-4" />
                        <span>Moderatör Panelini Aç</span>
                      </>
                    )}
                  </button>
                </div>
              )}

            {hasPublicWinterFestival && onOpenWinterFestival && (
              <div className="pb-4 mb-4 border-b border-gray-100 dark:border-gray-800">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenWinterFestival();
                  }}
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-600 via-[#0066FF] to-indigo-600 hover:brightness-105 text-white text-sm font-semibold inline-flex items-center justify-between gap-2 shadow-sm transition-all cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <Snowflake className="w-4 h-4 shrink-0" />
                    <span>❄️ Kar Festivali</span>
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-white/20 text-[10.5px] font-bold">
                    {winterFestivalActive ? 'Aktif' : 'Özet'}
                  </span>
                </button>
              </div>
            )}

            {/* Envanter / Kazanılan Ödüller */}
            <div className="space-y-3 pt-4 pb-4 border-t border-gray-100 dark:border-gray-800">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Gift className="w-4 h-4 text-[#0066FF] dark:text-blue-400" />
                  <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                    Envanter
                  </p>
                  {(inventory.length > 0 || ownedCosmetics.length > 0) && (
                    <span className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 text-[11px] font-bold text-[#0066FF] dark:text-blue-300 tabular-nums">
                      {inventory.reduce((sum, item) => sum + item.quantity, 0) +
                        ownedCosmetics.length}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={inventoryLoading || sendingReward}
                  onClick={() => void loadInventory()}
                  aria-label="Envanteri yenile"
                  className="min-w-[32px] min-h-[32px] rounded-lg flex items-center justify-center text-gray-400 hover:text-[#0066FF] dark:hover:text-blue-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${inventoryLoading ? 'animate-spin' : ''}`}
                  />
                </button>
              </div>

              {inventoryError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-2.5 flex items-start gap-2 text-xs text-red-700 dark:text-red-300"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{inventoryError}</span>
                </div>
              )}

              {inventoryNotice && (
                <div
                  role="status"
                  className="rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/30 p-2.5 flex items-start gap-2 text-xs text-emerald-700 dark:text-emerald-300"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{inventoryNotice}</span>
                </div>
              )}

              {ownedCosmetics.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] font-bold text-sky-700 dark:text-sky-300 inline-flex items-center gap-1.5">
                    <Snowflake className="w-3.5 h-3.5" />
                    Kış Kozmetikleri (Kalıcı • Her Türden Biri Aktif)
                  </p>
                  <div className="space-y-2">
                    {ownedCosmetics.map((cosmetic) => {
                      const catalog = getCosmeticCatalogEntry(
                        cosmetic.cosmeticCode
                      );
                      if (!catalog) return null;
                      const equippedNow = isCosmeticEquipped(
                        cosmetic.cosmeticSlot,
                        cosmetic.cosmeticCode
                      );
                      const busy = equippingCode === cosmetic.cosmeticCode;

                      return (
                        <div
                          key={cosmetic.cosmeticCode}
                          className={`rounded-2xl border p-3 flex items-center gap-3 transition-colors ${
                            equippedNow
                              ? 'border-[#0066FF]/70 bg-blue-50/70 dark:bg-blue-950/30'
                              : 'border-gray-200/80 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-800/40'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewCosmetic({
                                cosmeticCode: cosmetic.cosmeticCode,
                                cosmeticSlot: cosmetic.cosmeticSlot,
                                title: catalog.name,
                                description: catalog.description,
                              })
                            }
                            aria-label={`${catalog.name} kozmetiğini profilde önizle`}
                            title="Talko profilinde önizle"
                            className="group relative w-11 h-11 rounded-xl overflow-hidden shrink-0 ring-1 ring-gray-200 dark:ring-gray-700 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#0066FF]"
                          >
                            <img
                              src={catalog.imageUrl}
                              alt={catalog.name}
                              referrerPolicy="no-referrer"
                              draggable={false}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-150"
                            />
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </span>
                          </button>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs sm:text-sm font-bold text-gray-900 dark:text-white truncate">
                              {catalog.name}
                            </p>
                            <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                              {catalog.slotLabel}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewCosmetic({
                                cosmeticCode: cosmetic.cosmeticCode,
                                cosmeticSlot: cosmetic.cosmeticSlot,
                                title: catalog.name,
                                description: catalog.description,
                              })
                            }
                            aria-label={`${catalog.name} kozmetiğini profilde önizle`}
                            title="Talko profilinde önizle"
                            className="min-w-[36px] min-h-[36px] rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 hover:bg-blue-50 dark:hover:bg-sky-950/50 text-gray-500 hover:text-[#0066FF] dark:text-gray-300 dark:hover:text-sky-300 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(equippingCode)}
                            onClick={() =>
                              void handleToggleCosmetic(
                                cosmetic.cosmeticSlot,
                                cosmetic.cosmeticCode,
                                equippedNow
                              )
                            }
                            className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition-colors cursor-pointer disabled:opacity-50 ${
                              equippedNow
                                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                : 'bg-[#0066FF] hover:bg-[#0052CC] text-white'
                            }`}
                          >
                            {busy
                              ? 'Bekleyin...'
                              : equippedNow
                                ? 'Aktif (Kaldır)'
                                : 'Kullan'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {inventoryLoading ? (
                <div className="rounded-xl border border-gray-100 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-800/40 p-4 flex items-center justify-center gap-2 text-xs text-gray-500 dark:text-gray-400">
                  <Loader2 className="w-4 h-4 animate-spin text-[#0066FF]" />
                  <span>Envanter yükleniyor...</span>
                </div>
              ) : inventory.length === 0 && ownedCosmetics.length === 0 ? (
                <div className="rounded-xl border border-dashed border-gray-200 dark:border-gray-700 bg-gray-50/60 dark:bg-gray-800/30 p-4 text-center space-y-1">
                  <p className="text-xs font-semibold text-gray-700 dark:text-gray-200">
                    Envanterin şu an boş
                  </p>
                  <p className="text-[11px] leading-relaxed text-gray-500 dark:text-gray-400">
                    Talko’dan gelen ❄️ Kar Sürprizi hediyelerini veya Kar
                    Festivali ödüllerini kazanarak burada kullanabilirsin.
                  </p>
                </div>
              ) : inventory.length > 0 ? (
                <div className="space-y-2.5">
                  {inventory.map((item) => {
                    const catalog = getRewardCatalogEntry(item.rewardCode);
                    const imgFailed = Boolean(failedRewardImages[item.rewardCode]);
                    const isSharingThis =
                      activeShareReward?.rewardCode === item.rewardCode;

                    return (
                      <div
                        key={item.rewardCode}
                        className={`rounded-2xl border p-3 transition-colors ${
                          isSharingThis
                            ? 'border-[#0066FF] bg-blue-50/60 dark:bg-blue-950/25 dark:border-blue-500/70'
                            : 'border-gray-200/80 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-800/40'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="relative w-12 h-12 rounded-xl overflow-hidden bg-slate-900/20 shrink-0 ring-1 ring-gray-200 dark:ring-gray-700">
                            {catalog && !imgFailed ? (
                              <img
                                src={catalog.imageUrl}
                                alt={item.rewardName}
                                referrerPolicy="no-referrer"
                                draggable={false}
                                onError={() =>
                                  setFailedRewardImages((prev) => ({
                                    ...prev,
                                    [item.rewardCode]: true,
                                  }))
                                }
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white">
                                {catalog?.emoji ?? '🎁'}
                              </div>
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <p className="text-xs sm:text-sm font-bold text-gray-900 dark:text-white truncate">
                                {catalog?.emoji ?? '🎁'} {item.rewardName}
                              </p>
                              <span className="shrink-0 px-1.5 py-0.5 rounded-md bg-gray-900 text-white dark:bg-white dark:text-gray-900 text-[10px] font-extrabold tabular-nums">
                                x{item.quantity}
                              </span>
                            </div>
                            <span
                              className={`mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                catalog?.rarityPillClass ??
                                'bg-blue-50 text-[#0066FF] border border-blue-200'
                              }`}
                            >
                              <Sparkles className="w-2.5 h-2.5" />
                              {item.rewardRarity}
                            </span>
                          </div>

                          <button
                            type="button"
                            disabled={sendingReward}
                            onClick={() => {
                              setInventoryError(null);
                              setInventoryNotice(null);
                              if (isSharingThis) {
                                setActiveShareReward(null);
                                setSelectedFriend(null);
                                setFriendSearch('');
                              } else {
                                setActiveShareReward(item);
                                setSelectedFriend(null);
                                setFriendSearch('');
                              }
                            }}
                            className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer disabled:opacity-50 ${
                              isSharingThis
                                ? 'border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-200'
                                : 'bg-[#0066FF] hover:bg-[#0052CC] text-white'
                            }`}
                          >
                            <SendHorizontal className="w-3.5 h-3.5" />
                            <span>
                              {isSharingThis ? 'Vazgeç' : 'Arkadaşına Gönder'}
                            </span>
                          </button>
                        </div>

                        {isSharingThis && (
                          <div className="mt-3 pt-3 border-t border-blue-200/70 dark:border-blue-800/50 space-y-2.5">
                            <div className="relative">
                              <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                              <input
                                type="text"
                                value={friendSearch}
                                onChange={(e) => setFriendSearch(e.target.value)}
                                placeholder="Arkadaş ara (ad veya @kullanıcı)..."
                                disabled={sendingReward}
                                className="w-full h-9 pl-8 pr-3 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs text-gray-900 dark:text-white focus:ring-2 focus:ring-[#0066FF] outline-none"
                              />
                            </div>

                            {eligibleFriends.length === 0 ? (
                              <p className="text-[11px] text-gray-500 dark:text-gray-400 text-center py-2">
                                Ödül gönderilebilecek uygun kullanıcı bulunamadı.
                              </p>
                            ) : (
                              <div className="max-h-40 overflow-y-auto talko-scroll space-y-1 pr-0.5">
                                {eligibleFriends.map((friend) => {
                                  const isSelected =
                                    selectedFriend?.id === friend.id;
                                  return (
                                    <button
                                      key={friend.id}
                                      type="button"
                                      disabled={sendingReward}
                                      onClick={() => setSelectedFriend(friend)}
                                      className={`w-full px-2.5 py-2 rounded-xl flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
                                        isSelected
                                          ? 'bg-[#0066FF] text-white'
                                          : 'bg-white dark:bg-gray-900 hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-900 dark:text-white'
                                      }`}
                                    >
                                      <div className="w-7 h-7 rounded-full bg-blue-100 dark:bg-blue-900/40 text-[#0066FF] dark:text-blue-300 flex items-center justify-center overflow-hidden shrink-0">
                                        <UserAvatar
                                          src={friend.avatarUrl}
                                          alt={friend.displayName}
                                          iconClassName="w-3.5 h-3.5"
                                        />
                                      </div>
                                      <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-1 min-w-0">
                                          <span className="text-xs font-semibold truncate">
                                            {friend.displayName}
                                          </span>
                                          <VerifiedBadge
                                            isVerified={friend.isVerified}
                                            badgeUrl={verifiedBadgeUrl}
                                            size="xs"
                                          />
                                        </div>
                                        {friend.username && (
                                          <p
                                            className={`text-[10px] truncate ${
                                              isSelected
                                                ? 'text-blue-100'
                                                : 'text-gray-500 dark:text-gray-400'
                                            }`}
                                          >
                                            @{friend.username}
                                          </p>
                                        )}
                                      </div>
                                    </button>
                                  );
                                })}
                              </div>
                            )}

                            {selectedFriend && (
                              <div className="flex items-center justify-between gap-2 pt-1">
                                <p className="text-[11px] text-gray-600 dark:text-gray-300 min-w-0">
                                  <strong className="font-semibold">
                                    {selectedFriend.displayName}
                                  </strong>{' '}
                                  kişisine 1 adet gönderilecek (senden 1 düşer).
                                </p>
                                <button
                                  type="button"
                                  disabled={sendingReward}
                                  onClick={() => void handleSendReward()}
                                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  {sendingReward ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <SendHorizontal className="w-3.5 h-3.5" />
                                  )}
                                  <span>1 Adet Gönder</span>
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>

            {/* Mesaj Ses Ayarları */}
            <div className="space-y-2.5 pt-4 pb-4 border-t border-gray-100 dark:border-gray-800">
              <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                Mesaj Sesleri
              </p>

              <div className="space-y-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={sentSoundEnabled}
                  onClick={() => onSentSoundChange(!sentSoundEnabled)}
                  className="w-full min-h-[52px] px-3.5 py-2.5 rounded-xl border border-gray-200/80 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-800/40 hover:bg-gray-100/80 dark:hover:bg-gray-800/70 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066FF]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        sentSoundEnabled
                          ? 'bg-blue-50 dark:bg-blue-950/60 text-[#0066FF] dark:text-blue-400'
                          : 'bg-gray-200/70 dark:bg-gray-700/60 text-gray-400 dark:text-gray-500'
                      }`}
                    >
                      {sentSoundEnabled ? (
                        <Volume2 className="w-4 h-4" />
                      ) : (
                        <VolumeX className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-gray-900 dark:text-white leading-tight">
                        Mesaj gönderme sesi
                      </p>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400 leading-snug mt-0.5">
                        Mesaj başarıyla kaydedildiğinde çalar
                      </p>
                    </div>
                  </div>
                  <span
                    aria-hidden="true"
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-150 ${
                      sentSoundEnabled
                        ? 'bg-[#0066FF]'
                        : 'bg-gray-300 dark:bg-gray-600'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform duration-150 ${
                        sentSoundEnabled ? 'translate-x-5' : 'translate-x-0.5'
                      }`}
                    />
                  </span>
                </button>

                <button
                  type="button"
                  role="switch"
                  aria-checked={receivedSoundEnabled}
                  onClick={() => onReceivedSoundChange(!receivedSoundEnabled)}
                  className="w-full min-h-[52px] px-3.5 py-2.5 rounded-xl border border-gray-200/80 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-800/40 hover:bg-gray-100/80 dark:hover:bg-gray-800/70 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066FF]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        receivedSoundEnabled
                          ? 'bg-blue-50 dark:bg-blue-950/60 text-[#0066FF] dark:text-blue-400'
                          : 'bg-gray-200/70 dark:bg-gray-700/60 text-gray-400 dark:text-gray-500'
                      }`}
                    >
                      {receivedSoundEnabled ? (
                        <Volume2 className="w-4 h-4" />
                      ) : (
                        <VolumeX className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-gray-900 dark:text-white leading-tight">
                        Mesaj alma sesi
                      </p>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400 leading-snug mt-0.5">
                        Diğer kullanıcılardan yeni mesaj geldiğinde çalar
                      </p>
                    </div>
                  </div>
                  <span
                    aria-hidden="true"
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-150 ${
                      receivedSoundEnabled
                        ? 'bg-[#0066FF]'
                        : 'bg-gray-300 dark:bg-gray-600'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform duration-150 ${
                        receivedSoundEnabled
                          ? 'translate-x-5'
                          : 'translate-x-0.5'
                      }`}
                    />
                  </span>
                </button>
              </div>
            </div>

            {/* Görünüm / Tema Seçimi */}
            <div className="space-y-2.5 pt-4 border-t border-gray-100 dark:border-gray-800">
              <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                Görünüm
              </p>

              <div
                role="radiogroup"
                aria-label="Tema seçimi"
                className="grid grid-cols-2 gap-2.5"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={theme === 'light'}
                  onClick={() => onThemeChange('light')}
                  className={`min-h-[46px] px-3.5 py-2 rounded-xl border text-sm font-medium flex items-center justify-center gap-2 transition-colors duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066FF] ${
                    theme === 'light'
                      ? 'bg-blue-50 border-[#0066FF] text-[#0066FF]'
                      : 'bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  <Sun className="w-4 h-4 shrink-0" />
                  <span>Açık Tema</span>
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={theme === 'dark'}
                  onClick={() => onThemeChange('dark')}
                  className={`min-h-[46px] px-3.5 py-2 rounded-xl border text-sm font-medium flex items-center justify-center gap-2 transition-colors duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066FF] ${
                    theme === 'dark'
                      ? 'bg-blue-950/60 border-blue-500 text-blue-400'
                      : 'bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  <Moon className="w-4 h-4 shrink-0" />
                  <span>Koyu Tema</span>
                </button>
              </div>
            </div>

            {/* Sign Out */}
            <div className="pt-4 mt-4 border-t border-gray-100 dark:border-gray-800">
              <button
                type="button"
                onClick={handleLogoutClick}
                disabled={signingOut}
                className="w-full min-h-[44px] px-4 py-2 rounded-xl border border-red-200 dark:border-red-900/40 bg-red-50/70 dark:bg-red-950/25 hover:bg-red-100 dark:hover:bg-red-950/45 text-red-600 dark:text-red-400 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
              >
                {signingOut ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <LogOut className="w-4 h-4" />
                )}
                <span>Çıkış Yap</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <WinterRewardPreviewModal
        open={Boolean(previewCosmetic)}
        reward={previewCosmetic}
        allRewards={ownedCosmetics
          .map((c) => {
            const cat = getCosmeticCatalogEntry(c.cosmeticCode);
            if (!cat) return null;
            return {
              cosmeticCode: c.cosmeticCode,
              cosmeticSlot: c.cosmeticSlot,
              title: cat.name,
              description: cat.description,
            };
          })
          .filter((x): x is WinterRewardPreviewItem => Boolean(x))}
        profile={profile}
        verifiedBadgeUrl={verifiedBadgeUrl}
        isDraftPreview={false}
        onSelectReward={setPreviewCosmetic}
        onClose={() => setPreviewCosmetic(null)}
      />
    </div>
  );
};
