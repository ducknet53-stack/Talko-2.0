import React, { useEffect } from 'react';
import { CheckCheck, X } from 'lucide-react';
import { formatLastSeenStatus } from '../lib/presence';
import type { UserDirectoryItem } from '../types/talko';
import { PresenceDot } from './PresenceDot';
import { UserAvatar } from './UserAvatar';
import { VerifiedBadge } from './VerifiedBadge';

export interface MessageReaderEntry {
  userId: string;
  user?: UserDirectoryItem;
  readAt: string | null;
}

interface MessageReadersModalProps {
  open: boolean;
  readers: MessageReaderEntry[];
  totalOtherMembers: number;
  onlineUserIds?: Set<string>;
  verifiedBadgeUrl?: string | null;
  onClose: () => void;
  onSelectMember?: (member: UserDirectoryItem) => void;
}

export const MessageReadersModal: React.FC<MessageReadersModalProps> = ({
  open,
  readers,
  totalOtherMembers,
  onlineUserIds,
  verifiedBadgeUrl,
  onClose,
  onSelectMember,
}) => {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const remainingCount = Math.max(0, totalOtherMembers - readers.length);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="message-readers-title"
    >
      <div
        className="w-full sm:max-w-md max-h-[82dvh] flex flex-col bg-white dark:bg-gray-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-gray-100 dark:border-gray-800 overflow-hidden transition-colors"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-100 dark:border-gray-800 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCheck className="w-4 h-4 text-[#0066FF] dark:text-blue-400 shrink-0" />
            <div className="min-w-0">
              <h2
                id="message-readers-title"
                className="font-display text-base font-semibold text-gray-900 dark:text-white truncate"
              >
                Okuyan Üyeler
              </h2>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                {totalOtherMembers > 0
                  ? `${readers.length} / ${totalOtherMembers} üye okudu`
                  : `${readers.length} kişi okudu`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto talko-scroll p-3 space-y-1">
          {readers.length === 0 ? (
            <p className="text-xs text-gray-500 dark:text-gray-400 text-center py-6">
              Henüz okuyan üye yok.
            </p>
          ) : (
            readers.map((reader) => {
              const displayName =
                reader.user?.displayName?.trim() || 'Grup Üyesi';
              const username = reader.user?.username?.trim() || '';
              const isOnline = Boolean(
                onlineUserIds && onlineUserIds.has(reader.userId)
              );
              const readLabel = reader.readAt
                ? formatLastSeenStatus({
                    isOnline: false,
                    lastSeenAt: reader.readAt,
                  }).label
                : null;
              const canOpenProfile = Boolean(reader.user && onSelectMember);

              const content = (
                <>
                  <div className="relative shrink-0">
                    <div className="w-10 h-10 rounded-full bg-blue-100 dark:bg-blue-900/30 text-[#0066FF] dark:text-blue-400 flex items-center justify-center overflow-hidden">
                      <UserAvatar
                        src={reader.user?.avatarUrl}
                        alt={displayName}
                        userId={reader.userId}
                        iconClassName="w-5 h-5"
                      />
                    </div>
                    <PresenceDot
                      isOnline={isOnline}
                      size="xs"
                      className="absolute -bottom-0.5 -right-0.5"
                    />
                  </div>

                  <div className="flex-1 min-w-0 text-left">
                    <div className="flex items-center gap-1 min-w-0">
                      <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">
                        {displayName}
                      </p>
                      <VerifiedBadge
                        isVerified={reader.user?.isVerified}
                        badgeUrl={verifiedBadgeUrl}
                        size="xs"
                      />
                    </div>
                    {username && (
                      <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                        @{username}
                      </p>
                    )}
                  </div>

                  {readLabel && (
                    <span className="text-[11px] font-medium text-gray-500 dark:text-gray-400 shrink-0 tabular-nums">
                      {readLabel}
                    </span>
                  )}
                </>
              );

              return canOpenProfile ? (
                <button
                  key={reader.userId}
                  type="button"
                  onClick={() => {
                    if (reader.user && onSelectMember) {
                      onClose();
                      onSelectMember(reader.user);
                    }
                  }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-gray-100/80 dark:hover:bg-gray-800/80 transition-colors cursor-pointer"
                >
                  {content}
                </button>
              ) : (
                <div
                  key={reader.userId}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl"
                >
                  {content}
                </div>
              );
            })
          )}
        </div>

        {remainingCount > 0 && (
          <div className="px-5 py-2.5 border-t border-gray-100 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-900/70 text-[11px] text-gray-500 dark:text-gray-400 text-center shrink-0">
            {remainingCount} üye henüz okumadı
          </div>
        )}
      </div>
    </div>
  );
};
