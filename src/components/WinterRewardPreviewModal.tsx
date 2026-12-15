import React, { useEffect, useMemo, useState } from 'react';
import { Eye, Layers, Shield, ShieldCheck, Snowflake, X } from 'lucide-react';
import { getCosmeticCatalogEntry } from '../lib/winterFestival';
import type {
  ProfileRecord,
  WinterCosmeticCode,
  WinterCosmeticSlot,
} from '../types/talko';
import { OfficialBadge } from './OfficialBadge';
import { PresenceDot } from './PresenceDot';
import { UserAvatar } from './UserAvatar';
import { VerifiedBadge } from './VerifiedBadge';
import {
  CosmeticAvatarFrame,
  CosmeticProfileBadge,
  CosmeticProfileCover,
} from './WinterCosmeticDecor';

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
  verifiedBadgeUrl?: string | null;
  isDraftPreview?: boolean;
  onSelectReward?: (next: WinterRewardPreviewItem) => void;
  onClose: () => void;
}

export const WinterRewardPreviewModal: React.FC<
  WinterRewardPreviewModalProps
> = ({
  open,
  reward,
  allRewards = [],
  profile,
  verifiedBadgeUrl = null,
  isDraftPreview = false,
  onSelectReward,
  onClose,
}) => {
  const [previewScope, setPreviewScope] = useState<'single' | 'full_set'>(
    'single'
  );
  const [imgFailed, setImgFailed] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!open) return;
    setPreviewScope('single');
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

  const effectiveCosmetics = useMemo(() => {
    if (!reward) {
      return {
        avatarFrame: null as WinterCosmeticCode | null,
        profileBadge: null as WinterCosmeticCode | null,
        avatarEffect: null as WinterCosmeticCode | null,
        profileTheme: null as WinterCosmeticCode | null,
      };
    }

    if (previewScope === 'full_set') {
      return {
        avatarFrame: 'snowy_frame' as WinterCosmeticCode,
        profileBadge: 'snowman_badge' as WinterCosmeticCode,
        avatarEffect: 'ice_crystal_effect' as WinterCosmeticCode,
        profileTheme: 'legendary_winter_profile' as WinterCosmeticCode,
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
  }, [previewScope, reward]);

  if (!open || !reward) return null;

  const catalog = getCosmeticCatalogEntry(reward.cosmeticCode);
  const displayName = profile?.display_name?.trim() || 'Talko Kullanıcısı';
  const username = profile?.username?.trim() || 'talko_uyesi';
  const about =
    profile?.about?.trim() ||
    'Merhaba! Talko Kar Festivali kış kozmetik görünümü önizlemesi.';
  const isOfficial = Boolean(
    profile?.is_official || profile?.account_type === 'official'
  );
  const role = profile?.role;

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
        className="w-full sm:max-w-md max-h-[92dvh] flex flex-col bg-slate-50 dark:bg-gray-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-sky-200/70 dark:border-sky-900/50 overflow-hidden transition-colors"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-4 sm:px-5 py-3 bg-white dark:bg-gray-900 border-b border-gray-200/80 dark:border-gray-800 flex items-center justify-between gap-2 shrink-0">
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
                Yalnızca görsel önizleme • Profili değiştirmez
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Ödül önizlemesini kapat"
            className="min-w-[40px] min-h-[40px] -mr-1.5 flex items-center justify-center rounded-full text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto talko-scroll p-4 sm:p-5 space-y-4">
          {/* Preview Mode Toggle */}
          <div
            role="group"
            aria-label="Önizleme kapsamı"
            className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-gray-200/75 dark:bg-gray-800/80 border border-gray-200 dark:border-gray-700"
          >
            <button
              type="button"
              aria-pressed={previewScope === 'single'}
              onClick={() => setPreviewScope('single')}
              className={`min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                previewScope === 'single'
                  ? 'bg-white dark:bg-gray-900 text-[#0066FF] dark:text-sky-300 shadow-xs'
                  : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <Eye className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Sadece Bu Ödül</span>
            </button>

            <button
              type="button"
              aria-pressed={previewScope === 'full_set'}
              onClick={() => setPreviewScope('full_set')}
              className={`min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                previewScope === 'full_set'
                  ? 'bg-white dark:bg-gray-900 text-[#0066FF] dark:text-sky-300 shadow-xs'
                  : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Tüm Kış Seti</span>
            </button>
          </div>

          {/* Real Talko Profile Card Preview */}
          <article
            aria-label="Talko profil önizleme kartı"
            className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 overflow-hidden shadow-sm"
          >
            <CosmeticProfileCover
              profileTheme={effectiveCosmetics.profileTheme}
              heightClass="h-24"
            />

            <div className="px-5 pb-5">
              <div className="-mt-12 mb-3.5 flex items-end justify-between gap-2">
                <div className="relative inline-block">
                  <CosmeticAvatarFrame
                    size="2xl"
                    avatarFrame={effectiveCosmetics.avatarFrame}
                    avatarEffect={effectiveCosmetics.avatarEffect}
                    innerClassName="bg-blue-100 dark:bg-gray-800 border-4 border-white dark:border-gray-900 text-[#0066FF] dark:text-blue-400 shadow-sm"
                  >
                    <UserAvatar
                      src={profile?.avatar_url}
                      alt={displayName}
                      iconClassName="w-10 h-10"
                      iconStrokeWidth={1.75}
                    />
                  </CosmeticAvatarFrame>
                  {!isOfficial && (
                    <PresenceDot
                      isOnline
                      size="lg"
                      className="absolute bottom-0.5 right-0.5 z-10"
                    />
                  )}
                </div>

                <span className="px-2 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/60 border border-sky-200/80 dark:border-sky-800/60 text-[10.5px] font-bold text-[#0066FF] dark:text-sky-300">
                  {previewScope === 'full_set'
                    ? '4 Kozmetik Aktif'
                    : catalog?.slotLabel ?? 'Kozmetik'}
                </span>
              </div>

              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <h4 className="font-display text-lg font-bold text-gray-900 dark:text-white break-words [overflow-wrap:anywhere]">
                    {displayName}
                  </h4>
                  {isOfficial ? (
                    <OfficialBadge isOfficial size="md" />
                  ) : (
                    <VerifiedBadge
                      isVerified={profile?.is_verified}
                      badgeUrl={verifiedBadgeUrl}
                      size="md"
                    />
                  )}
                  <CosmeticProfileBadge
                    profileBadge={effectiveCosmetics.profileBadge}
                    size="md"
                  />
                  {role === 'admin' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-gray-900 text-white dark:bg-blue-600">
                      <ShieldCheck className="w-3 h-3" />
                      Yönetici
                    </span>
                  )}
                  {role === 'moderator' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-100 text-[#0066FF] dark:bg-blue-950/60 dark:text-blue-300">
                      <Shield className="w-3 h-3" />
                      Moderatör
                    </span>
                  )}
                </div>

                <p className="text-sm font-medium text-[#0066FF] dark:text-blue-400 break-words [overflow-wrap:anywhere]">
                  @{username}
                </p>

                {isOfficial ? (
                  <p className="text-xs font-semibold text-[#0066FF] dark:text-blue-400 inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>Resmî Hesap</span>
                  </p>
                ) : (
                  <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"
                    />
                    <span>Çevrimiçi</span>
                  </p>
                )}

                <div className="pt-2.5 mt-2.5 border-t border-gray-100 dark:border-gray-800">
                  <p className="text-xs text-gray-600 dark:text-gray-300 leading-relaxed break-words [overflow-wrap:anywhere]">
                    {about}
                  </p>
                </div>
              </div>
            </div>
          </article>

          {/* Selected Reward Info Card (using existing reward image) */}
          <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-950/60 p-3.5 flex items-center gap-3">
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
            Önizleme yalnızca görseldir; ödül kazandırmaz ve profil ayarlarını
            değiştirmez.
          </p>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 bg-white dark:bg-gray-900 border-t border-gray-200/80 dark:border-gray-800 flex items-center justify-end shrink-0">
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
