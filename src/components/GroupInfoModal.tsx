import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  CheckCircle2,
  ChevronRight,
  Loader2,
  LogOut,
  Pencil,
  Search,
  Shield,
  ShieldCheck,
  ShieldOff,
  Trash2,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { ALLOWED_IMAGE_ACCEPT, MAX_IMAGE_SIZE_LABEL } from '../lib/media';
import {
  addGroupMembers,
  leaveGroupConversation,
  removeGroupAvatar,
  removeGroupMember,
  setGroupCoAdmin,
  updateGroupTitle,
  uploadGroupAvatar,
  type GroupDetails,
} from '../lib/messages';
import type {
  ConversationParticipantReceipt,
  UserDirectoryItem,
} from '../types/talko';
import { OfficialBadge } from './OfficialBadge';
import { PresenceDot } from './PresenceDot';
import { UserAvatar } from './UserAvatar';
import { VerifiedBadge } from './VerifiedBadge';

interface GroupInfoModalProps {
  open: boolean;
  conversationId: string | null;
  groupTitle: string;
  groupAvatarUrl: string | null;
  createdBy: string | null;
  members: UserDirectoryItem[];
  participantReceipts?: ConversationParticipantReceipt[];
  directoryUsers: UserDirectoryItem[];
  onlineUserIds?: Set<string>;
  viewerIsOfficial?: boolean;
  verifiedBadgeUrl?: string | null;
  currentUserId: string;
  onClose: () => void;
  onSelectMember: (member: UserDirectoryItem) => void;
  onGroupUpdated: (updated: GroupDetails) => Promise<void> | void;
  onMembersChanged: () => Promise<void> | void;
  onLeftGroup: (conversationId: string) => void;
}

