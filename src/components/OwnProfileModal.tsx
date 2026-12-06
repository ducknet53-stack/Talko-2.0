import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Loader2,
  LogOut,
  Megaphone,
  Moon,
  Pencil,
  Shield,
  ShieldCheck,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { ALLOWED_IMAGE_ACCEPT, MAX_IMAGE_SIZE_LABEL } from '../lib/media';
import {
  removeOwnAvatar,
  uploadOwnAvatar,
  upsertOwnProfile,
} from '../lib/profiles';
import type { ProfileRecord, ThemeMode, UserRole } from '../types/talko';
import { OfficialBadge } from './OfficialBadge';
import { UserAvatar } from './UserAvatar';
import { VerifiedBadge } from './VerifiedBadge';

interface OwnProfileModalProps {
  open: boolean;
  onClose: () => void;
  userId: string;
  userEmail: string | null;
  profile: ProfileRecord | null;
  profileError: string | null;
  userRole?: UserRole;
  isVerified?: boolean;
  isOfficial?: boolean;
  canSendAnnouncements?: boolean;
  verifiedBadgeUrl?: string | null;
  onProfileUpdated: (next: ProfileRecord) => void;
  onOpenStaffPanel?: () => void;
  onOpenAnnouncementPanel?: () => void;
  theme: ThemeMode;
  onThemeChange: (theme: ThemeMode) => void;
  onSignOut: () => Promise<void>;
}

