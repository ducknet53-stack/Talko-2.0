import React from 'react';

interface TalkoLogoProps {
  size?: number;
  showWordmark?: boolean;
  className?: string;
}

export const TalkoLogo: React.FC<TalkoLogoProps> = React.memo(
  ({ size = 32, showWordmark = true, className = '' }) => {
    return (
      <div className={`inline-flex items-center gap-2.5 shrink-0 ${className}`}>
        <svg
          width={size}
          height={size}
          viewBox="0 0 1000 1000"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
          className="shrink-0"
        >
          <rect width="1000" height="1000" rx="220" fill="#0066FF" />
          <path
            d="M 370 260 H 630 A 140 140 0 0 1 770 400 V 510 A 140 140 0 0 1 630 650 H 470 L 350 730 V 650 A 120 120 0 0 1 230 530 V 400 A 140 140 0 0 1 370 260 Z"
            fill="#FFFFFF"
          />
          <rect x="320" y="345" width="360" height="80" rx="20" fill="#0066FF" />
          <path
            d="M 425 425 L 390 585 L 490 535 L 540 425 Z"
            fill="#0066FF"
          />
          <rect x="545" y="432" width="100" height="46" rx="14" fill="#0066FF" />
        </svg>
        {showWordmark && (
          <span className="font-display text-lg font-bold tracking-tight text-gray-900 dark:text-white whitespace-nowrap">
            Talko
          </span>
        )}
      </div>
    );
  }
);

TalkoLogo.displayName = 'TalkoLogo';
