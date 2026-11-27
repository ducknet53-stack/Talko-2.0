import React, { useEffect, useState } from 'react';
import { User, Users } from 'lucide-react';

interface UserAvatarProps {
  src?: string | null;
  alt: string;
  isGroup?: boolean;
  iconClassName?: string;
  iconStrokeWidth?: number;
}

export const UserAvatar: React.FC<UserAvatarProps> = ({
  src,
  alt,
  isGroup = false,
  iconClassName = 'w-5 h-5',
  iconStrokeWidth = 2,
}) => {
  const cleanSrc = src?.trim() || null;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [cleanSrc]);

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
