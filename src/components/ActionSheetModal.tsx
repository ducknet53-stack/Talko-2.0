import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Loader2,
  Search,
  Users,
  X,
} from 'lucide-react';
import type { ModalKind, UserDirectoryItem } from '../types/talko';
import { OfficialBadge } from './OfficialBadge';
import { UserAvatar } from './UserAvatar';
import { VerifiedBadge } from './VerifiedBadge';

interface ActionSheetModalProps {
  modal: ModalKind;
  users: UserDirectoryItem[];
  viewerIsOfficial?: boolean;
  verifiedBadgeUrl?: string | null;
  onClose: () => void;
  onCreateGroup: (params: {
    title: string;
    memberIds: string[];
  }) => Promise<{ ok: boolean; error: string | null }>;
}

export const ActionSheetModal: React.FC<ActionSheetModalProps> = ({
  modal,
  users,
  viewerIsOfficial = false,
  verifiedBadgeUrl = null,
  onClose,
  onCreateGroup,
}) => {
  const [groupName, setGroupName] = useState('');
  const [memberSearch, setMemberSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!modal) return;
    setGroupName('');
    setMemberSearch('');
    setSelectedIds([]);
    setSubmitting(false);
    setError(null);
  }, [modal]);

  useEffect(() => {
    if (!modal) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [modal, onClose, submitting]);

  const selectableUsers = useMemo(
    () => (viewerIsOfficial ? users : users.filter((u) => !u.isOfficial)),
    [users, viewerIsOfficial]
  );

  const normalizedSearch = memberSearch.trim().toLocaleLowerCase('tr-TR');
  const filteredUsers = useMemo(() => {
    if (!normalizedSearch) return selectableUsers;
    return selectableUsers.filter(
      (u) =>
        u.displayName.toLocaleLowerCase('tr-TR').includes(normalizedSearch) ||
        u.username.toLocaleLowerCase('tr-TR').includes(normalizedSearch)
    );
  }, [selectableUsers, normalizedSearch]);

  if (!modal) return null;

  const toggleMember = (userId: string) => {
    setError(null);
    setSelectedIds((prev) =>
      prev.includes(userId)
        ? prev.filter((id) => id !== userId)
        : [...prev, userId]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const trimmedTitle = groupName.trim();
    if (!trimmedTitle) {
      setError('Lütfen bir grup adı girin.');
      return;
    }

    if (selectedIds.length === 0) {
      setError('Lütfen gruba en az 1 kullanıcı ekleyin.');
      return;
    }

    setError(null);
    setSubmitting(true);

    const res = await onCreateGroup({
      title: trimmedTitle,
      memberIds: selectedIds,
    });

    setSubmitting(false);

    if (!res.ok) {
      setError(res.error || 'Grup oluşturulamadı.');
      return;
    }

    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-xs"
      onClick={() => {
        if (!submitting) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="talko-modal-title"
    >
      <div
        className="w-full sm:max-w-md max-h-[90dvh] flex flex-col bg-white dark:bg-gray-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-gray-100 dark:border-gray-800 overflow-hidden transition-colors"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between p-4 border-b border-gray-100 dark:border-gray-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-[#0066FF] dark:text-blue-400 flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </span>
            <h2
              id="talko-modal-title"
              className="font-display text-base font-semibold text-gray-900 dark:text-white truncate"
            >
              Yeni Grup Oluştur
            </h2>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Kapat"
            className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-full text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex-1 min-h-0 flex flex-col overflow-hidden"
        >
          <div className="p-5 space-y-4 overflow-y-auto talko-scroll flex-1 min-h-0">
            {error && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-3 flex items-start gap-2 text-xs text-red-700 dark:text-red-300"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="new-group-name"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300"
              >
                Grup Adı
              </label>
              <input
                id="new-group-name"
                type="text"
                maxLength={60}
                value={groupName}
                onChange={(e) => {
                  setGroupName(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Grup adı yazın..."
                disabled={submitting}
                className="w-full h-11 px-4 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:bg-white dark:focus:bg-gray-900 focus:ring-2 focus:ring-[#0066FF] focus:border-transparent outline-none transition-all disabled:opacity-60"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="group-member-search"
                  className="block text-sm font-medium text-gray-700 dark:text-gray-300"
                >
                  Grup Üyeleri
                </label>
                <span className="text-xs font-medium text-[#0066FF] dark:text-blue-400 tabular-nums">
                  {selectedIds.length} kişi seçildi
                </span>
              </div>

              <div className="relative flex items-center">
                <Search
                  className="w-4 h-4 text-gray-400 dark:text-gray-500 absolute left-3.5 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="group-member-search"
                  type="search"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Kullanıcı ara..."
                  disabled={submitting}
                  className="w-full h-10 pl-10 pr-3 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:bg-white dark:focus:bg-gray-900 focus:ring-2 focus:ring-[#0066FF] focus:border-transparent outline-none transition-all"
                />
              </div>

              <div className="max-h-56 overflow-y-auto talko-scroll space-y-1.5 pr-0.5">
                {selectableUsers.length === 0 ? (
                  <p className="text-xs text-gray-500 dark:text-gray-400 text-center py-6">
                    Gruba eklenebilecek başka kayıtlı kullanıcı bulunmuyor.
                  </p>
                ) : filteredUsers.length === 0 ? (
                  <p className="text-xs text-gray-500 dark:text-gray-400 text-center py-6">
                    Aramayla eşleşen kullanıcı bulunamadı.
                  </p>
                ) : (
                  filteredUsers.map((user) => {
                    const selected = selectedIds.includes(user.id);
                    return (
                      <button
                        key={user.id}
                        type="button"
                        disabled={submitting}
                        onClick={() => toggleMember(user.id)}
                        aria-pressed={selected}
                        className={`w-full flex items-center gap-3 p-2.5 rounded-xl border text-left transition-colors min-w-0 cursor-pointer ${
                          selected
                            ? 'bg-blue-50 dark:bg-blue-950/40 border-[#0066FF] dark:border-blue-500'
                            : 'border-gray-100 dark:border-gray-800 hover:bg-gray-50 dark:hover:bg-gray-800/50'
                        }`}
                      >
                        <div className="w-10 h-10 rounded-full bg-blue-100 dark:bg-blue-900/30 text-[#0066FF] dark:text-blue-400 flex items-center justify-center shrink-0 overflow-hidden">
                          <UserAvatar
                            src={user.avatarUrl}
                            alt={user.displayName}
                            userId={user.id}
                            iconClassName="w-5 h-5"
                          />
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1 min-w-0">
                            <p className="font-semibold text-sm text-gray-900 dark:text-gray-100 truncate">
                              {user.displayName}
                            </p>
                            {user.isOfficial ? (
                              <OfficialBadge isOfficial size="xs" />
                            ) : (
                              <VerifiedBadge
                                isVerified={user.isVerified}
                                badgeUrl={verifiedBadgeUrl}
                                size="xs"
                              />
                            )}
                          </div>
                          {user.username && (
                            <p className="text-xs text-[#0066FF] dark:text-blue-400 truncate">
                              @{user.username}
                            </p>
                          )}
                        </div>

                        <span
                          className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                            selected
                              ? 'bg-[#0066FF] border-[#0066FF] text-white'
                              : 'border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800'
                          }`}
                        >
                          {selected && <Check className="w-3.5 h-3.5" />}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-gray-100 dark:border-gray-800 shrink-0 bg-white dark:bg-gray-900">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-700 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors cursor-pointer disabled:opacity-50"
            >
              Vazgeç
            </button>
            <button
              type="submit"
              disabled={
                submitting || !groupName.trim() || selectedIds.length === 0
              }
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-sm font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Oluştur</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