export const GroupInfoModal: React.FC<GroupInfoModalProps> = ({
  open,
  conversationId,
  groupTitle,
  groupAvatarUrl,
  createdBy,
  members,
  participantReceipts = [],
  directoryUsers,
  onlineUserIds,
  viewerIsOfficial = false,
  verifiedBadgeUrl = null,
  currentUserId,
  onClose,
  onSelectMember,
  onGroupUpdated,
  onMembersChanged,
  onLeftGroup,
}) => {
  const roleByUserId = useMemo(() => {
    const map = new Map<string, 'member' | 'co_admin'>();
    for (const receipt of participantReceipts) {
      map.set(
        receipt.userId,
        receipt.groupRole === 'co_admin' ? 'co_admin' : 'member'
      );
    }
    return map;
  }, [participantReceipts]);

  const isAdmin = Boolean(createdBy && createdBy === currentUserId);
  const isCoAdmin =
    !isAdmin && roleByUserId.get(currentUserId) === 'co_admin';

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleInput, setTitleInput] = useState(groupTitle);
  const [savingTitle, setSavingTitle] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const [addingMembersOpen, setAddingMembersOpen] = useState(false);
  const [addMemberSearch, setAddMemberSearch] = useState('');
  const [selectedNewMemberIds, setSelectedNewMemberIds] = useState<string[]>(
    []
  );
  const [savingMembers, setSavingMembers] = useState(false);
  const [removingMemberId, setRemovingMemberId] = useState<string | null>(null);
  const [updatingRoleMemberId, setUpdatingRoleMemberId] = useState<
    string | null
  >(null);

  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);
  const [leavingGroup, setLeavingGroup] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setEditingTitle(false);
    setTitleInput(groupTitle);
    setAddingMembersOpen(false);
    setAddMemberSearch('');
    setSelectedNewMemberIds([]);
    setConfirmLeaveOpen(false);
    setError(null);
    setSuccess(null);
  }, [open, conversationId]);

  useEffect(() => {
    if (!editingTitle) {
      setTitleInput(groupTitle);
    }
  }, [groupTitle, editingTitle]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !uploadingPhoto && !leavingGroup) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose, uploadingPhoto, leavingGroup]);

  const memberIdsSet = useMemo(
    () => new Set(members.map((m) => m.id)),
    [members]
  );

  const availableUsersToAdd = useMemo(() => {
    const query = addMemberSearch.trim().toLocaleLowerCase('tr-TR');
    return directoryUsers.filter((u) => {
      if (memberIdsSet.has(u.id)) return false;
      if (!viewerIsOfficial && u.isOfficial) return false;
      if (!query) return true;
      return (
        u.displayName.toLocaleLowerCase('tr-TR').includes(query) ||
        u.username.toLocaleLowerCase('tr-TR').includes(query)
      );
    });
  }, [directoryUsers, memberIdsSet, addMemberSearch, viewerIsOfficial]);

  if (!open || !conversationId) return null;

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !isAdmin || uploadingPhoto) return;

    setError(null);
    setSuccess(null);
    setUploadingPhoto(true);

    const res = await uploadGroupAvatar({
      userId: currentUserId,
      conversationId,
      file,
      previousAvatarUrl: groupAvatarUrl,
    });

    setUploadingPhoto(false);

    if (res.error || !res.group) {
      setError(res.error || 'Grup fotoğrafı yüklenemedi.');
      return;
    }

    await onGroupUpdated(res.group);
    setSuccess('Grup fotoğrafı güncellendi.');
  };

  const handleRemovePhoto = async () => {
    if (!isAdmin || !groupAvatarUrl || uploadingPhoto) return;

    setError(null);
    setSuccess(null);
    setUploadingPhoto(true);

    const res = await removeGroupAvatar({
      userId: currentUserId,
      conversationId,
      previousAvatarUrl: groupAvatarUrl,
    });

    setUploadingPhoto(false);

    if (res.error || !res.group) {
      setError(res.error || 'Grup fotoğrafı kaldırılamadı.');
      return;
    }

    await onGroupUpdated(res.group);
    setSuccess('Grup fotoğrafı kaldırıldı.');
  };

  const handleSaveTitle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || savingTitle) return;

    setError(null);
    setSuccess(null);
    setSavingTitle(true);

    const res = await updateGroupTitle({
      conversationId,
      title: titleInput,
    });

    setSavingTitle(false);

    if (res.error || !res.group) {
      setError(res.error || 'Grup adı güncellenemedi.');
      return;
    }

    await onGroupUpdated(res.group);
    setEditingTitle(false);
    setSuccess('Grup adı güncellendi.');
  };

  const toggleNewMember = (userId: string) => {
    setSelectedNewMemberIds((prev) =>
      prev.includes(userId)
        ? prev.filter((id) => id !== userId)
        : [...prev, userId]
    );
  };

  const handleAddSelectedMembers = async () => {
    if (!isAdmin || selectedNewMemberIds.length === 0 || savingMembers) return;

    setError(null);
    setSuccess(null);
    setSavingMembers(true);

    const res = await addGroupMembers({
      conversationId,
      memberIds: selectedNewMemberIds,
    });

    setSavingMembers(false);

    if (!res.ok) {
      setError(res.error || 'Üyeler eklenemedi.');
      return;
    }

    setSelectedNewMemberIds([]);
    setAddMemberSearch('');
    setAddingMembersOpen(false);
    await onMembersChanged();
    setSuccess('Seçilen üyeler gruba eklendi.');
  };

  const handleRemoveMember = async (
    member: UserDirectoryItem,
    isMemberAdmin: boolean,
    isMemberCoAdmin: boolean
  ) => {
    const canKick =
      isAdmin || (isCoAdmin && !isMemberAdmin && !isMemberCoAdmin);
    if (!canKick || removingMemberId || updatingRoleMemberId) return;

    setError(null);
    setSuccess(null);
    setRemovingMemberId(member.id);

    const res = await removeGroupMember({
      conversationId,
      memberId: member.id,
    });

    setRemovingMemberId(null);

    if (!res.ok) {
      setError(res.error || 'Üye gruptan çıkarılamadı.');
      return;
    }

    await onMembersChanged();
    setSuccess('Üye gruptan çıkarıldı.');
  };

  const handleToggleCoAdmin = async (
    member: UserDirectoryItem,
    makeCoAdmin: boolean
  ) => {
    if (!isAdmin || updatingRoleMemberId || removingMemberId) return;

    setError(null);
    setSuccess(null);
    setUpdatingRoleMemberId(member.id);

    const res = await setGroupCoAdmin({
      conversationId,
      memberId: member.id,
      makeCoAdmin,
    });

    setUpdatingRoleMemberId(null);

    if (!res.ok) {
      setError(res.error || 'Üye rolü güncellenemedi.');
      return;
    }

    await onMembersChanged();
    setSuccess(
      makeCoAdmin
        ? `${member.displayName} yardımcı yönetici yapıldı.`
        : `${member.displayName} yardımcı yöneticilikten alındı.`
    );
  };

  const handleLeaveGroup = async () => {
    if (leavingGroup) return;

    setError(null);
    setSuccess(null);
    setLeavingGroup(true);

    const res = await leaveGroupConversation(conversationId);

    setLeavingGroup(false);

    if (!res.ok) {
      setError(res.error || 'Gruptan ayrılma işlemi başarısız oldu.');
      return;
    }

    onLeftGroup(conversationId);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="group-info-modal-title"
    >
      <div
        className="w-full sm:max-w-md max-h-[90dvh] flex flex-col bg-white dark:bg-gray-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-gray-100 dark:border-gray-800 overflow-hidden transition-colors"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-100 dark:border-gray-800 shrink-0">
          <h2
            id="group-info-modal-title"
            className="font-display text-base font-semibold text-gray-900 dark:text-white"
          >
            Grup Bilgileri
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-full text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto talko-scroll">
          <div className="h-20 bg-[#0066FF] dark:bg-blue-700" />

          <div className="px-5 pb-5">
            {/* Group Avatar + Edit Title Trigger */}
            <div className="flex items-end justify-between gap-3 -mt-10 mb-3">
              <div className="relative w-20 h-20 rounded-2xl bg-blue-100 dark:bg-gray-800 border-4 border-white dark:border-gray-900 flex items-center justify-center text-[#0066FF] dark:text-blue-400 shadow-sm overflow-hidden shrink-0">
                <UserAvatar
                  src={groupAvatarUrl}
                  alt={groupTitle}
                  isGroup
                  iconClassName="w-9 h-9"
                  iconStrokeWidth={1.75}
                />
                {uploadingPhoto && (
                  <div
                    aria-label="Grup fotoğrafı yükleniyor"
                    className="absolute inset-0 bg-black/50 flex items-center justify-center text-white"
                  >
                    <Loader2 className="w-5 h-5 animate-spin" />
                  </div>
                )}
              </div>

              {isAdmin && !editingTitle && (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setSuccess(null);
                    setTitleInput(groupTitle);
                    setEditingTitle(true);
                  }}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 text-xs font-semibold text-gray-800 dark:text-gray-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5 text-[#0066FF] dark:text-blue-400" />
                  <span>Grup Adını Düzenle</span>
                </button>
              )}
            </div>

            {/* Admin-only Group Photo Controls */}
            {isAdmin && (
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ALLOWED_IMAGE_ACCEPT}
                  onChange={(e) => void handlePhotoChange(e)}
                  className="hidden"
                  aria-label="Grup fotoğrafı seç"
                />
                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/50 dark:hover:bg-blue-900/50 text-[#0066FF] dark:text-blue-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {uploadingPhoto ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Camera className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {groupAvatarUrl ? 'Fotoğrafı Değiştir' : 'Fotoğraf Ekle'}
                  </span>
                </button>

                {groupAvatarUrl && (
                  <button
                    type="button"
                    disabled={uploadingPhoto}
                    onClick={() => void handleRemovePhoto()}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-red-200 dark:border-red-900/40 bg-red-50/70 hover:bg-red-100 dark:bg-red-950/20 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Kaldır</span>
                  </button>
                )}

                <span className="text-[11px] text-gray-400 dark:text-gray-500">
                  JPG, PNG, WEBP • En fazla {MAX_IMAGE_SIZE_LABEL}
                </span>
              </div>
            )}

            {/* Alerts */}
            {error && (
              <div
                role="alert"
                className="mb-3.5 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-3 flex items-start gap-2 text-xs text-red-700 dark:text-red-300"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {success && (
              <div
                role="status"
                className="mb-3.5 rounded-xl border border-blue-200 dark:border-blue-900/50 bg-blue-50 dark:bg-blue-950/30 p-3 flex items-start gap-2 text-xs text-[#0066FF] dark:text-blue-300"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{success}</span>
              </div>
            )}

            {/* Group Title Display or Edit Form */}
            {editingTitle && isAdmin ? (
              <form
                onSubmit={(e) => void handleSaveTitle(e)}
                className="mb-5 space-y-2.5"
              >
                <label
                  htmlFor="edit-group-title"
                  className="block text-xs font-semibold text-gray-700 dark:text-gray-300"
                >
                  Grup Adı
                </label>
                <input
                  id="edit-group-title"
                  type="text"
                  required
                  maxLength={60}
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  disabled={savingTitle}
                  className="w-full h-11 px-3.5 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm text-gray-900 dark:text-white focus:bg-white dark:focus:bg-gray-900 focus:ring-2 focus:ring-[#0066FF] focus:border-transparent outline-none transition-all"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={savingTitle}
                    onClick={() => {
                      setEditingTitle(false);
                      setTitleInput(groupTitle);
                      setError(null);
                    }}
                    className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-semibold text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer"
                  >
                    İptal
                  </button>
                  <button
                    type="submit"
                    disabled={savingTitle || !titleInput.trim()}
                    className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {savingTitle && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    )}
                    <span>Kaydet</span>
                  </button>
                </div>
              </form>
            ) : (
              <div className="mb-5 min-w-0">
                <h3 className="font-display text-lg font-bold text-gray-900 dark:text-white break-words [overflow-wrap:anywhere]">
                  {groupTitle}
                </h3>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  {members.length} üye
                </p>
              </div>
            )}

            {/* Members Section */}
            <div className="pt-4 border-t border-gray-100 dark:border-gray-800 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  Üyeler ({members.length})
                </p>

                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setSuccess(null);
                      setAddingMembersOpen((prev) => !prev);
                      setSelectedNewMemberIds([]);
                      setAddMemberSearch('');
                    }}
                    className="min-h-[34px] px-2.5 py-1 rounded-xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/50 dark:hover:bg-blue-900/50 text-[#0066FF] dark:text-blue-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>{addingMembersOpen ? 'Kapat' : 'Üye Ekle'}</span>
                  </button>
                )}
              </div>

              {/* Admin-only Add Members Panel */}
              {isAdmin && addingMembersOpen && (
                <div className="rounded-2xl border border-blue-200 dark:border-blue-900/50 bg-blue-50/50 dark:bg-blue-950/20 p-3 space-y-2.5">
                  <div className="relative flex items-center">
                    <Search
                      className="w-4 h-4 text-gray-400 dark:text-gray-500 absolute left-3 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={addMemberSearch}
                      onChange={(e) => setAddMemberSearch(e.target.value)}
                      placeholder="Eklenecek kullanıcı ara..."
                      className="w-full h-9 pl-9 pr-3 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs text-gray-900 dark:text-white placeholder:text-gray-400 focus:ring-2 focus:ring-[#0066FF] focus:border-transparent outline-none"
                    />
                  </div>

                  <div className="max-h-44 overflow-y-auto talko-scroll space-y-1">
                    {availableUsersToAdd.length === 0 ? (
                      <p className="text-xs text-gray-500 dark:text-gray-400 text-center py-3">
                        Eklenebilecek uygun kullanıcı bulunamadı.
                      </p>
                    ) : (
                      availableUsersToAdd.map((user) => {
                        const selected = selectedNewMemberIds.includes(user.id);
                        return (
                          <button
                            key={user.id}
                            type="button"
                            onClick={() => toggleNewMember(user.id)}
                            className={`w-full flex items-center gap-2.5 p-2 rounded-xl border text-left transition-colors min-w-0 cursor-pointer ${
                              selected
                                ? 'bg-white dark:bg-gray-900 border-[#0066FF] dark:border-blue-500'
                                : 'bg-white/70 dark:bg-gray-900/60 border-gray-100 dark:border-gray-800 hover:bg-white dark:hover:bg-gray-900'
                            }`}
                          >
                            <div className="w-8 h-8 rounded-full bg-blue-100 dark:bg-blue-900/30 text-[#0066FF] dark:text-blue-400 flex items-center justify-center shrink-0 overflow-hidden">
                              <UserAvatar
                                src={user.avatarUrl}
                                alt={user.displayName}
                                userId={user.id}
                                iconClassName="w-4 h-4"
                              />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1 min-w-0">
                                <p className="font-semibold text-xs text-gray-900 dark:text-gray-100 truncate">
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
                                <p className="text-[11px] text-[#0066FF] dark:text-blue-400 truncate">
                                  @{user.username}
                                </p>
                              )}
                            </div>
                            <span
                              className={`w-4.5 h-4.5 rounded border flex items-center justify-center shrink-0 ${
                                selected
                                  ? 'bg-[#0066FF] border-[#0066FF] text-white'
                                  : 'border-gray-300 dark:border-gray-600'
                              }`}
                            >
                              {selected && <Check className="w-3 h-3" />}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      disabled={
                        savingMembers || selectedNewMemberIds.length === 0
                      }
                      onClick={() => void handleAddSelectedMembers()}
                      className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {savingMembers && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      )}
                      <span>
                        Seçilenleri Ekle ({selectedNewMemberIds.length})
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {/* Current Member List */}
              <div className="space-y-1.5">
                {members.map((member) => {
                  const isSelf = member.id === currentUserId;
                  const isMemberAdmin = Boolean(
                    createdBy && member.id === createdBy
                  );
                  const isMemberCoAdmin =
                    !isMemberAdmin &&
                    roleByUserId.get(member.id) === 'co_admin';
                  const isRemoving = removingMemberId === member.id;
                  const isUpdatingRole = updatingRoleMemberId === member.id;
                  const canManageRole = isAdmin && !isSelf && !isMemberAdmin;
                  const canKickMember =
                    !isSelf &&
                    (isAdmin ||
                      (isCoAdmin && !isMemberAdmin && !isMemberCoAdmin));

                  return (
                    <div
                      key={member.id}
                      className={`flex flex-col gap-2 p-2.5 rounded-xl border min-w-0 ${
                        isSelf
                          ? 'bg-blue-50/50 dark:bg-blue-950/20 border-blue-100 dark:border-blue-900/40'
                          : 'border-gray-100 dark:border-gray-800 hover:bg-gray-50/70 dark:hover:bg-gray-800/40'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {isSelf ? (
                          <div className="flex items-center gap-3 flex-1 min-w-0">
                            <div className="relative shrink-0">
                              <div className="w-10 h-10 rounded-full bg-blue-100 dark:bg-blue-900/30 text-[#0066FF] dark:text-blue-400 flex items-center justify-center overflow-hidden">
                                <UserAvatar
                                  src={member.avatarUrl}
                                  alt={member.displayName}
                                  userId={member.id}
                                  iconClassName="w-5 h-5"
                                />
                              </div>
                              {!member.isOfficial && (
                                <PresenceDot
                                  isOnline={Boolean(onlineUserIds?.has(member.id))}
                                  size="xs"
                                  className="absolute -bottom-0.5 -right-0.5"
                                />
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                <p className="font-semibold text-sm text-gray-900 dark:text-gray-100 truncate max-w-full">
                                  {member.displayName} (Sen)
                                </p>
                                {member.isOfficial ? (
                                  <OfficialBadge isOfficial size="xs" />
                                ) : (
                                  <VerifiedBadge
                                    isVerified={member.isVerified}
                                    badgeUrl={verifiedBadgeUrl}
                                    size="xs"
                                  />
                                )}
                                {isMemberAdmin && (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#0066FF] dark:text-blue-300 bg-blue-100/80 dark:bg-blue-900/50 px-1.5 py-0.5 rounded-md shrink-0 whitespace-nowrap">
                                    <Shield className="w-2.5 h-2.5" />
                                    Yönetici
                                  </span>
                                )}
                                {isMemberCoAdmin && (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-100/85 dark:bg-emerald-900/45 px-1.5 py-0.5 rounded-md shrink-0 whitespace-nowrap">
                                    <ShieldCheck className="w-2.5 h-2.5" />
                                    Yardımcı Yönetici
                                  </span>
                                )}
                              </div>
                              {member.username && (
                                <p className="text-xs text-[#0066FF] dark:text-blue-400 truncate">
                                  @{member.username}
                                </p>
                              )}
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onSelectMember(member)}
                            className="flex items-center gap-3 flex-1 min-w-0 text-left cursor-pointer"
                          >
                            <div className="relative shrink-0">
                              <div className="w-10 h-10 rounded-full bg-blue-100 dark:bg-blue-900/30 text-[#0066FF] dark:text-blue-400 flex items-center justify-center overflow-hidden">
                                <UserAvatar
                                  src={member.avatarUrl}
                                  alt={member.displayName}
                                  userId={member.id}
                                  iconClassName="w-5 h-5"
                                />
                              </div>
                              {!member.isOfficial && !member.isBanned && (
                                <PresenceDot
                                  isOnline={Boolean(onlineUserIds?.has(member.id))}
                                  size="xs"
                                  className="absolute -bottom-0.5 -right-0.5"
                                />
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                <p className="font-semibold text-sm text-gray-900 dark:text-gray-100 truncate max-w-full">
                                  {member.displayName}
                                </p>
                                {member.isOfficial ? (
                                  <OfficialBadge isOfficial size="xs" />
                                ) : (
                                  <VerifiedBadge
                                    isVerified={member.isVerified}
                                    badgeUrl={verifiedBadgeUrl}
                                    size="xs"
                                  />
                                )}
                                {member.isBanned && (
                                  <span className="inline-flex items-center text-[10px] font-semibold text-red-700 dark:text-red-300 bg-red-100/90 dark:bg-red-900/45 px-1.5 py-0.5 rounded-md shrink-0 whitespace-nowrap">
                                    Banlı
                                  </span>
                                )}
                                {isMemberAdmin && (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#0066FF] dark:text-blue-300 bg-blue-100/80 dark:bg-blue-900/50 px-1.5 py-0.5 rounded-md shrink-0 whitespace-nowrap">
                                    <Shield className="w-2.5 h-2.5" />
                                    Yönetici
                                  </span>
                                )}
                                {isMemberCoAdmin && (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-100/85 dark:bg-emerald-900/45 px-1.5 py-0.5 rounded-md shrink-0 whitespace-nowrap">
                                    <ShieldCheck className="w-2.5 h-2.5" />
                                    Yardımcı Yönetici
                                  </span>
                                )}
                              </div>
                              {member.username && (
                                <p className="text-xs text-[#0066FF] dark:text-blue-400 truncate">
                                  @{member.username}
                                </p>
                              )}
                            </div>
                            <ChevronRight className="w-4 h-4 text-gray-400 shrink-0" />
                          </button>
                        )}
                      </div>

                      {(canManageRole || canKickMember) && (
                        <div className="flex flex-wrap items-center justify-end gap-1.5 pl-13">
                          {canManageRole && (
                            <button
                              type="button"
                              disabled={
                                Boolean(removingMemberId) ||
                                Boolean(updatingRoleMemberId)
                              }
                              onClick={() =>
                                void handleToggleCoAdmin(
                                  member,
                                  !isMemberCoAdmin
                                )
                              }
                              aria-label={
                                isMemberCoAdmin
                                  ? `${member.displayName} üyesinin yardımcı yöneticiliğini al`
                                  : `${member.displayName} üyesini yardımcı yönetici yap`
                              }
                              className={`min-h-[32px] px-2.5 py-1 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50 transition-colors ${
                                isMemberCoAdmin
                                  ? 'border-amber-200 dark:border-amber-900/50 bg-amber-50/80 hover:bg-amber-100 dark:bg-amber-950/25 dark:hover:bg-amber-950/45 text-amber-800 dark:text-amber-300'
                                  : 'border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/80 hover:bg-emerald-100 dark:bg-emerald-950/25 dark:hover:bg-emerald-950/45 text-emerald-700 dark:text-emerald-300'
                              }`}
                            >
                              {isUpdatingRole ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : isMemberCoAdmin ? (
                                <ShieldOff className="w-3.5 h-3.5" />
                              ) : (
                                <ShieldCheck className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {isMemberCoAdmin
                                  ? 'Yardımcılığı Al'
                                  : 'Yardımcı Yap'}
                              </span>
                            </button>
                          )}

                          {canKickMember && (
                            <button
                              type="button"
                              disabled={
                                Boolean(removingMemberId) ||
                                Boolean(updatingRoleMemberId)
                              }
                              onClick={() =>
                                void handleRemoveMember(
                                  member,
                                  isMemberAdmin,
                                  isMemberCoAdmin
                                )
                              }
                              aria-label={`${member.displayName} üyesini gruptan çıkar`}
                              title="Gruptan çıkar"
                              className="min-h-[32px] px-2.5 py-1 rounded-lg border border-red-200 dark:border-red-900/40 bg-red-50/70 hover:bg-red-100 dark:bg-red-950/20 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 text-xs font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50 transition-colors"
                            >
                              {isRemoving ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <UserMinus className="w-3.5 h-3.5" />
                              )}
                              <span>Çıkar</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Leave Group Section */}
            <div className="pt-4 mt-5 border-t border-gray-100 dark:border-gray-800">
              {confirmLeaveOpen ? (
                <div className="rounded-xl border border-red-200 dark:border-red-900/40 bg-red-50/60 dark:bg-red-950/25 p-3 space-y-2.5">
                  <p className="text-xs text-red-700 dark:text-red-300 font-medium">
                    {isAdmin && members.length > 1
                      ? 'Gruptan ayrılırsanız yöneticilik varsa yardımcı yöneticiye, yoksa diğer bir üyeye devredilecektir. Ayrılmak istediğinize emin misiniz?'
                      : 'Bu gruptan ayrılmak istediğinize emin misiniz?'}
                  </p>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={leavingGroup}
                      onClick={() => setConfirmLeaveOpen(false)}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs font-semibold text-gray-700 dark:text-gray-200 cursor-pointer"
                    >
                      Vazgeç
                    </button>
                    <button
                      type="button"
                      disabled={leavingGroup}
                      onClick={() => void handleLeaveGroup()}
                      className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {leavingGroup && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      )}
                      <span>Evet, Ayrıl</span>
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmLeaveOpen(true)}
                  className="w-full min-h-[44px] px-4 py-2 rounded-xl border border-red-200 dark:border-red-900/40 bg-red-50/70 dark:bg-red-950/25 hover:bg-red-100 dark:hover:bg-red-950/45 text-red-600 dark:text-red-400 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Gruptan Ayrıl</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
