import React, { useId, useState } from 'react';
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
    frameInsetClass: string;
    crystalInsetClass: string;
    detailed: boolean;
  }
> = {
  xs: {
    wrapperClass: 'w-7 h-7',
    auraInsetClass: '-inset-[3px]',
    frameInsetClass: '-inset-[2px]',
    crystalInsetClass: '-inset-[5px]',
    detailed: false,
  },
  sm: {
    wrapperClass: 'w-10 h-10',
    auraInsetClass: '-inset-[4px]',
    frameInsetClass: '-inset-[3px]',
    crystalInsetClass: '-inset-[7px]',
    detailed: false,
  },
  md: {
    wrapperClass: 'w-11 h-11',
    auraInsetClass: '-inset-[4px]',
    frameInsetClass: '-inset-[3px]',
    crystalInsetClass: '-inset-[7px]',
    detailed: false,
  },
  lg: {
    wrapperClass: 'w-12 h-12',
    auraInsetClass: '-inset-[5px]',
    frameInsetClass: '-inset-[5px]',
    crystalInsetClass: '-inset-[9px]',
    detailed: true,
  },
  xl: {
    wrapperClass: 'w-20 h-20',
    auraInsetClass: '-inset-[8px]',
    frameInsetClass: '-inset-[10px]',
    crystalInsetClass: '-inset-[16px]',
    detailed: true,
  },
  '2xl': {
    wrapperClass: 'w-24 h-24',
    auraInsetClass: '-inset-[10px]',
    frameInsetClass: '-inset-[12px]',
    crystalInsetClass: '-inset-[19px]',
    detailed: true,
  },
};

/** 6-point symmetrical geometric snowflake centered at (0, 0). */
const SnowflakeGlyph: React.FC<{
  radius: number;
  stroke: string;
  strokeWidth?: number;
  fill?: string;
  withDots?: boolean;
}> = ({ radius, stroke, strokeWidth = 1.2, fill = '#FFFFFF', withDots = false }) => {
  const arms = [0, 60, 120];
  const branchPos = radius * 0.58;
  const branchLen = radius * 0.34;

  return (
    <g>
      {arms.map((deg) => (
        <g key={deg} transform={`rotate(${deg})`}>
          <line
            x1={0}
            y1={-radius}
            x2={0}
            y2={radius}
            stroke={stroke}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />
          <path
            d={`M ${-branchLen} ${-branchPos - branchLen * 0.45} L 0 ${-branchPos} L ${branchLen} ${-branchPos - branchLen * 0.45}`}
            fill="none"
            stroke={stroke}
            strokeWidth={strokeWidth * 0.85}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d={`M ${-branchLen} ${branchPos + branchLen * 0.45} L 0 ${branchPos} L ${branchLen} ${branchPos + branchLen * 0.45}`}
            fill="none"
            stroke={stroke}
            strokeWidth={strokeWidth * 0.85}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      ))}
      <circle cx={0} cy={0} r={radius * 0.24} fill={fill} stroke={stroke} strokeWidth={0.6} />
      {withDots &&
        [0, 60, 120, 180, 240, 300].map((deg) => {
          const rad = (deg * Math.PI) / 180;
          return (
            <circle
              key={deg}
              cx={Math.sin(rad) * radius}
              cy={-Math.cos(rad) * radius}
              r={radius * 0.13}
              fill={fill}
            />
          );
        })}
    </g>
  );
};

/**
 * Ornate perimeter-only SVG bezel for Karlı Profil Çerçevesi (snowy_frame).
 * Center stays fully open so the profile photo is never covered.
 */
