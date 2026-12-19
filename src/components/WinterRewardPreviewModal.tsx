import React, { useEffect, useMemo, useState } from 'react';
import { Eye, Layers, Snowflake, Sparkles, User, Users, X } from 'lucide-react';
import { getCosmeticCatalogEntry } from '../lib/winterFestival';
import type {
  EquippedWinterCosmetics,
  ProfileRecord,
  WinterCosmeticCode,
  WinterCosmeticSlot,
} from '../types/talko';
import {
  formatTalkoJoinedDate,
  TalkoProfileShowcase,
  type TalkoProfileLayoutVariant,
} from './TalkoProfileShowcase';

export interface WinterRewardPreviewItem {
  cosmeticCode: WinterCosmeticCode;
  cosmeticSlot: WinterCosmeticSlot;
  title: string;
  description: string;
  pointsRequired?: number;
}

interface WinterRewardPreviewModalProps {
  open: boolean;
  reward: WinterRewardPreviewItem | null;
  allRewards?: WinterRewardPreviewItem[];
  profile: ProfileRecord | null;
  userEmail?: string | null;
  verifiedBadgeUrl?: string | null;
  isDraftPreview?: boolean;
  onSelectReward?: (next: WinterRewardPreviewItem) => void;
  onClose: () => void;
}

type PreviewCosmeticScope = 'with_profile' | 'single' | 'full_set';

export const WinterRewardPreviewModal: React.FC<
  WinterRewardPreviewModalProps
