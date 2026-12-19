import React from 'react';
import { Shield, ShieldCheck } from 'lucide-react';
import type { EquippedWinterCosmetics, UserRole } from '../types/talko';
import { OfficialBadge } from './OfficialBadge';
import { PresenceDot } from './PresenceDot';
import { UserAvatar } from './UserAvatar';
import { VerifiedBadge } from './VerifiedBadge';
import {
  CosmeticAvatarFrame,
  CosmeticProfileBadge,
  CosmeticProfileCover,
} from './WinterCosmeticDecor';

export type TalkoProfileLayoutVariant = 'own' | 'card';

export function formatTalkoJoinedDate(isoDate?: string | null): string | null {
  if (!isoDate) return null;
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

interface TalkoProfileShowcaseProps {
  variant: TalkoProfileLayoutVariant;
  displayName: string;
  username?: string | null;
  email?: string | null;
  about?: string | null;
  avatarUrl?: string | null;
  userId?: string | null;
  isOfficial?: boolean;
  isVerified?: boolean | null;
  verifiedBadgeUrl?: string | null;
  role?: UserRole | null;
  cosmetics: EquippedWinterCosmetics;
  showDisplayName?: boolean;
  isOnline?: boolean;
  statusLabel?: string | null;
  joinedDateLabel?: string | null;
  showPresence?: boolean;
  avatarOverlay?: React.ReactNode;
  avatarRowRight?: React.ReactNode;
  belowAvatarSlot?: React.ReactNode;
  identityOverride?: React.ReactNode;
  children?: React.ReactNode;
}

const AVATAR_INNER_BASE_CLASS =
  'bg-blue-100 dark:bg-gray-800 border-white dark:border-gray-900 text-[#0066FF] dark:text-blue-400 shadow-sm';

/**
 * Single shared Talko profile header & identity renderer used across real
 * profile views (OwnProfileModal, UserProfileCardModal, UserProfileView) and
 * the Winter Festival reward preview so cosmetics render 1:1 identically.
 */
export const TalkoProfileShowcase: React.FC<TalkoProfileShowcaseProps> = ({
  variant,
  displayName,
  username,
  email,
  about,
  avatarUrl,
  userId = null,
  isOfficial = false,
  isVerified = false,
  verifiedBadgeUrl = null,
  role = null,
  cosmetics,
  showDisplayName = true,
  isOnline = false,
  statusLabel = null,
  joinedDateLabel = null,
  showPresence = true,
  avatarOverlay,
  avatarRowRight,
  belowAvatarSlot,
  identityOverride,
  children,
}) => {
  const cleanUsername = username?.trim() || '';
  const shownUsername = cleanUsername
    ? cleanUsername.startsWith('@')
      ? cleanUsername
      : `@${cleanUsername}`
    : '';
  const trimmedAbout = about?.trim() || '';

  const hasFramedCosmetic = Boolean(
    cosmetics.avatarFrame === 'snowy_frame' ||
      cosmetics.avatarEffect === 'ice_crystal_effect'
  );
  const avatarInnerClass = `${hasFramedCosmetic ? 'border-[3px]' : 'border-4'} ${AVATAR_INNER_BASE_CLASS}`;

  if (variant === 'own') {
    return (
      <>
        <CosmeticProfileCover
          profileTheme={cosmetics.profileTheme}
          heightClass="h-24"
        />

        <div className="px-5 pb-5">
          <div className="relative z-20 flex items-end justify-between gap-3 -mt-10 mb-3">
            <div className="relative shrink-0">
              <CosmeticAvatarFrame
                size="xl"
                avatarFrame={cosmetics.avatarFrame}
                avatarEffect={cosmetics.avatarEffect}
                innerClassName={avatarInnerClass}
              >
                <UserAvatar
                  src={avatarUrl}
                  alt={displayName}
                  userId={userId}
                  iconClassName="w-9 h-9"
                  iconStrokeWidth={1.75}
                />
                {avatarOverlay}
              </CosmeticAvatarFrame>
            </div>

            {avatarRowRight}
          </div>

          {belowAvatarSlot}

          {identityOverride ?? (
            <div className={`space-y-1 min-w-0 ${children ? 'mb-5' : ''}`}>
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <p className="font-display text-lg font-bold text-gray-900 dark:text-white break-words [overflow-wrap:anywhere]">
                  {displayName}
                </p>
                {isOfficial ? (
                  <OfficialBadge isOfficial size="md" />
                ) : (
                  <VerifiedBadge
                    isVerified={isVerified}
                    badgeUrl={verifiedBadgeUrl}
                    size="md"
                  />
                )}
                <CosmeticProfileBadge
                  profileBadge={cosmetics.profileBadge}
                  size="lg"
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

              {isOfficial && (
                <p className="text-xs font-semibold text-[#0066FF] dark:text-blue-400">
                  Resmî Hesap
                </p>
              )}

              {shownUsername && (
                <p className="text-sm font-medium text-[#0066FF] dark:text-blue-400 break-words [overflow-wrap:anywhere]">
                  {shownUsername}
                </p>
              )}

              {email && (
                <p className="text-xs text-gray-500 dark:text-gray-400 break-words [overflow-wrap:anywhere]">
                  {email}
                </p>
              )}

              {trimmedAbout && (
                <p className="text-xs text-gray-600 dark:text-gray-300 pt-1.5 leading-relaxed break-words [overflow-wrap:anywhere]">
                  {trimmedAbout}
                </p>
              )}
            </div>
          )}

          {children}
        </div>
      </>
    );
  }

  return (
    <>
      <CosmeticProfileCover
        profileTheme={cosmetics.profileTheme}
        heightClass="h-24"
      />

      <div className="px-5 pb-6">
        <div className="relative z-20 -mt-12 mb-4">
          <div className="relative inline-flex leading-none">
            <CosmeticAvatarFrame
              size="2xl"
              avatarFrame={cosmetics.avatarFrame}
              avatarEffect={cosmetics.avatarEffect}
              innerClassName={avatarInnerClass}
            >
              <UserAvatar
                src={avatarUrl}
                alt={displayName}
                userId={userId}
                iconClassName="w-10 h-10"
                iconStrokeWidth={1.75}
              />
              {avatarOverlay}
            </CosmeticAvatarFrame>
            {!isOfficial && showPresence && (
              <PresenceDot
                isOnline={isOnline}
                size="lg"
                className="absolute bottom-0.5 right-0.5 z-40"
              />
            )}
          </div>
        </div>

        {belowAvatarSlot}

        <div className="space-y-1.5 min-w-0">
          {showDisplayName && displayName && (
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <h3 className="font-display text-xl font-bold text-gray-900 dark:text-white break-words [overflow-wrap:anywhere]">
                {displayName}
              </h3>
              {isOfficial ? (
                <OfficialBadge isOfficial size="md" />
              ) : (
                <VerifiedBadge
                  isVerified={isVerified}
                  badgeUrl={verifiedBadgeUrl}
                  size="md"
                />
              )}
              <CosmeticProfileBadge
                profileBadge={cosmetics.profileBadge}
                size="lg"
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
          )}

          {shownUsername && (
            <p className="text-sm font-medium text-[#0066FF] dark:text-blue-400 break-words [overflow-wrap:anywhere]">
              {shownUsername}
            </p>
          )}

          {isOfficial ? (
            <div className="pt-0.5">
              <p className="text-xs font-semibold text-[#0066FF] dark:text-blue-400 inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span>Resmî Hesap</span>
              </p>
            </div>
          ) : (
            statusLabel && (
              <p
                className={`text-xs font-medium inline-flex items-center gap-1.5 ${
                  isOnline
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-gray-500 dark:text-gray-400'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    isOnline
                      ? 'bg-emerald-500'
                      : 'bg-gray-400 dark:bg-gray-500'
                  }`}
                />
                <span>{statusLabel}</span>
              </p>
            )
          )}

          {joinedDateLabel && (
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Talko’ya katıldı: {joinedDateLabel}
            </p>
          )}

          {trimmedAbout && (
            <div className="pt-3 mt-3 border-t border-gray-100 dark:border-gray-800 space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                Biyografi
              </p>
              <p className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                {trimmedAbout}
              </p>
            </div>
          )}
        </div>

        {children}
      </div>
    </>
  );
};
