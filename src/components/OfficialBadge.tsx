import React from 'react';

interface OfficialBadgeProps {
  isOfficial?: boolean | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<OfficialBadgeProps['size']>, string> = {
  xs: 'w-3.5 h-3.5',
  sm: 'w-4 h-4',
  md: 'w-[18px] h-[18px]',
  lg: 'w-5 h-5',
};

export const OfficialBadge: React.FC<OfficialBadgeProps> = ({
  isOfficial = false,
  size = 'sm',
  className = '',
}) => {
  if (!isOfficial) return null;

  const sizeClass = SIZE_CLASSES[size];

  return (
    <span
      role="img"
      aria-label="Resmî Hesap"
      title="Resmî Hesap"
      className={`inline-flex items-center justify-center shrink-0 text-[#0066FF] dark:text-blue-400 select-none ${className}`}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={sizeClass}
        aria-hidden="true"
      >
        <path
          d="M12 2L14.62 3.74L17.73 3.46L18.92 6.35L21.54 8.08L20.9 11.14L22.25 14L20.1 16.32L19.72 19.42L16.69 20.19L14.54 22.49L12 20.9L9.46 22.49L7.31 20.19L4.28 19.42L3.9 16.32L1.75 14L3.1 11.14L2.46 8.08L5.08 6.35L6.27 3.46L9.38 3.74L12 2Z"
          fill="currentColor"
        />
        <path
          d="M8.75 12.25L10.9 14.4L15.4 9.9"
          stroke="white"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
};