const SnowyFrameOverlaySvg: React.FC<{ detailed: boolean }> = ({ detailed }) => {
  const uid = useId().replace(/:/g, '');
  const metalGradId = `talko-sf-metal-${uid}`;
  const snowGradId = `talko-sf-snow-${uid}`;
  const iceGradId = `talko-sf-ice-${uid}`;
  const frostStrokeId = `talko-sf-frost-${uid}`;
  const glowFilterId = `talko-sf-glow-${uid}`;

  return (
    <svg
      viewBox="0 0 120 120"
      fill="none"
      aria-hidden="true"
      className="w-full h-full overflow-visible select-none"
    >
      <defs>
        <linearGradient id={metalGradId} x1="15" y1="8" x2="105" y2="112" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="28%" stopColor="#BAE6FD" />
          <stop offset="56%" stopColor="#38BDF8" />
          <stop offset="82%" stopColor="#E0F2FE" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>

        <linearGradient id={snowGradId} x1="60" y1="4" x2="60" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="68%" stopColor="#F0F9FF" />
          <stop offset="100%" stopColor="#BAE6FD" />
        </linearGradient>

        <linearGradient id={iceGradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#F0F9FF" stopOpacity="0.98" />
          <stop offset="48%" stopColor="#7DD3FC" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#0369A1" stopOpacity="0.92" />
        </linearGradient>

        <linearGradient id={frostStrokeId} x1="60" y1="10" x2="60" y2="110" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E0F2FE" />
          <stop offset="50%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#BAE6FD" />
        </linearGradient>

        <filter id={glowFilterId} x="-25%" y="-25%" width="150%" height="150%">
          <feDropShadow dx="0" dy="1" stdDeviation="1.4" floodColor="#0284C7" floodOpacity="0.45" />
        </filter>
      </defs>

      {/* Outer icy shadow groove + double-beveled frost ring */}
      <circle
        cx="60"
        cy="60"
        r="50.5"
        stroke="#0C4A6E"
        strokeOpacity="0.28"
        strokeWidth="6.2"
      />
      <circle
        cx="60"
        cy="60"
        r="49.5"
        stroke={`url(#${metalGradId})`}
        strokeWidth={detailed ? '4.4' : '5.2'}
        filter={`url(#${glowFilterId})`}
      />
      <circle
        cx="60"
        cy="60"
        r="47.2"
        stroke="#FFFFFF"
        strokeOpacity="0.88"
        strokeWidth="0.95"
      />
      <circle
        cx="60"
        cy="60"
        r="51.9"
        stroke="#0EA5E9"
        strokeOpacity="0.58"
        strokeWidth="0.9"
        strokeDasharray={detailed ? '4 2.5' : undefined}
      />

      {detailed ? (
        <>
          {/* Symmetrical frost filigree vines hugging outer left/right arcs */}
          <g stroke={`url(#${frostStrokeId})`} strokeWidth="1.25" strokeLinecap="round" fill="none">
            {/* Left filigree arc */}
            <path d="M 10.5 46 C 5.5 54, 5.5 66, 10.5 74" />
            <path d="M 8 53 C 4.5 51, 3.5 48, 5 45" />
            <path d="M 8 67 C 4.5 69, 3.5 72, 5 75" />
            <path d="M 14 34 C 9.5 36, 8 40, 10.5 43" />
            <path d="M 14 86 C 9.5 84, 8 80, 10.5 77" />

            {/* Right filigree arc */}
            <path d="M 109.5 46 C 114.5 54, 114.5 66, 109.5 74" />
            <path d="M 112 53 C 115.5 51, 116.5 48, 115 45" />
            <path d="M 112 67 C 115.5 69, 116.5 72, 115 75" />
            <path d="M 106 34 C 110.5 36, 112 40, 109.5 43" />
            <path d="M 106 86 C 110.5 84, 112 80, 109.5 77" />

            {/* Bottom cradle scroll */}
            <path d="M 41 107 C 47 111.5, 53 113, 60 113 C 67 113, 73 111.5, 79 107" />
          </g>

          {/* Small sapphire bezel gems at left & right midpoints */}
          <g filter={`url(#${glowFilterId})`}>
            <polygon points="8.5,60 11.2,56.6 13.9,60 11.2,63.4" fill={`url(#${iceGradId})`} stroke="#FFFFFF" strokeWidth="0.7" />
            <polygon points="106.1,60 108.8,56.6 111.5,60 108.8,63.4" fill={`url(#${iceGradId})`} stroke="#FFFFFF" strokeWidth="0.7" />
          </g>

          {/* Sculpted powdery snowbank hugging upper rim (stays strictly outside photo) */}
          <g filter={`url(#${glowFilterId})`}>
            <path
              d="M 27 21.5 C 31.5 14.5, 41 11.5, 48.5 10.5 C 53 5.2, 66 4.8, 71.5 10 C 79.5 10.6, 89 14.2, 93 21 C 94.5 23.4, 92 25.4, 89.2 23.6 C 84.2 19.6, 76.5 16.2, 68.5 15 C 63 14.2, 56 14.3, 50.2 15.2 C 42.2 16.6, 35.2 19.8, 30.8 23.8 C 28 25.6, 25.4 23.9, 27 21.5 Z"
              fill={`url(#${snowGradId})`}
              stroke="#7DD3FC"
              strokeWidth="0.9"
            />
            {/* Soft upper highlight crest on snow */}
            <path
              d="M 48.5 10.5 C 54 6.7, 65 6.3, 70.5 10.2"
              stroke="#FFFFFF"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
            {/* Subtle powdery shadow along lower curve of snow cap */}
            <path
              d="M 33.5 19.8 C 43 13.8, 75 13.6, 86.5 19.5"
              stroke="#7DD3FC"
              strokeOpacity="0.45"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
          </g>

          {/* Delicate outer frost crystal spire crown centered at top */}
          <g transform="translate(60, 4.8)" filter={`url(#${glowFilterId})`}>
            <polygon points="0,-5.5 2.4,-0.5 0,2.8 -2.4,-0.5" fill="#E0F2FE" stroke="#0284C7" strokeWidth="0.65" />
            <polygon points="0,-5.5 2.4,-0.5 0,2.8" fill="#7DD3FC" fillOpacity="0.72" />
            <polygon points="-4.2,1.6 -2.6,-2.5 -1.1,2.2" fill="#BAE6FD" stroke="#0369A1" strokeWidth="0.5" />
            <polygon points="4.2,1.6 2.6,-2.5 1.1,2.2" fill="#F0F9FF" stroke="#0369A1" strokeWidth="0.5" />
          </g>

          {/* Slender outer icicles on outer-lower corners (pointing down & clear of avatar center) */}
          <g fill={`url(#${iceGradId})`} stroke="#0369A1" strokeOpacity="0.5" strokeWidth="0.45">
            <polygon points="26,95 28.2,97.2 26.8,107.2 25.1,96.8" />
            <polygon points="31.5,101.2 33.3,102.8 32.1,109.8 30.8,102.4" />
            <polygon points="94,95 91.8,97.2 93.2,107.2 94.9,96.8" />
            <polygon points="88.5,101.2 86.7,102.8 87.9,109.8 89.2,102.4" />
          </g>

          {/* Delicate edge icicle droplets along outer top-left / top-right shoulders */}
          <g fill="#E0F2FE" stroke="#38BDF8" strokeWidth="0.45">
            <polygon points="28.6,23.2 30.6,23.8 29.5,29.5" />
            <polygon points="91.4,23.2 89.4,23.8 90.5,29.5" />
            <polygon points="22.8,29.2 24.4,30.1 22.9,34.4" />
          </g>

          {/* Crisp symmetrical 6-point snowflakes */}
          <g transform="translate(22, 26)" filter={`url(#${glowFilterId})`}>
            <circle cx="0" cy="0" r="8.2" fill="#0C4A6E" fillOpacity="0.16" />
            <circle cx="0" cy="0" r="7.4" fill="url(#${snowGradId})" stroke="#38BDF8" strokeWidth="0.9" />
            <SnowflakeGlyph radius={5.5} stroke="#0284C7" strokeWidth={1.15} fill="#FFFFFF" withDots />
          </g>

          <g transform="translate(97.5, 29.5)" filter={`url(#${glowFilterId})`}>
            <SnowflakeGlyph radius={6.1} stroke="#E0F2FE" strokeWidth={1.35} fill="#7DD3FC" withDots />
            <SnowflakeGlyph radius={6.1} stroke="#0284C7" strokeWidth={0.55} fill="#FFFFFF" />
          </g>

          {/* Bottom crown snowflake emblem */}
          <g transform="translate(60, 110.5)" filter={`url(#${glowFilterId})`}>
            <circle cx="0" cy="0" r="7.4" fill="#F0F9FF" stroke="#38BDF8" strokeWidth="1" />
            <SnowflakeGlyph radius={5.3} stroke="#0284C7" strokeWidth={1.1} fill="#E0F2FE" />
          </g>

          {/* Twinkling frost diamond glints */}
          <path
            d="M 41 9 L 42 11.4 L 44.4 12.4 L 42 13.4 L 41 15.8 L 40 13.4 L 37.6 12.4 L 40 11.4 Z"
            fill="#FFFFFF"
            className="talko-cosmetic-twinkle"
          />
          <path
            d="M 81.5 11.5 L 82.3 13.3 L 84.1 14.1 L 82.3 14.9 L 81.5 16.7 L 80.7 14.9 L 78.9 14.1 L 80.7 13.3 Z"
            fill="#E0F2FE"
            className="talko-cosmetic-twinkle"
            style={{ animationDelay: '1.2s' }}
          />
          <path
            d="M 103 82 L 103.8 83.8 L 105.6 84.6 L 103.8 85.4 L 103 87.2 L 102.2 85.4 L 100.4 84.6 L 102.2 83.8 Z"
            fill="#BAE6FD"
            className="talko-cosmetic-twinkle"
            style={{ animationDelay: '0.6s' }}
          />
        </>
      ) : (
        <>
          {/* Compact crisp crown for list rows (xs/sm/md) */}
          <path
            d="M 32 18.5 C 40 11.2, 50 9, 60 9 C 70 9, 80 11.2, 88 18.5 C 83 15.4, 72 13, 60 13 C 48 13, 37 15.4, 32 18.5 Z"
            fill={`url(#${snowGradId})`}
            stroke="#38BDF8"
            strokeWidth="0.8"
          />
          <g transform="translate(24, 24)">
            <SnowflakeGlyph radius={6.5} stroke="#0284C7" strokeWidth={1.35} fill="#FFFFFF" />
          </g>
          <polygon points="60,2.5 63.2,8.5 60,11.5 56.8,8.5" fill="#E0F2FE" stroke="#0284C7" strokeWidth="0.7" />
        </>
      )}
    </svg>
  );
};

/**
 * Orbiting faceted ice-crystal prism overlay for Buz Kristali Avatar Efekti (ice_crystal_effect).
 * Sits cleanly outside the avatar rim (and outside snowy_frame when stacked).
 */
const IceCrystalOverlaySvg: React.FC<{ detailed: boolean }> = ({ detailed }) => {
  const uid = useId().replace(/:/g, '');
  const prismLightId = `talko-ic-light-${uid}`;
  const prismDeepId = `talko-ic-deep-${uid}`;
  const ringGradId = `talko-ic-ring-${uid}`;
  const glowId = `talko-ic-glow-${uid}`;

  const cardinalAngles = [0, 90, 180, 270];
  const diagonalAngles = [45, 135, 225, 315];

  return (
    <svg
      viewBox="0 0 136 136"
      fill="none"
      aria-hidden="true"
      className="w-full h-full overflow-visible select-none"
    >
      <defs>
        <linearGradient id={prismLightId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="35%" stopColor="#BAE6FD" />
          <stop offset="72%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>

        <linearGradient id={prismDeepId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#7DD3FC" />
          <stop offset="48%" stopColor="#0EA5E9" />
          <stop offset="100%" stopColor="#1D4ED8" />
        </linearGradient>

        <linearGradient id={ringGradId} x1="12" y1="12" x2="124" y2="124" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E0F2FE" stopOpacity="0.95" />
          <stop offset="30%" stopColor="#38BDF8" stopOpacity="0.5" />
          <stop offset="55%" stopColor="#A5F3FC" stopOpacity="0.95" />
          <stop offset="80%" stopColor="#3B82F6" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#E0F2FE" stopOpacity="0.95" />
        </linearGradient>

        <filter id={glowId} x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="0" dy="0" stdDeviation="2.1" floodColor="#38BDF8" floodOpacity="0.65" />
        </filter>
      </defs>

      {/* Outer rotating prismatic crystal ring + faceted spires */}
      <g className="talko-cosmetic-ice-ring-orbit" style={{ transformOrigin: '68px 68px' }}>
        <circle
          cx="68"
          cy="68"
          r="53.5"
          stroke={`url(#${ringGradId})`}
          strokeWidth={detailed ? '1.8' : '2.2'}
          filter={`url(#${glowId})`}
        />

        {cardinalAngles.map((angle) => (
          <g key={angle} transform={`rotate(${angle} 68 68)`} filter={`url(#${glowId})`}>
            {/* Main tall crystal spire pointing radially outward */}
            <polygon
              points="68,1.5 73.2,11.2 68,16.5 62.8,11.2"
              fill={`url(#${prismLightId})`}
              stroke="#E0F2FE"
              strokeWidth="0.65"
            />
            <polygon
              points="68,1.5 73.2,11.2 68,16.5"
              fill={`url(#${prismDeepId})`}
              fillOpacity="0.82"
            />
            <line x1="68" y1="2" x2="68" y2="16" stroke="#FFFFFF" strokeWidth="0.7" strokeOpacity="0.9" />

            {detailed && (
              <>
                {/* Flanked twin mini-crystals forming a crystalline bouquet */}
                <polygon
                  points="59.2,7.2 64.2,13.6 62,16.2 58.6,12"
                  fill={`url(#${prismLightId})`}
                  stroke="#BAE6FD"
                  strokeWidth="0.45"
                />
                <polygon
                  points="76.8,7.2 71.8,13.6 74,16.2 77.4,12"
                  fill={`url(#${prismDeepId})`}
                  stroke="#BAE6FD"
                  strokeWidth="0.45"
                />
              </>
            )}
          </g>
        ))}

        {diagonalAngles.map((angle) => (
          <g key={angle} transform={`rotate(${angle} 68 68)`}>
            <polygon
              points="68,5.8 71.6,12.2 68,16.2 64.4,12.2"
              fill={`url(#${prismLightId})`}
              stroke="#E0F2FE"
              strokeWidth="0.55"
            />
            <polygon
              points="68,5.8 71.6,12.2 68,16.2"
              fill={`url(#${prismDeepId})`}
              fillOpacity="0.72"
            />
          </g>
        ))}
      </g>

      {/* Counter-rotating delicate sparkle constellation */}
      {detailed && (
        <g className="talko-cosmetic-ice-ring-reverse" style={{ transformOrigin: '68px 68px' }}>
          <circle
            cx="68"
            cy="68"
            r="57.2"
            stroke="#BAE6FD"
            strokeOpacity="0.42"
            strokeWidth="0.8"
            strokeDasharray="2 7"
          />
          {[22, 112, 202, 292].map((angle, idx) => (
            <g key={angle} transform={`rotate(${angle} 68 68)`}>
              <path
                d="M 68 7.5 L 69.1 10.6 L 72.2 11.7 L 69.1 12.8 L 68 15.9 L 66.9 12.8 L 63.8 11.7 L 66.9 10.6 Z"
                fill="#FFFFFF"
                className="talko-cosmetic-twinkle"
                style={{ animationDelay: `${idx * 0.75}s` }}
              />
            </g>
          ))}
        </g>
      )}
    </svg>
  );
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
 * Renders circular or rounded-xl avatar containers with ornate Winter Festival
 * frame (snowy_frame) and/or orbiting faceted crystal aura (ice_crystal_effect)
 * strictly around the perimeter so the profile photo stays fully visible.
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
      {/* Layer 1: Soft prismatic sapphire-cyan halo behind avatar */}
      {hasIceAura && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute ${cfg.auraInsetClass} ${shapeClass} talko-cosmetic-ice-aura`}
          style={{
            background:
              'conic-gradient(from 0deg, rgba(125,211,252,0.85), rgba(14,165,233,0.12), rgba(56,189,248,0.92), rgba(59,130,246,0.18), rgba(165,243,252,0.88), rgba(14,165,233,0.12), rgba(125,211,252,0.85))',
            filter: cfg.detailed ? 'blur(4.5px)' : 'blur(2.5px)',
          }}
        />
      )}

      {/* Layer 2: Avatar photo container (never covered by decorations) */}
      <div
        className={`relative z-10 w-full h-full ${shapeClass} flex items-center justify-center overflow-hidden ${
          hasSnowyFrame ? 'talko-cosmetic-snowy-frame' : ''
        } ${innerClassName}`}
      >
        {children}

        {hasSnowyFrame && (
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 ${shapeClass} ring-1 ring-inset ring-sky-200/80 dark:ring-sky-300/70`}
          />
        )}
      </div>

      {/* Layer 3: Ornate perimeter snowy frame SVG */}
      {hasSnowyFrame && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute z-20 ${cfg.frameInsetClass} flex items-center justify-center`}
        >
          <SnowyFrameOverlaySvg detailed={cfg.detailed} />
        </div>
      )}

      {/* Layer 4: Orbiting faceted ice-crystal spires SVG */}
      {hasIceAura && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute z-30 ${cfg.crystalInsetClass} flex items-center justify-center`}
        >
          <IceCrystalOverlaySvg detailed={cfg.detailed} />
        </div>
      )}
    </div>
  );
};

