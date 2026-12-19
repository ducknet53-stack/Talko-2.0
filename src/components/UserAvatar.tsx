import React, { useEffect, useState } from 'react';
import { User, Users } from 'lucide-react';
import { useMuseUserId } from '../contexts/MuseIdentityContext';
import { isMuseReservedAssetUrl } from '../lib/museAvatar';
import { MuseAnimatedAvatar } from './MuseAnimatedAvatar';

interface UserAvatarProps {
  src?: string | null;
  alt: string;
  userId?: string | null;
  isGroup?: boolean;
  isMuseTyping?: boolean;
  iconClassName?: string;
  iconStrokeWidth?: number;
}

export const UserAvatar: React.FC<UserAvatarProps> = ({
  src,
  alt,
  userId = null,
  isGroup = false,
  isMuseTyping = false,
  iconClassName = 'w-5 h-5',
  iconStrokeWidth = 2,
}) => {
  const museUserId = useMuseUserId();
  const isMuseAccount = Boolean(
    !isGroup && museUserId && userId && userId === museUserId
  );
  const rawSrc = src?.trim() || null;
  const cleanSrc =
    rawSrc && !isMuseAccount && isMuseReservedAssetUrl(rawSrc) ? null : rawSrc;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [cleanSrc]);

  if (isMuseAccount) {
    return (
      <MuseAnimatedAvatar
        variant={isMuseTyping ? 'typing' : 'idle'}
        alt={alt}
        frameStyle="circle"
      />
    );
  }

  if (cleanSrc && !failed) {
    return (
      <img
        src={cleanSrc}
        alt={alt}
        onError={() => setFailed(true)}
        className="w-full h-full object-cover"
      />
    );
  }

  const FallbackIcon = isGroup ? Users : User;
  return (
    <FallbackIcon
      className={iconClassName}
      strokeWidth={iconStrokeWidth}
      aria-hidden="true"
    />
  );
};
