import React, { useState } from 'react';
import {
  MUSE_IDLE_AVATAR_GIF,
  MUSE_TYPING_AVATAR_GIF,
} from '../lib/museAvatar';

interface MuseAnimatedAvatarProps {
  variant: 'idle' | 'typing';
  alt: string;
  frameStyle?: 'circle' | 'card';
  className?: string;
}

/**
 * Renders Muse's exclusive animated GIF with soft obsidian edge blending so
 * the solid black background merges naturally into Talko avatars and bubbles.
 */
export const MuseAnimatedAvatar: React.FC<MuseAnimatedAvatarProps> = ({
  variant,
  alt,
  frameStyle = 'circle',
  className = '',
}) => {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src =
    variant === 'typing' ? MUSE_TYPING_AVATAR_GIF : MUSE_IDLE_AVATAR_GIF;
  const isTyping = variant === 'typing';

  if (failedSrc === src) {
    return (
      <div
        className={`relative w-full h-full bg-[#0A0E16] flex items-center justify-center text-amber-100/80 text-xs font-semibold ${className}`}
        aria-label={alt}
      >
        M
      </div>
    );
  }

  return (
    <div
      className={`relative w-full h-full overflow-hidden rounded-[inherit] bg-black ${className}`}
    >
      <img
        src={src}
        alt={alt}
        loading="eager"
        decoding="async"
        draggable={false}
        onError={() => setFailedSrc(src)}
        className={`block w-full h-full select-none ${
          isTyping
            ? 'object-contain scale-[1.03] bg-black'
            : 'object-cover object-center scale-[1.04]'
        }`}
      />
      <span
        aria-hidden="true"
        className={
          frameStyle === 'card'
            ? 'pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_0_16px_5px_rgba(9,13,20,0.9),inset_0_0_0_1px_rgba(255,244,224,0.22)]'
            : 'pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_0_7px_2px_rgba(9,13,20,0.82),inset_0_0_0_1px_rgba(255,244,224,0.18)]'
        }
      />
    </div>
  );
};
