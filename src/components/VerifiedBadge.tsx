import React, { useEffect, useState } from 'react';
import { BadgeCheck } from 'lucide-react';

interface VerifiedBadgeProps {
  isVerified?: boolean | null;
  badgeUrl?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<VerifiedBadgeProps['size']>, string> = {
  xs: 'w-3.5 h-3.5',
  sm: 'w-4 h-4',
  md: 'w-[18px] h-[18px]',
  lg: 'w-5 h-5',
};

export const VerifiedBadge: React.FC<VerifiedBadgeProps> = ({
  isVerified = false,
  badgeUrl = null,
  size = 'sm',
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [badgeUrl]);

  if (!isVerified) return null;

  const sizeClass = SIZE_CLASSES[size];
  const cleanUrl = badgeUrl?.trim() || null;

  if (cleanUrl && !imgFailed) {
    return (
      <img
        src={cleanUrl}
        alt="Doğrulanmış hesap"
        title="Doğrulanmış hesap (Mavi Tik)"
        onError={() => setImgFailed(true)}
        draggable={false}
        className={`${sizeClass} inline-block object-contain shrink-0 select-none ${className}`}
      />
    );
  }

  return (
    <span
      role="img"
      aria-label="Doğrulanmış hesap"
      title="Doğrulanmış hesap (Mavi Tik)"
      className={`inline-flex items-center justify-center shrink-0 text-[#0066FF] dark:text-blue-400 ${className}`}
    >
      <BadgeCheck className={`${sizeClass} fill-[#0066FF] text-white dark:fill-blue-500`} />
    </span>
  );
};
