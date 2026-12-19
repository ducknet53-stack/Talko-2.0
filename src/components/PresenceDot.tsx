import React from 'react';

interface PresenceDotProps {
  isOnline: boolean;
  size?: 'xs' | 'sm' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<PresenceDotProps['size']>, string> = {
  xs: 'w-2.5 h-2.5 border-2',
  sm: 'w-3 h-3 border-2',
  lg: 'w-4 h-4 border-[3px]',
};

export const PresenceDot: React.FC<PresenceDotProps> = ({
  isOnline,
  size = 'sm',
  className = '',
}) => {
  const label = isOnline ? 'Çevrimiçi' : 'Çevrimdışı';

  return (
    <span
      role="status"
      aria-label={label}
      title={label}
      className={`block rounded-full border-white dark:border-gray-900 pointer-events-none shrink-0 transition-colors ${
        SIZE_CLASSES[size]
      } ${
        isOnline ? 'bg-emerald-500' : 'bg-gray-400 dark:bg-gray-500'
      } ${className}`}
    />
  );
};