> = ({
  open,
  reward,
  allRewards = [],
  profile,
  userEmail = null,
  verifiedBadgeUrl = null,
  isDraftPreview = false,
  onSelectReward,
  onClose,
}) => {
  const [layoutVariant, setLayoutVariant] =
    useState<TalkoProfileLayoutVariant>('own');
  const [previewScope, setPreviewScope] =
    useState<PreviewCosmeticScope>('with_profile');
  const [imgFailed, setImgFailed] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!open) return;
    setPreviewScope('with_profile');
  }, [open, reward?.cosmeticCode]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () =>
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, [open, onClose]);

  const effectiveCosmetics = useMemo<EquippedWinterCosmetics>(() => {
    if (!reward) {
      return {
        avatarFrame: null,
        profileBadge: null,
        avatarEffect: null,
        profileTheme: null,
      };
    }

    if (previewScope === 'full_set') {
      return {
        avatarFrame: 'snowy_frame',
        profileBadge: 'snowman_badge',
        avatarEffect: 'ice_crystal_effect',
        profileTheme: 'legendary_winter_profile',
      };
    }

    if (previewScope === 'with_profile') {
      return {
        avatarFrame:
          reward.cosmeticSlot === 'avatar_frame'
            ? reward.cosmeticCode
            : (profile?.equipped_avatar_frame ?? null),
        profileBadge:
          reward.cosmeticSlot === 'profile_badge'
            ? reward.cosmeticCode
            : (profile?.equipped_profile_badge ?? null),
        avatarEffect:
          reward.cosmeticSlot === 'avatar_effect'
            ? reward.cosmeticCode
            : (profile?.equipped_avatar_effect ?? null),
        profileTheme:
          reward.cosmeticSlot === 'profile_theme'
            ? reward.cosmeticCode
            : (profile?.equipped_profile_theme ?? null),
      };
    }

    return {
      avatarFrame:
        reward.cosmeticSlot === 'avatar_frame' ? reward.cosmeticCode : null,
      profileBadge:
        reward.cosmeticSlot === 'profile_badge' ? reward.cosmeticCode : null,
      avatarEffect:
        reward.cosmeticSlot === 'avatar_effect' ? reward.cosmeticCode : null,
      profileTheme:
        reward.cosmeticSlot === 'profile_theme' ? reward.cosmeticCode : null,
    };
  }, [
    previewScope,
    profile?.equipped_avatar_effect,
    profile?.equipped_avatar_frame,
    profile?.equipped_profile_badge,
    profile?.equipped_profile_theme,
    reward,
  ]);

  if (!open || !reward) return null;

  const catalog = getCosmeticCatalogEntry(reward.cosmeticCode);
  const displayName = profile?.display_name?.trim() || 'Profil';
  const isOfficial = Boolean(
    profile?.is_official || profile?.account_type === 'official'
  );
  const joinedDateLabel = formatTalkoJoinedDate(profile?.created_at);
  const slotSwitchList = allRewards.length > 0 ? allRewards : [];

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/65 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="winter-reward-preview-title"
    >
      <div
        className="w-full sm:max-w-md max-h-[92dvh] flex flex-col bg-white dark:bg-gray-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-gray-100 dark:border-gray-800 overflow-hidden transition-colors"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-5 py-3 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-sky-50 dark:bg-sky-950/70 text-[#0066FF] dark:text-sky-400 flex items-center justify-center shrink-0">
              <Eye className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h3
                  id="winter-reward-preview-title"
                  className="font-display text-sm font-bold text-gray-900 dark:text-white truncate"
                >
                  Ödül Önizleme
                </h3>
                {isDraftPreview && (
                  <span className="px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                    Taslak • Yetkili
                  </span>
                )}
              </div>
              <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                Gerçek Talko profil görünümü • Profili değiştirmez
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Ödül önizlemesini kapat"
            className="min-w-[40px] min-h-[40px] -mr-2 flex items-center justify-center rounded-full text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto talko-scroll">
          {/* Exact Real Talko Profile Render (1:1 shared component, full modal width) */}
          <div aria-label="Talko profil önizlemesi">
            <TalkoProfileShowcase
              variant={layoutVariant}
              displayName={displayName}
              username={profile?.username ?? null}
              email={userEmail}
              about={profile?.about ?? null}
              avatarUrl={profile?.avatar_url}
              userId={profile?.id}
              isOfficial={isOfficial}
              isVerified={profile?.is_verified}
              verifiedBadgeUrl={verifiedBadgeUrl}
              role={profile?.role ?? null}
              cosmetics={effectiveCosmetics}
              isOnline
              statusLabel="Çevrimiçi"
              joinedDateLabel={joinedDateLabel}
              showPresence
            />
          </div>

          {/* Preview Controls & Reward Details */}
          <div className="border-t border-gray-100 dark:border-gray-800 bg-slate-50/85 dark:bg-gray-950/60 p-4 sm:p-5 space-y-3.5">
            {/* Real Talko Profile Layout Switcher (Profilim vs Profil Kartı) */}
            <div className="space-y-1.5">
              <div
                role="group"
                aria-label="Talko profil görünümü"
                className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-gray-200/75 dark:bg-gray-800/80 border border-gray-200 dark:border-gray-700"
              >
                <button
                  type="button"
                  aria-pressed={layoutVariant === 'own'}
                  onClick={() => setLayoutVariant('own')}
                  className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    layoutVariant === 'own'
                      ? 'bg-white dark:bg-gray-900 text-[#0066FF] dark:text-sky-300 shadow-xs'
                      : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  <User className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Profilim</span>
                </button>

                <button
                  type="button"
                  aria-pressed={layoutVariant === 'card'}
                  onClick={() => setLayoutVariant('card')}
                  className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    layoutVariant === 'card'
                      ? 'bg-white dark:bg-gray-900 text-[#0066FF] dark:text-sky-300 shadow-xs'
                      : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  <Users className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Profil Kartı</span>
                </button>
              </div>

              {/* Cosmetic Combination Scope */}
              <div
                role="group"
                aria-label="Önizleme kapsamı"
                className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-gray-200/75 dark:bg-gray-800/80 border border-gray-200 dark:border-gray-700"
              >
                <button
                  type="button"
                  aria-pressed={previewScope === 'with_profile'}
                  onClick={() => setPreviewScope('with_profile')}
                  className={`min-h-[34px] px-2 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-all cursor-pointer ${
                    previewScope === 'with_profile'
                      ? 'bg-white dark:bg-gray-900 text-[#0066FF] dark:text-sky-300 shadow-xs'
                      : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  <Sparkles className="w-3 h-3 shrink-0" />
                  <span className="truncate">Profilimde</span>
                </button>

                <button
                  type="button"
                  aria-pressed={previewScope === 'single'}
                  onClick={() => setPreviewScope('single')}
                  className={`min-h-[34px] px-2 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-all cursor-pointer ${
                    previewScope === 'single'
                      ? 'bg-white dark:bg-gray-900 text-[#0066FF] dark:text-sky-300 shadow-xs'
                      : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  <Eye className="w-3 h-3 shrink-0" />
                  <span className="truncate">Sadece Bu</span>
                </button>

                <button
                  type="button"
                  aria-pressed={previewScope === 'full_set'}
                  onClick={() => setPreviewScope('full_set')}
                  className={`min-h-[34px] px-2 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-all cursor-pointer ${
                    previewScope === 'full_set'
                      ? 'bg-white dark:bg-gray-900 text-[#0066FF] dark:text-sky-300 shadow-xs'
                      : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  <Layers className="w-3 h-3 shrink-0" />
                  <span className="truncate">Tam Set</span>
                </button>
              </div>
            </div>

            {/* Selected Reward Info Card (using existing reward image) */}
            <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-3.5 flex items-center gap-3">
              {catalog && !imgFailed[reward.cosmeticCode] ? (
                <img
                  src={catalog.imageUrl}
                  alt={reward.title}
                  referrerPolicy="no-referrer"
                  draggable={false}
                  onError={() =>
                    setImgFailed((prev) => ({
                      ...prev,
                      [reward.cosmeticCode]: true,
                    }))
                  }
                  className="w-12 h-12 rounded-xl object-cover shrink-0 border border-gray-200 dark:border-gray-700"
                />
              ) : (
                <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-sky-500 to-blue-600 text-white flex items-center justify-center shrink-0">
                  <Snowflake className="w-5 h-5" />
                </div>
              )}

              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-display text-xs sm:text-sm font-bold text-gray-900 dark:text-white truncate">
                    {reward.title}
                  </p>
                  {typeof reward.pointsRequired === 'number' && (
                    <span className="text-xs font-extrabold text-[#0066FF] dark:text-sky-400 tabular-nums shrink-0">
                      {reward.pointsRequired} KP
                    </span>
                  )}
                </div>
                {catalog && (
                  <p className="text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                    {catalog.slotLabel}
                  </p>
                )}
                {reward.description && (
                  <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5 leading-snug">
                    {reward.description}
                  </p>
                )}
              </div>
            </div>

            {/* Quick Switcher Across All Festival Rewards */}
            {slotSwitchList.length > 1 && onSelectReward && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold text-gray-500 dark:text-gray-400">
                  Diğer Ödülleri Önizle
                </p>
                <div className="grid grid-cols-4 gap-2">
                  {slotSwitchList.map((item) => {
                    const itemCatalog = getCosmeticCatalogEntry(
                      item.cosmeticCode
                    );
                    const isActiveItem =
                      item.cosmeticCode === reward.cosmeticCode;
                    return (
                      <button
                        key={item.cosmeticCode}
                        type="button"
                        onClick={() => onSelectReward(item)}
                        title={item.title}
                        aria-pressed={isActiveItem}
                        className={`p-1.5 rounded-xl border text-center transition-all cursor-pointer ${
                          isActiveItem
                            ? 'border-[#0066FF] bg-blue-50/75 dark:bg-blue-950/40 ring-1 ring-[#0066FF]/40'
                            : 'border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 hover:border-sky-300 dark:hover:border-sky-700'
                        }`}
                      >
                        {itemCatalog && !imgFailed[item.cosmeticCode] ? (
                          <img
                            src={itemCatalog.imageUrl}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            draggable={false}
                            onError={() =>
                              setImgFailed((prev) => ({
                                ...prev,
                                [item.cosmeticCode]: true,
                              }))
                            }
                            className="w-full h-10 rounded-lg object-cover"
                          />
                        ) : (
                          <div className="w-full h-10 rounded-lg bg-sky-500/20 flex items-center justify-center text-sky-600 dark:text-sky-300">
                            <Snowflake className="w-4 h-4" />
                          </div>
                        )}
                        <span className="mt-1 block text-[10px] font-semibold text-gray-700 dark:text-gray-300 truncate">
                          {itemCatalog?.slotLabel.replace('Profil ', '') ??
                            item.title}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <p className="text-[11px] text-center text-gray-400 dark:text-gray-500">
              Önizleme yalnızca görseldir; ödül kazandırmaz ve profil
              ayarlarını değiştirmez.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-white dark:bg-gray-900 border-t border-gray-100 dark:border-gray-800 flex items-center justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-semibold cursor-pointer transition-colors"
          >
            Önizlemeyi Kapat
          </button>
        </div>
      </div>
    </div>
  );
};