/**
 * Crisp custom SVG shield emblem for Kardan Adam Rozeti (snowman_badge).
 * Stays razor-sharp at every size without dark photo borders.
 */
const SnowmanShieldBadgeSvg: React.FC = () => {
  const uid = useId().replace(/:/g, '');
  const metalId = `talko-sb-metal-${uid}`;
  const enamelId = `talko-sb-enamel-${uid}`;
  const skyId = `talko-sb-sky-${uid}`;
  const bodyId = `talko-sb-body-${uid}`;
  const scarfId = `talko-sb-scarf-${uid}`;
  const shineId = `talko-sb-shine-${uid}`;

  return (
    <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className="w-full h-full">
      <defs>
        <linearGradient id={metalId} x1="8" y1="4" x2="56" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="28%" stopColor="#CBD5E1" />
          <stop offset="56%" stopColor="#F8FAFC" />
          <stop offset="84%" stopColor="#64748B" />
          <stop offset="100%" stopColor="#E2E8F0" />
        </linearGradient>

        <linearGradient id={enamelId} x1="12" y1="8" x2="52" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67E8F9" />
          <stop offset="50%" stopColor="#06B6D4" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>

        <linearGradient id={skyId} x1="32" y1="10" x2="32" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0369A1" />
          <stop offset="52%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#E0F2FE" />
        </linearGradient>

        <radialGradient id={bodyId} cx="42%" cy="32%" r="68%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="72%" stopColor="#F1F5F9" />
          <stop offset="100%" stopColor="#CBD5E1" />
        </radialGradient>

        <linearGradient id={scarfId} x1="18" y1="30" x2="46" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2563EB" />
          <stop offset="50%" stopColor="#0066FF" />
          <stop offset="100%" stopColor="#1E3A8A" />
        </linearGradient>

        <linearGradient id={shineId} x1="10" y1="6" x2="40" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.46" />
          <stop offset="55%" stopColor="#FFFFFF" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>

        <clipPath id={`talko-sb-clip-${uid}`}>
          <path d="M 32 10.5 L 50 17.2 L 48.2 35.8 C 46.8 45.2, 40.5 52, 32 55.6 C 23.5 52, 17.2 45.2, 15.8 35.8 L 14 17.2 Z" />
        </clipPath>
      </defs>

      {/* Outer brushed silver shield */}
      <path
        d="M 32 3 L 56.5 12.2 L 54.2 36.2 C 52.4 48.4, 44 57.2, 32 61.5 C 20 57.2, 11.6 48.4, 9.8 36.2 L 7.5 12.2 Z"
        fill={`url(#${metalId})`}
        stroke="#0F172A"
        strokeOpacity="0.35"
        strokeWidth="1.2"
      />

      {/* Luminous glacier-cyan enamel channel */}
      <path
        d="M 32 6.8 L 53.2 14.8 L 51.2 35.8 C 49.6 46.6, 42.2 54.4, 32 58.3 C 21.8 54.4, 14.4 46.6, 12.8 35.8 L 10.8 14.8 Z"
        fill={`url(#${enamelId})`}
      />

      {/* Inner icy sky shield face */}
      <g clipPath={`url(#talko-sb-clip-${uid})`}>
        <rect x="10" y="9" width="44" height="48" fill={`url(#${skyId})`} />

        {/* Frosty pine silhouettes in background */}
        <polygon points="15,44 20.5,27 26,44" fill="#0C4A6E" fillOpacity="0.32" />
        <polygon points="39,45 45,25 51,45" fill="#0C4A6E" fillOpacity="0.28" />

        {/* Delicate drifting snowflakes */}
        <circle cx="19.5" cy="18" r="1.4" fill="#FFFFFF" fillOpacity="0.9" />
        <circle cx="44" cy="19.5" r="1.5" fill="#FFFFFF" fillOpacity="0.88" />
        <circle cx="24" cy="14" r="1" fill="#E0F2FE" />
        <circle cx="39" cy="13.5" r="1.1" fill="#E0F2FE" />
        <circle cx="46.5" cy="28" r="1.1" fill="#FFFFFF" fillOpacity="0.82" />
        <circle cx="17" cy="29" r="1.1" fill="#FFFFFF" fillOpacity="0.78" />

        {/* Plump shaded snowman body & head */}
        <ellipse cx="32" cy="49.5" rx="14.5" ry="13.2" fill={`url(#${bodyId})`} stroke="#0F172A" strokeOpacity="0.18" strokeWidth="1" />
        <circle cx="32" cy="27.2" r="9.6" fill={`url(#${bodyId})`} stroke="#0F172A" strokeOpacity="0.18" strokeWidth="1" />

        {/* Warm winter beanie / frost rim accent on snowman head */}
        <path d="M 23.2 21.8 C 26 16.2, 38 16.2, 40.8 21.8 C 37 20, 27 20, 23.2 21.8 Z" fill="#0066FF" />
        <ellipse cx="32" cy="21.6" rx="9.4" ry="2.2" fill="#FFFFFF" stroke="#BAE6FD" strokeWidth="0.6" />
        <circle cx="32" cy="15.8" r="2.6" fill="#FFFFFF" stroke="#BAE6FD" strokeWidth="0.6" />

        {/* Eyes & coal smile */}
        <circle cx="28.6" cy="25.8" r="1.45" fill="#0F172A" />
        <circle cx="28.1" cy="25.3" r="0.45" fill="#FFFFFF" />
        <circle cx="35.4" cy="25.8" r="1.45" fill="#0F172A" />
        <circle cx="34.9" cy="25.3" r="0.45" fill="#FFFFFF" />

        {/* Bright carrot nose */}
        <polygon points="31.5,27.3 39.2,29.1 31.3,30.2" fill="#F97316" stroke="#C2410C" strokeWidth="0.45" strokeLinejoin="round" />
        <line x1="32.4" y1="28.1" x2="36.6" y2="28.9" stroke="#FDBA74" strokeWidth="0.65" strokeLinecap="round" />

        {/* Cheerful coal smile */}
        <circle cx="27.8" cy="31" r="0.9" fill="#0F172A" />
        <circle cx="30" cy="32.2" r="0.9" fill="#0F172A" />
        <circle cx="32.6" cy="32.4" r="0.9" fill="#0F172A" />
        <circle cx="35" cy="31.8" r="0.9" fill="#0F172A" />

        {/* Cobalt-blue knitted scarf + hanging tail & fringe */}
        <path
          d="M 22 33.8 C 26 37.5, 38 37.5, 42 33.8 L 43 37.8 C 38.2 41.2, 25.8 41.2, 21 37.8 Z"
          fill={`url(#${scarfId})`}
          stroke="#0F172A"
          strokeOpacity="0.24"
          strokeWidth="0.7"
        />
        <path
          d="M 35.8 36.6 L 41.2 35.8 L 43.2 47.4 L 37.2 48.2 Z"
          fill={`url(#${scarfId})`}
          stroke="#0F172A"
          strokeOpacity="0.22"
          strokeWidth="0.7"
        />
        {/* Scarf knit highlight stripes */}
        <path d="M 23.8 36 C 28 38.6, 36 38.6, 40.2 36" stroke="#93C5FD" strokeWidth="0.95" strokeLinecap="round" strokeDasharray="2 2.4" />
        <line x1="36.9" y1="41.5" x2="41.8" y2="40.8" stroke="#93C5FD" strokeWidth="0.9" strokeLinecap="round" />
        <line x1="37.4" y1="45" x2="42.4" y2="44.3" stroke="#93C5FD" strokeWidth="0.9" strokeLinecap="round" />
        {/* Tassel fringe */}
        <path d="M 37.6 48.2 L 37.4 51 M 39.4 48 L 39.4 50.8 M 41.2 47.8 L 41.4 50.6 M 42.8 47.5 L 43.2 50.2" stroke="#1E3A8A" strokeWidth="1" strokeLinecap="round" />

        {/* Coal buttons */}
        <circle cx="30.8" cy="43.5" r="1.55" fill="#0F172A" />
        <circle cx="30.8" cy="48.8" r="1.55" fill="#0F172A" />

        {/* Diagonal glass specular sweep across upper shield */}
        <polygon points="10,9 36,9 14,48 10,48" fill={`url(#${shineId})`} />
      </g>

      {/* Crisp inner hairline rim */}
      <path
        d="M 32 10.5 L 50 17.2 L 48.2 35.8 C 46.8 45.2, 40.5 52, 32 55.6 C 23.5 52, 17.2 45.2, 15.8 35.8 L 14 17.2 Z"
        stroke="#FFFFFF"
        strokeOpacity="0.62"
        strokeWidth="0.85"
      />

      {/* Tiny top apex crystal sparkle */}
      <path
        d="M 32 1.8 L 33.4 5.2 L 36.8 6.6 L 33.4 8 L 32 11.4 L 30.6 8 L 27.2 6.6 L 30.6 5.2 Z"
        fill="#FFFFFF"
        stroke="#38BDF8"
        strokeWidth="0.4"
      />
    </svg>
  );
};

