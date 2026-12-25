import React, { useMemo } from 'react';
import { splitTextWithMentions } from '../lib/mentions';

interface MentionTextProps {
  text: string;
  isOutgoing: boolean;
  className?: string;
}

/**
 * Safely renders chat message text with highlighted @TalkoSpark, @TalkoAI,
 * and @user mentions. Maintains clear contrast on both incoming light/dark
 * bubbles and outgoing solid Talko Blue bubbles.
 */
export const MentionText: React.FC<MentionTextProps> = React.memo(
  ({ text, isOutgoing, className = '' }) => {
    const parts = useMemo(() => splitTextWithMentions(text), [text]);

    return (
      <p
        dir="auto"
        className={`text-[15px] leading-[1.48] whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${className}`}
      >
        {parts.map((part, idx) => {
          if (part.type === 'ai-mention') {
            return (
              <span
                key={idx}
                className={
                  isOutgoing
                    ? 'font-semibold text-white bg-white/25 px-1 py-px rounded-md'
                    : 'font-semibold text-[#0066FF] dark:text-sky-400 bg-blue-500/12 dark:bg-sky-400/15 px-1 py-px rounded-md'
                }
              >
                {part.value}
              </span>
            );
          }

          if (part.type === 'user-mention') {
            return (
              <span
                key={idx}
                className={
                  isOutgoing
                    ? 'font-semibold text-blue-50 bg-white/15 px-0.5 rounded'
                    : 'font-semibold text-[#0066FF] dark:text-sky-300 bg-blue-500/8 dark:bg-sky-400/12 px-0.5 rounded'
                }
              >
                {part.value}
              </span>
            );
          }

          return <React.Fragment key={idx}>{part.value}</React.Fragment>;
        })}
      </p>
    );
  }
);

MentionText.displayName = 'MentionText';
