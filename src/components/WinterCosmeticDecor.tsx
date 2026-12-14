import React, { useState } from 'react';
import { Snowflake } from 'lucide-react';
import {
  LEGENDARY_WINTER_BANNER_IMAGE_URL,
  WINTER_COSMETICS_CATALOG,
} from '../lib/winterFestival';
import type { WinterCosmeticCode } from '../types/talko';

type AvatarCosmeticSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl';

const SIZE_CONFIG: Record<
  AvatarCosmeticSize,
  {
    wrapperClass: string;
    auraInsetClass: string;
    snowDotClass: string;
    badgeShow: boolean;
  }
> = {
  xs: {
    wrapperClass: 'w-7 h-7',
    auraInsetClass: '-inset-1',
    snowDotClass: 'w-2 h-2',
    badgeShow: false,
  },
  sm: {
    wrapperClass: 'w-10 h-10',
    auraInsetClass: '-inset-1',
    snowDotClass: 'w-2.5 h-2.5',
    badgeShow: false,
  },
  md: {
    wrapperClass: 'w-11 h-11',
    auraInsetClass: '-inset-1',
    snowDotClass: 'w-2.5 h-2.5',
    badgeShow: false,
  },
  lg: {
    wrapperClass: 'w-12 h-12',
    auraInsetClass: '-inset-1.5',
    snowDotClass: 'w-3 h-3',
    badgeShow: false,
  },
  xl: {
    wrapperClass: 'w-20 h-20',
    auraInsetClass: '-inset-2',
    snowDotClass: 'w-4 h-4',
    badgeShow: true,
  },
  '2xl': {
    wrapperClass: 'w-24 h-24',
    auraInsetClass: '-inset-2.5',
    snowDotClass: 'w-4 h-4',
    badgeShow: true,
  },
};

interface CosmeticAvatarFrameProps {
  size: AvatarCosmeticSize;
  avatarFrame?: WinterCosmeticCode | string | null;
  avatarEffect?: WinterCosmeticCode | string | null;
  isGroup?: boolean;
  innerClassName?: string;
  children: React.ReactNode;
}

/**
 * Renders circular or rounded-xl avatar containers with optional Winter Festival
 * frame (snowy_frame) and/or orbiting crystal aura (ice_crystal_effect) without
 * clipping outer rings/auras.
 */
export const CosmeticAvatarFrame: React.FC<CosmeticAvatarFrameProps> = ({
  size,
  avatarFrame,
  avatarEffect,
  isGroup = false,
  innerClassName = '',
  children,
}) => {
  const cfg = SIZE_CONFIG[size];
  const hasSnowyFrame = !isGroup && avatarFrame === 'snowy_frame';
  const hasIceAura = !isGroup && avatarEffect === 'ice_crystal_effect';
  const shapeClass = isGroup
    ? size === 'lg'
      ? 'rounded-2xl'
      : 'rounded-xl'
    : 'rounded-full';

  return (
    <div className={`relative inline-flex items-center justify-center shrink-0 ${cfg.wrapperClass}`}>
      {hasIceAura && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute ${cfg.auraInsetClass} ${shapeClass} talko-cosmetic-ice-aura`}
          style={{
            background:
              'conic-gradient(from 0deg, rgba(56,189,248,0.88), rgba(14,165,233,0.18), rgba(125,211,252,0.92), rgba(59,130,246,0.22), rgba(56,189,248,0.88))',
            filter: 'blur(2.5px)',
          }}
        />
      )}

      <div
        className={`relative w-full h-full ${shapeClass} flex items-center justify-center overflow-hidden ${
          hasSnowyFrame ? 'talko-cosmetic-snowy-frame' : ''
        } ${innerClassName}`}
      >
        {children}

        {hasSnowyFrame && (
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 ${shapeClass} ring-2 ring-inset ring-sky-200/85 dark:ring-sky-300/75`}
          />
        )}
      </div>

      {hasSnowyFrame && cfg.badgeShow && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-1.5 -left-1 w-6 h-6 rounded-full bg-gradient-to-br from-white via-sky-100 to-cyan-200 dark:from-sky-900 dark:via-cyan-800 dark:to-blue-900 border border-sky-300 dark:border-sky-400/70 shadow-sm flex items-center justify-center text-sky-600 dark:text-sky-200"
        >
          <Snowflake className={cfg.snowDotClass} strokeWidth={2.2} />
        </span>
      )}
    </div>
  );
};

interface CosmeticProfileBadgeProps {
  profileBadge?: WinterCosmeticCode | string | null;
  size?: 'xs' | 'sm' | 'md';
}

export const CosmeticProfileBadge: React.FC<CosmeticProfileBadgeProps> = ({
  profileBadge,
  size = 'sm',
}) => {
  const [imgError, setImgError] = useState(false);

  if (profileBadge !== 'snowman_badge') return null;

  const entry = WINTER_COSMETICS_CATALOG.snowman_badge;
  const dims =
    size === 'xs'
      ? 'w-4 h-4'
      : size === 'sm'
        ? 'w-[18px] h-[18px]'
        : 'w-5 h-5';

  return (
    <span
      title={entry.name}
      aria-label={entry.name}
      className={`inline-flex items-center justify-center rounded-full overflow-hidden shrink-0 ring-1 ring-sky-300/80 dark:ring-sky-500/60 bg-gradient-to-br from-sky-100 to-blue-200 dark:from-sky-900 dark:to-blue-950 shadow-2xs select-none ${dims}`}
    >
      {!imgError ? (
        <img
          src={entry.imageUrl}
          alt={entry.name}
          referrerPolicy="no-referrer"
          draggable={false}
          onError={() => setImgError(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <span className="text-[10px] leading-none" aria-hidden="true">
          ⛄
        </span>
      )}
    </span>
  );
};

interface CosmeticProfileCoverProps {
  profileTheme?: WinterCosmeticCode | string | null;
  heightClass?: string;
}

export const CosmeticProfileCover: React.FC<CosmeticProfileCoverProps> = ({
  profileTheme,
  heightClass = 'h-24',
}) => {
  const [imgError, setImgError] = useState(false);
  const isLegendary = profileTheme === 'legendary_winter_profile';

  if (!isLegendary) {
    return (
      <div className={`${heightClass} bg-[#0066FF] dark:bg-blue-700`} />
    );
  }

  return (
    <div
      className={`relative ${heightClass} overflow-hidden bg-gradient-to-br from-[#071832] via-[#0B3B69] to-[#1C2A6E]`}
    >
      {!imgError && (
        <img
          src={LEGENDARY_WINTER_BANNER_IMAGE_URL}
          alt="Efsanevi Kış Profili arka planı"
          referrerPolicy="no-referrer"
          draggable={false}
          onError={() => setImgError(true)}
          className="absolute inset-0 w-full h-full object-cover opacity-90"
        />
      )}
      <div
        aria-hidden="true"
        className="talko-cosmetic-legendary-aurora pointer-events-none absolute inset-0 bg-gradient-to-r from-emerald-400/20 via-sky-300/20 to-violet-400/25 mix-blend-screen"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-black/15"
      />
      <div className="relative z-10 h-full px-4 py-2.5 flex items-start justify-end">
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-950/55 backdrop-blur-xs border border-sky-200/30 text-[10px] font-bold text-sky-100 tracking-wide">
          <Snowflake className="w-3 h-3 text-sky-300" />
          Efsanevi Kış
        </span>
      </div>
    </div>
  );
};