export const OwnProfileModal: React.FC<OwnProfileModalProps> = ({
  open,
  onClose,
  userId,
  userEmail,
  profile,
  profileError,
  userRole,
  isVerified,
  isOfficial,
  canSendAnnouncements = false,
  verifiedBadgeUrl,
  onProfileUpdated,
  onOpenStaffPanel,
  onOpenAnnouncementPanel,
  theme,
  onThemeChange,
  onSignOut,
}) => {
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [about, setAbout] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setDisplayName(profile?.display_name ?? '');
    setUsername(profile?.username ?? '');
    setAbout(profile?.about ?? '');
    setEditing(!profile);
    setFormError(null);
    setFormSuccess(null);
  }, [open, profile]);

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

  const effectiveOfficial = Boolean(
    isOfficial ?? (profile?.is_official || profile?.account_type === 'official')
  );
  const shownName = profile?.display_name || 'Profil';
  const shownUsername = profile?.username ? `@${profile.username}` : '';

  const handleAvatarFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || uploadingAvatar) return;

    setFormError(null);
    setFormSuccess(null);
    setUploadingAvatar(true);

    const { profile: updated, error } = await uploadOwnAvatar(
      userId,
      file,
      profile?.avatar_url
    );

    setUploadingAvatar(false);

    if (error || !updated) {
      setFormError(error || 'Profil fotoğrafı yüklenemedi.');
      return;
    }

    onProfileUpdated(updated);
    setFormSuccess('Profil fotoğrafı güncellendi.');
  };

  const handleRemoveAvatar = async () => {
    if (!profile?.avatar_url || uploadingAvatar) return;

    setFormError(null);
    setFormSuccess(null);
    setUploadingAvatar(true);

    const { profile: updated, error } = await removeOwnAvatar(
      userId,
      profile.avatar_url
    );

    setUploadingAvatar(false);

    if (error || !updated) {
      setFormError(error || 'Profil fotoğrafı kaldırılamadı.');
      return;
    }

    onProfileUpdated(updated);
    setFormSuccess('Profil fotoğrafı kaldırıldı.');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);
    setSaving(true);

    const { profile: updated, error } = await upsertOwnProfile({
      id: userId,
      display_name: displayName,
      username,
      about,
    });

    setSaving(false);

    if (error || !updated) {
      setFormError(error || 'Profil kaydedilemedi.');
      return;
    }

    onProfileUpdated(updated);
    setEditing(false);
    setFormSuccess('Profil bilgileri güncellendi.');
  };

  const handleLogoutClick = async () => {
    setSigningOut(true);
    try {
      await onSignOut();
      onClose();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="own-profile-title"
    >
      <div
        className="w-full sm:max-w-md max-h-[90dvh] flex flex-col bg-white dark:bg-gray-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-gray-100 dark:border-gray-800 overflow-hidden transition-colors"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-100 dark:border-gray-800 shrink-0">
          <h2
            id="own-profile-title"
            className="font-display text-base font-semibold text-gray-900 dark:text-white"
          >
            Profilim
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

        <div className="overflow-y-auto talko-scroll">
          <div className="h-20 bg-[#0066FF] dark:bg-blue-700" />
          <div className="px-5 pb-5">
            <div className="flex items-end justify-between gap-3 -mt-10 mb-3">
              <div className="relative w-20 h-20 rounded-full bg-blue-100 dark:bg-gray-800 border-4 border-white dark:border-gray-900 flex items-center justify-center text-[#0066FF] dark:text-blue-400 shadow-sm overflow-hidden shrink-0">
                <UserAvatar
                  src={profile?.avatar_url}
                  alt={shownName}
                  iconClassName="w-9 h-9"
                  iconStrokeWidth={1.75}
                />
                {uploadingAvatar && (
                  <div
                    aria-label="Fotoğraf yükleniyor"
                    className="absolute inset-0 bg-black/50 flex items-center justify-center text-white"
                  >
                    <Loader2 className="w-5 h-5 animate-spin" />
                  </div>
                )}
              </div>

              {profile && !editing && (
                <button
                  type="button"
                  onClick={() => {
                    setFormError(null);
                    setFormSuccess(null);
                    setEditing(true);
                  }}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 text-xs font-semibold text-gray-800 dark:text-gray-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5 text-[#0066FF] dark:text-blue-400" />
                  <span>Profili Düzenle</span>
                </button>
              )}
            </div>

            {/* Profile Photo Controls */}
            {profile && (
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ALLOWED_IMAGE_ACCEPT}
                  onChange={(e) => void handleAvatarFileChange(e)}
                  className="hidden"
                  aria-label="Profil fotoğrafı seç"
                />
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/50 dark:hover:bg-blue-900/50 text-[#0066FF] dark:text-blue-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {uploadingAvatar ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Camera className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {profile.avatar_url
                      ? 'Fotoğrafı Değiştir'
                      : 'Fotoğraf Ekle'}
                  </span>
                </button>

                {profile.avatar_url && (
                  <button
                    type="button"
                    disabled={uploadingAvatar}
                    onClick={() => void handleRemoveAvatar()}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-red-200 dark:border-red-900/40 bg-red-50/70 hover:bg-red-100 dark:bg-red-950/20 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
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

            {profileError && (
              <div
                role="alert"
                className="mb-4 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 p-3 flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{profileError}</span>
              </div>
            )}

            {formError && (
              <div
                role="alert"
                className="mb-4 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-3 flex items-start gap-2 text-xs text-red-700 dark:text-red-300"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            {formSuccess && (
              <div
                role="status"
                className="mb-4 rounded-xl border border-blue-200 dark:border-blue-900/50 bg-blue-50 dark:bg-blue-950/30 p-3 flex items-start gap-2 text-xs text-[#0066FF] dark:text-blue-300"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{formSuccess}</span>
              </div>
            )}

            {editing ? (
              <form onSubmit={handleSave} className="space-y-3.5 mb-5">
                <div className="space-y-1">
                  <label
                    htmlFor="profile-display-name"
                    className="block text-xs font-semibold text-gray-700 dark:text-gray-300"
                  >
                    Görünen Ad
                  </label>
                  <input
                    id="profile-display-name"
                    type="text"
                    required
                    maxLength={40}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Görünen adınız"
                    className="w-full h-11 px-3.5 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm text-gray-900 dark:text-white focus:bg-white dark:focus:bg-gray-900 focus:ring-2 focus:ring-[#0066FF] focus:border-transparent outline-none transition-all"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="profile-username"
                    className="block text-xs font-semibold text-gray-700 dark:text-gray-300"
                  >
                    Kullanıcı Adı
                  </label>
                  <div className="relative flex items-center">
                    <span className="absolute left-3.5 text-sm font-medium text-gray-400 dark:text-gray-500">
                      @
                    </span>
                    <input
                      id="profile-username"
                      type="text"
                      required
                      maxLength={24}
                      disabled={effectiveOfficial}
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="kullanici_adi"
                      className="w-full h-11 pl-8 pr-3.5 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm text-gray-900 dark:text-white focus:bg-white dark:focus:bg-gray-900 focus:ring-2 focus:ring-[#0066FF] focus:border-transparent outline-none transition-all disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>
                  {effectiveOfficial && (
                    <p className="text-[11px] text-gray-500 dark:text-gray-400">
                      Resmî hesap kullanıcı adı (@talko) değiştirilemez.
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="profile-about"
                    className="block text-xs font-semibold text-gray-700 dark:text-gray-300"
                  >
                    Hakkımda
                  </label>
                  <textarea
                    id="profile-about"
                    rows={2}
                    maxLength={160}
                    value={about}
                    onChange={(e) => setAbout(e.target.value)}
                    placeholder="Kendinizden kısaca bahsedin..."
                    className="w-full px-3.5 py-2 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm text-gray-900 dark:text-white focus:bg-white dark:focus:bg-gray-900 focus:ring-2 focus:ring-[#0066FF] focus:border-transparent outline-none transition-all resize-none"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  {profile && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(false);
                        setFormError(null);
                      }}
                      className="min-h-[42px] px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-semibold text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer"
                    >
                      İptal
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={saving}
                    className="min-h-[42px] px-5 py-2 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Kaydet</span>
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-1 min-w-0 mb-5">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <p className="font-display text-lg font-bold text-gray-900 dark:text-white break-words [overflow-wrap:anywhere]">
                    {shownName}
                  </p>
                  {effectiveOfficial ? (
                    <OfficialBadge isOfficial size="md" />
                  ) : (
                    <VerifiedBadge
                      isVerified={isVerified ?? profile?.is_verified}
                      badgeUrl={verifiedBadgeUrl}
                      size="md"
                    />
                  )}
                  {(userRole ?? profile?.role) === 'admin' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-gray-900 text-white dark:bg-blue-600">
                      <ShieldCheck className="w-3 h-3" />
                      Yönetici
                    </span>
                  )}
                  {(userRole ?? profile?.role) === 'moderator' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-100 text-[#0066FF] dark:bg-blue-950/60 dark:text-blue-300">
                      <Shield className="w-3 h-3" />
                      Moderatör
                    </span>
                  )}
                </div>
                {effectiveOfficial && (
                  <p className="text-xs font-semibold text-[#0066FF] dark:text-blue-400">
                    Resmî Hesap
                  </p>
                )}
                {shownUsername && (
                  <p className="text-sm font-medium text-[#0066FF] dark:text-blue-400 break-words [overflow-wrap:anywhere]">
                    {shownUsername}
                  </p>
                )}
                {userEmail && (
                  <p className="text-xs text-gray-500 dark:text-gray-400 break-words [overflow-wrap:anywhere]">
                    {userEmail}
                  </p>
                )}
                {profile?.about && (
                  <p className="text-xs text-gray-600 dark:text-gray-300 pt-1.5 leading-relaxed break-words [overflow-wrap:anywhere]">
                    {profile.about}
                  </p>
                )}
              </div>
            )}

            {canSendAnnouncements && onOpenAnnouncementPanel && (
              <div className="pb-4 mb-4 border-b border-gray-100 dark:border-gray-800">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAnnouncementPanel();
                  }}
                  className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Megaphone className="w-4 h-4" />
                  <span>Duyuru Gönderme Panelini Aç</span>
                </button>
              </div>
            )}

            {((userRole ?? profile?.role) === 'admin' ||
              (userRole ?? profile?.role) === 'moderator') &&
              onOpenStaffPanel && (
                <div className="pb-4 mb-4 border-b border-gray-100 dark:border-gray-800">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenStaffPanel();
                    }}
                    className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-gray-900 hover:bg-gray-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    {(userRole ?? profile?.role) === 'admin' ? (
                      <>
                        <ShieldCheck className="w-4 h-4" />
                        <span>Yönetici Panelini Aç</span>
                      </>
                    ) : (
                      <>
                        <Shield className="w-4 h-4" />
                        <span>Moderatör Panelini Aç</span>
                      </>
                    )}
                  </button>
                </div>
              )}

            {/* Görünüm / Tema Seçimi */}
            <div className="space-y-2.5 pt-4 border-t border-gray-100 dark:border-gray-800">
              <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                Görünüm
              </p>

              <div
                role="radiogroup"
                aria-label="Tema seçimi"
                className="grid grid-cols-2 gap-2.5"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={theme === 'light'}
                  onClick={() => onThemeChange('light')}
                  className={`min-h-[46px] px-3.5 py-2 rounded-xl border text-sm font-medium flex items-center justify-center gap-2 transition-colors duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066FF] ${
                    theme === 'light'
                      ? 'bg-blue-50 border-[#0066FF] text-[#0066FF]'
                      : 'bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  <Sun className="w-4 h-4 shrink-0" />
                  <span>Açık Tema</span>
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={theme === 'dark'}
                  onClick={() => onThemeChange('dark')}
                  className={`min-h-[46px] px-3.5 py-2 rounded-xl border text-sm font-medium flex items-center justify-center gap-2 transition-colors duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066FF] ${
                    theme === 'dark'
                      ? 'bg-blue-950/60 border-blue-500 text-blue-400'
                      : 'bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  <Moon className="w-4 h-4 shrink-0" />
                  <span>Koyu Tema</span>
                </button>
              </div>
            </div>

            {/* Sign Out */}
            <div className="pt-4 mt-4 border-t border-gray-100 dark:border-gray-800">
              <button
                type="button"
                onClick={handleLogoutClick}
                disabled={signingOut}
                className="w-full min-h-[44px] px-4 py-2 rounded-xl border border-red-200 dark:border-red-900/40 bg-red-50/70 dark:bg-red-950/25 hover:bg-red-100 dark:hover:bg-red-950/45 text-red-600 dark:text-red-400 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
              >
                {signingOut ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <LogOut className="w-4 h-4" />
                )}
                <span>Çıkış Yap</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
