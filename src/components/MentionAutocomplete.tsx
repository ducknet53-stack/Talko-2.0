import React, { useEffect, useRef } from 'react';
import type { MentionCandidate } from '../lib/mentions';
import { OfficialBadge } from './OfficialBadge';
import { TalkoAiAvatar } from './TalkoAiAvatar';
import { UserAvatar } from './UserAvatar';
import { VerifiedBadge } from './VerifiedBadge';

interface MentionAutocompleteProps {
  open: boolean;
  items: MentionCandidate[];
  activeIndex: number;
  verifiedBadgeUrl?: string | null;
  onActiveIndexChange: (index: number) => void;
  onSelect: (item: MentionCandidate) => void;
}

/**
 * Keyboard- and touch-accessible @mention suggestion popover anchored above
 * the group chat composer. Uses onMouseDown preventDefault so selecting on
 * mobile or desktop never blurs the textarea prematurely.
 */
export const MentionAutocomplete: React.FC<MentionAutocompleteProps> = ({
  open,
  items,
  activeIndex,
  verifiedBadgeUrl = null,
  onActiveIndexChange,
  onSelect,
}) => {
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (!open) return;
    const activeEl = itemRefs.current[activeIndex];
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open, items.length]);

  if (!open || items.length === 0) return null;

  return (
    <div
      role="listbox"
      aria-label="Etiket önerileri"
      className="absolute bottom-full left-0 right-0 mb-2 z-30 max-h-56 overflow-y-auto talko-scroll rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-xl shadow-black/15 dark:shadow-black/50 p-1.5"
    >
      {items.map((item, index) => {
        const isActive = index === activeIndex;
        return (
          <button
            key={item.id}
            ref={(el) => {
              itemRefs.current[index] = el;
            }}
            type="button"
            role="option"
            aria-selected={isActive}
            onMouseDown={(e) => {
              e.preventDefault();
              onSelect(item);
            }}
            onMouseEnter={() => onActiveIndexChange(index)}
            className={`w-full min-h-[48px] flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
              isActive
                ? 'bg-blue-50 dark:bg-blue-950/60'
                : 'hover:bg-gray-50 dark:hover:bg-gray-800/70'
            }`}
          >
            {item.kind === 'ai' ? (
              <TalkoAiAvatar size="sm" priority />
            ) : (
              <div className="w-9 h-9 rounded-full overflow-hidden shrink-0 bg-blue-100 dark:bg-blue-900/40 text-[#0066FF] dark:text-blue-400 flex items-center justify-center">
                <UserAvatar
                  src={item.avatarUrl}
                  alt={item.displayName}
                  userId={item.id}
                  iconClassName="w-4 h-4"
                />
              </div>
            )}

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className={`text-sm font-semibold truncate ${
                    item.kind === 'ai'
                      ? 'text-[#0066FF] dark:text-sky-300'
                      : isActive
                        ? 'text-[#0066FF] dark:text-blue-300'
                        : 'text-gray-900 dark:text-white'
                  }`}
                >
                  {item.displayName}
                </span>
                {item.kind === 'ai' || item.isOfficial ? (
                  <OfficialBadge isOfficial size="xs" />
                ) : item.isVerified ? (
                  <VerifiedBadge
                    isVerified
                    badgeUrl={verifiedBadgeUrl}
                    size="xs"
                  />
                ) : null}
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                {item.kind === 'ai' ? item.subtitle : `@${item.username}`}
              </p>
            </div>
          </button>
        );
      })}
    </div>
  );
};
