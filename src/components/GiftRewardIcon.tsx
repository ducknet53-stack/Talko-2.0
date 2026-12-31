import React from 'react';
import { Crown, Gift, Sparkles, Star, TreePine } from 'lucide-react';
import { getRewardCatalogEntry } from '../lib/gifts';
import type { GiftRewardCode } from '../types/talko';

interface GiftRewardIconProps {
  code: GiftRewardCode | string | null | undefined;
  className?: string;
}

export const GiftRewardIcon: React.FC<GiftRewardIconProps> = ({
  code,
  className = 'w-4 h-4 shrink-0',
}) => {
  switch (code) {
    case 'fireworks':
      return <Sparkles aria-hidden="true" className={className} />;
    case 'new_year_tree':
      return <TreePine aria-hidden="true" className={className} />;
    case 'golden_star':
      return <Star aria-hidden="true" className={className} />;
    case 'crown_2027':
      return <Crown aria-hidden="true" className={className} />;
    default: {
      const entry = getRewardCatalogEntry(code);
      if (entry?.emoji) {
        return (
          <span aria-hidden="true" className="leading-none">
            {entry.emoji}
          </span>
        );
      }
      return <Gift aria-hidden="true" className={className} />;
    }
  }
};
