import React, { useState } from 'react';
import { Gift } from 'lucide-react';
import { getRewardCatalogEntry, isNewYearRewardCode } from '../lib/gifts';
import type { PublicGiftShowcaseItem } from '../types/talko';
import { GiftRewardIcon } from './GiftRewardIcon';

interface ProfileGiftShowcaseProps {
  items: PublicGiftShowcaseItem[];
  title?: string;
}

export const ProfileGiftShowcase: React.FC<ProfileGiftShowcaseProps> = ({
  items,
  title = 'Hediye Vitrini',
}) => {
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const visibleItems = items.filter(
    (item) => item.quantity > 0 && Boolean(getRewardCatalogEntry(item.rewardCode))
  );

  if (visibleItems.length === 0) return null;

  const totalCount = visibleItems.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <div className="mt-4 pt-4 border-t border-gray-100 dark:border-gray-800 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Gift className="w-3.5 h-3.5 text-[#B8860B] dark:text-[#F5D77F]" />
          <p className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
            {title}
          </p>
        </div>
        <span className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 tabular-nums">
          {totalCount} adet
        </span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {visibleItems.map((item) => {
          const entry = getRewardCatalogEntry(item.rewardCode);
          if (!entry) return null;
          const isNewYear = isNewYearRewardCode(item.rewardCode);
          const imgFailed = Boolean(failedImages[item.rewardCode]);

          return (
            <div
              key={item.rewardCode}
              className={`rounded-xl border p-2 flex items-center gap-2 min-w-0 transition-colors ${
                isNewYear
                  ? 'border-[#D4AF37]/35 bg-[#0B1224]/[0.04] dark:bg-[#0B1224]/70 dark:border-[#D4AF37]/40'
                  : 'border-sky-200/80 dark:border-gray-700/80 bg-sky-50/45 dark:bg-gray-800/50'
              }`}
            >
              <div
                className={`relative w-10 h-10 rounded-lg overflow-hidden shrink-0 ring-1 ${
                  isNewYear
                    ? 'ring-[#D4AF37]/50 bg-[#0B1224]'
                    : 'ring-sky-200 dark:ring-gray-700 bg-slate-900/20'
                }`}
              >
                {!imgFailed ? (
                  <img
                    src={entry.imageUrl}
                    alt={item.rewardName}
                    referrerPolicy="no-referrer"
                    draggable={false}
                    onError={() =>
                      setFailedImages((prev) => ({
                        ...prev,
                        [item.rewardCode]: true,
                      }))
                    }
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-[#F5D77F] bg-gradient-to-br from-[#0B1224] to-[#1D2D50]">
                    <GiftRewardIcon
                      code={item.rewardCode}
                      className="w-5 h-5"
                    />
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <p className="text-[11.5px] font-semibold text-gray-900 dark:text-white leading-tight flex items-center gap-1 min-w-0">
                  {isNewYear && (
                    <GiftRewardIcon
                      code={item.rewardCode}
                      className={`w-3 h-3 shrink-0 ${entry.rarityTextClass}`}
                    />
                  )}
                  <span className="truncate">{item.rewardName}</span>
                </p>
                <p className="text-[10.5px] leading-tight mt-0.5 truncate tabular-nums">
                  <span className={`font-semibold ${entry.rarityTextClass}`}>
                    {item.rewardRarity}
                  </span>
                  <span className="text-gray-400 dark:text-gray-500"> · </span>
                  <span className="font-bold text-gray-700 dark:text-gray-200">
                    ×{item.quantity}
                  </span>
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
