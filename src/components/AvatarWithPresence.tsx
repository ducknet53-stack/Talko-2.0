import React from 'react';
import type { WinterCosmeticCode } from '../types/talko';
import { PresenceDot } from './PresenceDot';
import { UserAvatar } from './UserAvatar';
import { CosmeticAvatarFrame } from './WinterCosmeticDecor';

type AvatarWithPresenceSize = 'sm' | 'md' | 'lg';

interface AvatarWithPresenceProps {
  src?: string | null;
  alt: string;
  size: AvatarWithPresenceSize;
  userId?: string | null;
  isGroup?: boolean;
  isMuseTyping?: boolean;
  avatarFrame?: WinterCosmeticCode | string | null;
  avatarEffect?: WinterCosmeticCode | string | null;
  showPresence?: boolean;
  isOnline?: boolean;
  innerClassName?: string;
  iconClassName?: string;
  iconStrokeWidth?: number;
}

const PRESENCE_CONFIG: Record<
  AvatarWithPresenceSize,
  {
    dotSize: 'xs' | 'sm';
    dotPositionClass: string;
  }
> = {
  sm: {
    dotSize: 'xs',
    dotPositionClass: 'bottom-0 right-0',
  },
  md: {
    dotSize: 'sm',
    dotPositionClass: 'bottom-0 right-0',
  },
  lg: {
    dotSize: 'sm',
    dotPositionClass: 'bottom-px right-px',
  },
};

/**
 * Shared avatar + presence indicator wrapper preventing inline-flex baseline
 * gaps and keeping the online/offline dot anchored on the avatar's bottom-right rim.
 */
export const AvatarWithPresence: React.FC<AvatarWithPresenceProps> = ({
  src,
  alt,
  size,
  userId = null,
  isGroup = false,
  isMuseTyping = false,
  avatarFrame,
  avatarEffect,
  showPresence = false,
  isOnline = false,
  innerClassName = 'bg-blue-100 dark:bg-blue-900/30 text-[#0066FF] dark:text-blue-400',
  iconClassName = 'w-5 h-5',
  iconStrokeWidth = 2,
}) => {
  const cfg = PRESENCE_CONFIG[size];

  return (
    <div className="relative flex items-center justify-center shrink-0 leading-none">
      <CosmeticAvatarFrame
        size={size}
        isGroup={isGroup}
        avatarFrame={avatarFrame}
        avatarEffect={avatarEffect}
        innerClassName={innerClassName}
      >
        <UserAvatar
          src={src}
          alt={alt}
          userId={userId}
          isGroup={isGroup}
          isMuseTyping={isMuseTyping}
          iconClassName={iconClassName}
          iconStrokeWidth={iconStrokeWidth}
        />
      </CosmeticAvatarFrame>
      {showPresence && (
        <PresenceDot
          isOnline={isOnline}
          size={cfg.dotSize}
          className={`absolute z-40 ${cfg.dotPositionClass}`}
        />
      )}
    </div>
  );
};
