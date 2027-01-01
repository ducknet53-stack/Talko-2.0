import React from 'react';
import { AlertCircle } from 'lucide-react';
import type { GroupAiStreamState } from '../types/talko';
import { TalkoAiAvatar } from './TalkoAiAvatar';
import { TalkoMarkdown } from './TalkoMarkdown';

interface GroupAiTypingBubbleProps {
  stream: GroupAiStreamState;
}

/**
 * Isolated 3-phase Talko AI live streaming bubble for group chats.
 * Kept strictly separate from normal user and Muse typing states.
 */
export const GroupAiTypingBubble: React.FC<GroupAiTypingBubbleProps> = ({
  stream,
}) => {
  return (
    <div className="flex items-end gap-2 mt-3 justify-start min-w-0 max-w-full">
      <TalkoAiAvatar size="xs" className="mb-0.5 shrink-0" />
      <div className="min-w-0 max-w-[85%] sm:max-w-[76%] md:max-w-[68%] overflow-x-hidden [overflow-wrap:anywhere] rounded-[22px] rounded-bl-[6px] px-3.5 py-2.5 bg-white dark:bg-[#132033] border border-blue-200/80 dark:border-blue-900/60 shadow-2xs text-gray-900 dark:text-slate-100">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#0066FF] dark:text-sky-300 mb-1.5">
          <span>Talko Spark</span>
          <span className="text-gray-400 dark:text-slate-500">·</span>
          <span className="font-normal text-gray-500 dark:text-slate-400">
            Resmî Asistan
          </span>
        </div>

        {stream.phase === 'error' ? (
          <div className="flex items-start gap-2 text-xs text-red-600 dark:text-red-400">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{stream.error || 'Yanıt üretilirken bir hata oluştu.'}</span>
          </div>
        ) : stream.phase === 'preparing' && !stream.text ? (
          <div className="flex items-center gap-2 py-1 text-sm text-gray-600 dark:text-slate-300">
            <span>Yanıt hazırlanıyor</span>
            <span className="inline-flex items-center gap-1" aria-hidden="true">
              <span className="w-1.5 h-1.5 rounded-full bg-[#0066FF] dark:bg-sky-400 animate-bounce [animation-delay:-0.2s] motion-reduce:animate-none" />
              <span className="w-1.5 h-1.5 rounded-full bg-[#0066FF] dark:bg-sky-400 animate-bounce [animation-delay:-0.1s] motion-reduce:animate-none" />
              <span className="w-1.5 h-1.5 rounded-full bg-[#0066FF] dark:bg-sky-400 animate-bounce motion-reduce:animate-none" />
            </span>
          </div>
        ) : (
          <div className="space-y-1.5">
            <TalkoMarkdown content={stream.text} isStreaming tone="incoming" />
            <div className="flex items-center gap-1.5 text-[11px] text-[#0066FF] dark:text-sky-300">
              <span>Yazıyor</span>
              <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                <span className="w-1 h-1 rounded-full bg-current animate-bounce [animation-delay:-0.2s] motion-reduce:animate-none" />
                <span className="w-1 h-1 rounded-full bg-current animate-bounce [animation-delay:-0.1s] motion-reduce:animate-none" />
                <span className="w-1 h-1 rounded-full bg-current animate-bounce motion-reduce:animate-none" />
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