interface CosmeticProfileBadgeProps {
  profileBadge?: WinterCosmeticCode | string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}

export const CosmeticProfileBadge: React.FC<CosmeticProfileBadgeProps> = ({
  profileBadge,
  size = 'sm',
}) => {
  if (profileBadge !== 'snowman_badge') return null;

  const entry = WINTER_COSMETICS_CATALOG.snowman_badge;
  const dims =
    size === 'xs'
      ? 'w-5 h-5'
      : size === 'sm'
        ? 'w-6 h-6'
        : size === 'md'
          ? 'w-7 h-7'
          : 'w-9 h-9 sm:w-10 sm:h-10';

  return (
    <span
      title={entry.name}
      aria-label={entry.name}
      className={`inline-flex items-center justify-center shrink-0 select-none drop-shadow-[0_2px_6px_rgba(14,165,233,0.42)] ${dims}`}
    >
      <SnowmanShieldBadgeSvg />
    </span>
  );
};

const COVER_SNOWFLAKES = [
  { left: '8%', size: 3, delay: '0s', duration: '6.8s' },
  { left: '22%', size: 2.5, delay: '1.9s', duration: '7.6s' },
  { left: '37%', size: 3.5, delay: '0.8s', duration: '6.2s' },
  { left: '54%', size: 2.5, delay: '2.7s', duration: '8.1s' },
  { left: '68%', size: 3, delay: '1.1s', duration: '6.9s' },
  { left: '82%', size: 3.5, delay: '3.2s', duration: '7.2s' },
  { left: '93%', size: 2.5, delay: '0.4s', duration: '6.5s' },
];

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
      <div
        className={`relative z-0 ${heightClass} bg-[#0066FF] dark:bg-blue-700`}
      />
    );
  }

  return (
    <div
      className={`relative z-0 h-28 sm:h-[124px] overflow-hidden border-b border-sky-200/35 dark:border-sky-300/25 bg-gradient-to-br from-[#071832] via-[#0F2F5E] to-[#1D2B64]`}
    >
      {!imgError && (
        <img
          src={LEGENDARY_WINTER_BANNER_IMAGE_URL}
          alt="Efsanevi Kış Profili — karlı festival kasabası ve buz mimarisi"
          referrerPolicy="no-referrer"
          draggable={false}
          onError={() => setImgError(true)}
          className="absolute inset-0 w-full h-full object-cover object-[50%_58%]"
        />
      )}

      {/* Subtle animated atmospheric light veil */}
      <div
        aria-hidden="true"
        className="talko-cosmetic-legendary-aurora pointer-events-none absolute inset-0 bg-gradient-to-r from-sky-300/18 via-amber-200/14 to-indigo-300/20 mix-blend-screen"
      />

      {/* Measured contrast scrim for crisp avatar overlap and label legibility */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#061326]/78 via-[#061326]/16 to-[#061326]/32"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-[#061326]/35 to-transparent"
      />

      {/* Gentle falling snowflakes */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        {COVER_SNOWFLAKES.map((flake, idx) => (
          <span
            key={idx}
            className="talko-cover-snowflake absolute -top-2 rounded-full bg-white/90 shadow-[0_0_4px_rgba(255,255,255,0.8)]"
            style={{
              left: flake.left,
              width: `${flake.size}px`,
              height: `${flake.size}px`,
              animationDelay: flake.delay,
              animationDuration: flake.duration,
            }}
          />
        ))}
      </div>

      {/* Understated theme label positioned cleanly over calm twilight sky */}
      <div className="relative z-10 h-full px-4 py-2.5 flex items-start justify-end">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#061326]/65 backdrop-blur-xs border border-sky-200/35 text-[10.5px] font-semibold text-sky-50 tracking-wide shadow-sm">
          <Snowflake className="w-3 h-3 text-sky-200" />
          Efsanevi Kış
        </span>
      </div>
    </div>
  );
};
