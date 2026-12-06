import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ImagePlus,
  Loader2,
  Megaphone,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  countAnnouncementRecipients,
  createAnnouncementIdempotencyKey,
  fetchAnnouncementRecipients,
  isVerifiedOfficialSession,
  removeAnnouncementImage,
  sendOfficialAnnouncementBroadcast,
  uploadAnnouncementImage,
} from '../lib/announcements';
import { ALLOWED_IMAGE_ACCEPT, MAX_IMAGE_SIZE_LABEL } from '../lib/media';
import type {
  AnnouncementAudienceMode,
  AnnouncementProgress,
  AnnouncementRecipientOption,
  AnnouncementSendResult,
  ProfileRecord,
} from '../types/talko';
import { FormattedAnnouncementText } from './FormattedAnnouncementText';
import { OfficialBadge } from './OfficialBadge';
import { UserAvatar } from './UserAvatar';
import { VerifiedBadge } from './VerifiedBadge';

interface OfficialAnnouncementPanelProps {
  currentUserId: string;
  currentUserEmail: string | null;
  isOfficial: boolean;
  ownProfile: ProfileRecord | null;
  verifiedBadgeUrl: string | null;
  onClose: () => void;
  onAnnouncementSent?: () => Promise<void> | void;
}

export const OfficialAnnouncementPanel: React.FC<
  OfficialAnnouncementPanelProps
> = ({
  currentUserId,
  currentUserEmail,
  isOfficial,
  ownProfile,
  verifiedBadgeUrl,
  onClose,
  onAnnouncementSent,
}) => {
  const isAllowed = isVerifiedOfficialSession({
    email: currentUserEmail,
    isOfficial,
  });

  const [audienceMode, setAudienceMode] =
    useState<AnnouncementAudienceMode>('all');
  const [recipients, setRecipients] = useState<AnnouncementRecipientOption[]>(
    []
  );
  const [totalEligibleCount, setTotalEligibleCount] = useState<number>(0);
  const [selectedRecipientIds, setSelectedRecipientIds] = useState<string[]>(
    []
  );
  const [recipientSearch, setRecipientSearch] = useState('');
  const [loadingRecipients, setLoadingRecipients] = useState(true);
  const [recipientsError, setRecipientsError] = useState<string | null>(null);

  const [confirmedRecipientCount, setConfirmedRecipientCount] = useState<
    number | null
  >(null);
  const [countingRecipients, setCountingRecipients] = useState(false);

  const [body, setBody] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadedMedia, setUploadedMedia] = useState<{
    mediaPath: string;
    mediaMime: string;
    mediaSize: number;
    previewUrl: string;
  } | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendProgress, setSendProgress] = useState<AnnouncementProgress | null>(
    null
  );
  const [sendError, setSendError] = useState<string | null>(null);
  const [sendResult, setSendResult] = useState<AnnouncementSendResult | null>(
    null
  );

  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    createAnnouncementIdempotencyKey()
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const localObjectUrlRef = useRef<string | null>(null);
  const pendingMediaPathRef = useRef<string | null>(null);
  const sentMediaPathsRef = useRef<Set<string>>(new Set());

  const revokeLocalObjectUrl = useCallback(() => {
    if (localObjectUrlRef.current) {
      URL.revokeObjectURL(localObjectUrlRef.current);
      localObjectUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      revokeLocalObjectUrl();
      const orphanPath = pendingMediaPathRef.current;
      if (orphanPath && !sentMediaPathsRef.current.has(orphanPath)) {
        void removeAnnouncementImage(orphanPath);
      }
    };
  }, [revokeLocalObjectUrl]);

  const loadRecipients = useCallback(async () => {
    setLoadingRecipients(true);
    setRecipientsError(null);
    const res = await fetchAnnouncementRecipients(undefined, 1000);
    setLoadingRecipients(false);
    if (res.error) {
      setRecipientsError(res.error);
      return;
    }
    setRecipients(res.recipients);
    setTotalEligibleCount(res.totalEligibleCount);
  }, []);

  useEffect(() => {
    if (!isAllowed) return;
    void loadRecipients();
  }, [isAllowed, loadRecipients]);

  const selectedSet = useMemo(
    () => new Set(selectedRecipientIds),
    [selectedRecipientIds]
  );

  const filteredRecipients = useMemo(() => {
    const q = recipientSearch.trim().toLocaleLowerCase('tr-TR');
    if (!q) return recipients;
    return recipients.filter(
      (r) =>
        r.displayName.toLocaleLowerCase('tr-TR').includes(q) ||
        r.username.toLocaleLowerCase('tr-TR').includes(q)
    );
  }, [recipientSearch, recipients]);

  const targetRecipientCount =
    audienceMode === 'all' ? totalEligibleCount : selectedRecipientIds.length;

  const trimmedBody = body.trim();
  const hasContent = trimmedBody.length > 0 || Boolean(uploadedMedia);
  const canSubmit =
    isAllowed &&
    !sending &&
    !uploadingImage &&
    hasContent &&
    targetRecipientCount > 0 &&
    !recipientsError;

  const toggleRecipient = (id: string) => {
    setSendResult(null);
    setSendError(null);
    setSelectedRecipientIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || uploadingImage || sending) return;

    setImageError(null);
    setSendError(null);
    setSendResult(null);
    setUploadingImage(true);

    const previousPath = uploadedMedia?.mediaPath ?? null;
    const localUrl = URL.createObjectURL(file);

    const res = await uploadAnnouncementImage({
      officialUserId: currentUserId,
      file,
    });

    setUploadingImage(false);

    if (res.error || !res.mediaPath || !res.mediaMime || !res.mediaSize) {
      URL.revokeObjectURL(localUrl);
      setImageError(res.error ?? 'Görsel yüklenemedi.');
      return;
    }

    if (previousPath && !sentMediaPathsRef.current.has(previousPath)) {
      void removeAnnouncementImage(previousPath);
    }

    revokeLocalObjectUrl();
    localObjectUrlRef.current = localUrl;
    pendingMediaPathRef.current = res.mediaPath;

    setUploadedMedia({
      mediaPath: res.mediaPath,
      mediaMime: res.mediaMime,
      mediaSize: res.mediaSize,
      previewUrl: localUrl || res.signedUrl || '',
    });
  };

  const handleRemoveImage = () => {
    if (uploadingImage || sending || !uploadedMedia) return;
    const pathToDelete = uploadedMedia.mediaPath;
    revokeLocalObjectUrl();
    pendingMediaPathRef.current = null;
    setUploadedMedia(null);
    setImageError(null);
    if (!sentMediaPathsRef.current.has(pathToDelete)) {
      void removeAnnouncementImage(pathToDelete);
    }
  };

  const handleRequestConfirm = async () => {
    if (!canSubmit) return;
    setSendError(null);
    setCountingRecipients(true);
    setConfirmOpen(true);

    const countRes = await countAnnouncementRecipients({
      audienceMode,
      selectedRecipientIds,
    });

    setCountingRecipients(false);
    if (countRes.error) {
      setConfirmOpen(false);
      setSendError(countRes.error);
      return;
    }

    if (countRes.count <= 0) {
      setConfirmOpen(false);
      setSendError('Duyuru gönderilebilecek uygun alıcı bulunamadı.');
      return;
    }

    setConfirmedRecipientCount(countRes.count);
  };

  const handleConfirmSend = async () => {
    if (sending || uploadingImage || !hasContent) return;

    const activeKey = idempotencyKey;
    setConfirmOpen(false);
    setSending(true);
    setSendError(null);
    setSendResult(null);
    setSendProgress({
      sentCount: 0,
      failedCount: 0,
      totalRecipients: confirmedRecipientCount ?? targetRecipientCount,
    });

    if (uploadedMedia?.mediaPath) {
      sentMediaPathsRef.current.add(uploadedMedia.mediaPath);
    }

    const res = await sendOfficialAnnouncementBroadcast({
      idempotencyKey: activeKey,
      audienceMode,
      selectedRecipientIds,
      body: trimmedBody,
      mediaPath: uploadedMedia?.mediaPath ?? null,
      mediaMime: uploadedMedia?.mediaMime ?? null,
      mediaSize: uploadedMedia?.mediaSize ?? null,
      onProgress: (progress) => setSendProgress(progress),
    });

    setSending(false);

    if (res.result) {
      setSendResult(res.result);
    }

    if (res.error) {
      setSendError(res.error);
      return;
    }

    if (res.result && res.result.status === 'completed') {
      // Başarıyla tamamlanan duyurudan sonra yeni işlem anahtarı üret (tekrar gönderimi önler)
      setIdempotencyKey(createAnnouncementIdempotencyKey());
    }

    if (onAnnouncementSent) {
      await onAnnouncementSent();
    }
  };

  const handleResetComposer = () => {
    if (sending || uploadingImage) return;
    const oldPath = uploadedMedia?.mediaPath;
    if (oldPath && !sentMediaPathsRef.current.has(oldPath)) {
      void removeAnnouncementImage(oldPath);
    }
    revokeLocalObjectUrl();
    pendingMediaPathRef.current = null;
    setUploadedMedia(null);
    setBody('');
    setImageError(null);
    setSendError(null);
    setSendResult(null);
    setSendProgress(null);
    setConfirmedRecipientCount(null);
    setIdempotencyKey(createAnnouncementIdempotencyKey());
  };

  if (!isAllowed) {
    return (
      <div className="h-dvh w-full flex flex-col items-center justify-center p-6 bg-slate-50 dark:bg-gray-950 text-center">
        <div className="max-w-sm rounded-2xl border border-red-200 dark:border-red-900/50 bg-white dark:bg-gray-900 p-6 space-y-4 shadow-sm">
          <AlertCircle className="w-10 h-10 text-red-500 mx-auto" />
          <div className="space-y-1">
            <h1 className="font-display text-base font-bold text-gray-900 dark:text-white">
              Yetkisiz Erişim
            </h1>
            <p className="text-xs text-gray-600 dark:text-gray-400">
              Duyuru Gönderme Paneli yalnızca doğrulanmış @talko resmî hesabı
              tarafından kullanılabilir.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-semibold cursor-pointer"
          >
            Sohbetlere Dön
          </button>
        </div>
      </div>
    );
  }

  const previewTime = new Date().toLocaleTimeString('tr-TR', {
    hour: '2-digit',
    minute: '2-digit',
  });

  const progressTotal = sendProgress?.totalRecipients ?? 0;
  const progressDone =
    (sendProgress?.sentCount ?? 0) + (sendProgress?.failedCount ?? 0);
  const progressPercent =
    progressTotal > 0
      ? Math.min(100, Math.round((progressDone / progressTotal) * 100))
      : 0;

  return (
    <div className="h-dvh w-full flex flex-col bg-slate-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100 overflow-hidden">
      {/* Header */}
      <header className="h-14 shrink-0 px-3 sm:px-6 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Sohbetlere dön"
            className="min-w-[40px] min-h-[40px] -ml-1 rounded-xl flex items-center justify-center text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-[#0066FF] dark:text-blue-400 flex items-center justify-center shrink-0">
            <Megaphone className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <h1 className="font-display text-sm sm:text-base font-bold text-gray-900 dark:text-white truncate">
                Duyuru Gönderme Paneli
              </h1>
              <OfficialBadge isOfficial size="sm" />
            </div>
            <p className="text-[11px] font-medium text-[#0066FF] dark:text-blue-400 truncate">
              @talko • Resmî Hesap
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadRecipients()}
          disabled={loadingRecipients || sending}
          aria-label="Alıcı listesini yenile"
          title="Alıcı listesini yenile"
          className="min-h-[38px] px-3 py-1.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700 text-xs font-semibold text-gray-700 dark:text-gray-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${loadingRecipients ? 'animate-spin' : ''}`}
          />
          <span className="hidden sm:inline">Yenile</span>
        </button>
      </header>

      {/* Main Content */}
      <div className="flex-1 min-h-0 overflow-y-auto talko-scroll">
        <div className="max-w-5xl mx-auto p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Column: Composer & Audience */}
          <div className="lg:col-span-7 space-y-5">
            {/* Recipient Selector Card */}
            <section className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 sm:p-5 space-y-3.5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#0066FF] dark:text-blue-400" />
                  <h2 className="font-display text-sm font-bold text-gray-900 dark:text-white">
                    Alıcı Seçimi
                  </h2>
                </div>
                <span className="text-xs font-semibold text-[#0066FF] dark:text-blue-400 tabular-nums">
                  {loadingRecipients
                    ? 'Hesaplanıyor...'
                    : `${targetRecipientCount} alıcı`}
                </span>
              </div>

              <div
                role="radiogroup"
                aria-label="Duyuru alıcı modu"
                className="grid grid-cols-2 gap-2.5"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={audienceMode === 'all'}
                  disabled={sending}
                  onClick={() => {
                    setAudienceMode('all');
                    setSendResult(null);
                    setSendError(null);
                  }}
                  className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
                    audienceMode === 'all'
                      ? 'bg-blue-50 dark:bg-blue-950/50 border-[#0066FF] text-[#0066FF] dark:text-blue-300'
                      : 'bg-gray-50 dark:bg-gray-800/70 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800'
                  }`}
                >
                  Herkes ({totalEligibleCount})
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={audienceMode === 'selected'}
                  disabled={sending}
                  onClick={() => {
                    setAudienceMode('selected');
                    setSendResult(null);
                    setSendError(null);
                  }}
                  className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
                    audienceMode === 'selected'
                      ? 'bg-blue-50 dark:bg-blue-950/50 border-[#0066FF] text-[#0066FF] dark:text-blue-300'
                      : 'bg-gray-50 dark:bg-gray-800/70 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800'
                  }`}
                >
                  Belirli Kullanıcılar ({selectedRecipientIds.length})
                </button>
              </div>

              <p className="text-[11px] text-gray-500 dark:text-gray-400 leading-relaxed">
                {audienceMode === 'all'
                  ? 'Tüm aktif kayıtlı kullanıcılara gönderilir. @talko resmî hesabı ve banlı hesaplar otomatik olarak hariç tutulur.'
                  : 'Yalnızca aşağıdan seçtiğiniz aktif kullanıcılara gönderilir.'}
              </p>

              {recipientsError && (
                <div
                  role="alert"
                  className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 p-3 flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{recipientsError}</span>
                </div>
              )}

              {audienceMode === 'selected' && !recipientsError && (
                <div className="space-y-2.5 pt-1 border-t border-gray-100 dark:border-gray-800">
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1 flex items-center">
                      <Search className="w-4 h-4 text-gray-400 absolute left-3 pointer-events-none" />
                      <input
                        type="search"
                        value={recipientSearch}
                        onChange={(e) => setRecipientSearch(e.target.value)}
                        placeholder="Kullanıcı adı veya isim ara..."
                        aria-label="Alıcı ara"
                        className="w-full h-10 pl-9 pr-8 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0066FF]"
                      />
                      {recipientSearch.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setRecipientSearch('')}
                          aria-label="Aramayı temizle"
                          className="absolute right-2.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {selectedRecipientIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedRecipientIds([])}
                        disabled={sending}
                        className="min-h-[40px] px-2.5 rounded-xl border border-gray-200 dark:border-gray-700 text-[11px] font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer shrink-0"
                      >
                        Temizle
                      </button>
                    )}
                  </div>

                  <div className="max-h-56 overflow-y-auto talko-scroll space-y-1 pr-1">
                    {loadingRecipients ? (
                      <div className="py-6 flex items-center justify-center gap-2 text-xs text-gray-500">
                        <Loader2 className="w-4 h-4 animate-spin text-[#0066FF]" />
                        <span>Kullanıcılar yükleniyor...</span>
                      </div>
                    ) : filteredRecipients.length === 0 ? (
                      <p className="py-5 text-center text-xs text-gray-500 dark:text-gray-400">
                        Uygun kullanıcı bulunamadı.
                      </p>
                    ) : (
                      filteredRecipients.map((user) => {
                        const checked = selectedSet.has(user.id);
                        return (
                          <button
                            key={user.id}
                            type="button"
                            disabled={sending}
                            onClick={() => toggleRecipient(user.id)}
                            className={`w-full flex items-center gap-2.5 p-2 rounded-xl border text-left transition-colors cursor-pointer ${
                              checked
                                ? 'bg-blue-50/80 dark:bg-blue-950/40 border-[#0066FF]/40'
                                : 'bg-transparent border-transparent hover:bg-gray-50 dark:hover:bg-gray-800/60'
                            }`}
                          >
                            <div
                              className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                                checked
                                  ? 'bg-[#0066FF] border-[#0066FF] text-white'
                                  : 'border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800'
                              }`}
                            >
                              {checked && <Check className="w-3.5 h-3.5" />}
                            </div>
                            <div className="w-8 h-8 rounded-full bg-blue-100 dark:bg-blue-900/40 text-[#0066FF] flex items-center justify-center overflow-hidden shrink-0">
                              <UserAvatar
                                src={user.avatarUrl}
                                alt={user.displayName}
                                iconClassName="w-4 h-4"
                              />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1 min-w-0">
                                <span className="text-xs font-semibold text-gray-900 dark:text-gray-100 truncate">
                                  {user.displayName}
                                </span>
                                <VerifiedBadge
                                  isVerified={user.isVerified}
                                  badgeUrl={verifiedBadgeUrl}
                                  size="xs"
                                />
                              </div>
                              <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                                @{user.username}
                              </p>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* Message Editor & Media Card */}
            <section className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 sm:p-5 space-y-4 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="official-announcement-body"
                  className="font-display text-sm font-bold text-gray-900 dark:text-white"
                >
                  Duyuru Mesajı
                </label>
                <span className="text-[11px] text-gray-400 dark:text-gray-500 tabular-nums">
                  {body.length} / 4000
                </span>
              </div>

              <textarea
                id="official-announcement-body"
                rows={6}
                maxLength={4000}
                disabled={sending}
                value={body}
                onChange={(e) => {
                  setBody(e.target.value);
                  setSendResult(null);
                  setSendError(null);
                }}
                placeholder="Örn: Merhaba! ***Talko'ya yeni özellikler geldi.***"
                className="w-full px-3.5 py-3 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:bg-white dark:focus:bg-gray-900 focus:ring-2 focus:ring-[#0066FF] focus:border-transparent outline-none transition-all resize-y"
              />

              {/* Formatting Guide */}
              <div className="rounded-xl bg-slate-50 dark:bg-gray-800/70 border border-gray-200/80 dark:border-gray-700/80 px-3 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-gray-600 dark:text-gray-300">
                <span className="font-semibold text-gray-700 dark:text-gray-200">
                  Biçimlendirme:
                </span>
                <span>
                  <code className="text-[#0066FF] dark:text-blue-400">
                    *metin*
                  </code>{' '}
                  → <em className="italic">İtalik</em>
                </span>
                <span>
                  <code className="text-[#0066FF] dark:text-blue-400">
                    _metin_
                  </code>{' '}
                  → <em className="italic">İtalik</em>
                </span>
                <span>
                  <code className="text-[#0066FF] dark:text-blue-400">
                    ***metin***
                  </code>{' '}
                  → <strong className="font-bold italic">Kalın ve İtalik</strong>
                </span>
              </div>

              {/* Image Upload */}
              <div className="space-y-2.5 pt-1">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ALLOWED_IMAGE_ACCEPT}
                  onChange={(e) => void handleImagePick(e)}
                  className="hidden"
                  aria-label="Duyuru görseli seç"
                />

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={uploadingImage || sending}
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 hover:bg-gray-100 dark:bg-gray-800 dark:hover:bg-gray-700 text-xs font-semibold text-gray-800 dark:text-gray-200 inline-flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {uploadingImage ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#0066FF]" />
                    ) : (
                      <ImagePlus className="w-4 h-4 text-[#0066FF] dark:text-blue-400" />
                    )}
                    <span>
                      {uploadingImage
                        ? 'Görsel yükleniyor...'
                        : uploadedMedia
                          ? 'Görseli Değiştir'
                          : 'Görsel Ekle'}
                    </span>
                  </button>

                  {uploadedMedia && (
                    <button
                      type="button"
                      disabled={uploadingImage || sending}
                      onClick={handleRemoveImage}
                      className="min-h-[42px] px-3.5 py-2 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50/70 hover:bg-red-100 dark:bg-red-950/30 dark:hover:bg-red-950/50 text-xs font-semibold text-red-600 dark:text-red-400 inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>Görseli Kaldır</span>
                    </button>
                  )}

                  <span className="text-[11px] text-gray-400 dark:text-gray-500">
                    JPG, PNG, WEBP • En fazla {MAX_IMAGE_SIZE_LABEL}
                  </span>
                </div>

                {imageError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-3 flex items-start gap-2 text-xs text-red-700 dark:text-red-300"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{imageError}</span>
                  </div>
                )}
              </div>

              {/* Progress / Errors / Delivery Report */}
              {sending && sendProgress && (
                <div className="rounded-xl border border-blue-200 dark:border-blue-900/50 bg-blue-50/80 dark:bg-blue-950/30 p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#0066FF] dark:text-blue-300">
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Duyuru gönderiliyor...
                    </span>
                    <span className="tabular-nums">
                      {progressDone} / {progressTotal} (%{progressPercent})
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-blue-100 dark:bg-blue-900/60 overflow-hidden">
                    <div
                      className="h-full bg-[#0066FF] dark:bg-blue-400 transition-all duration-300"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                </div>
              )}

              {sendError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-3.5 flex items-start gap-2.5 text-xs text-red-700 dark:text-red-300"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{sendError}</span>
                </div>
              )}

              {sendResult && (
                <div
                  role="status"
                  className={`rounded-xl border p-3.5 space-y-2 text-xs ${
                    sendResult.failedCount > 0
                      ? 'border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                      : 'border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-semibold">
                    <span className="inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      {sendResult.alreadyCompleted
                        ? 'Bu duyuru daha önce gönderilmiş (çift gönderim engellendi).'
                        : sendResult.failedCount === 0
                          ? 'Duyuru tüm alıcılara başarıyla gönderildi.'
                          : 'Duyuru gönderimi kısmen tamamlandı.'}
                    </span>
                    <span className="tabular-nums">
                      {sendResult.sentCount} / {sendResult.totalRecipients}
                    </span>
                  </div>

                  {sendResult.failedCount > 0 && (
                    <div className="space-y-1.5 pt-1 border-t border-amber-200/80 dark:border-amber-800/60">
                      <p className="font-semibold">
                        Başarısız Teslimatlar ({sendResult.failedCount}):
                      </p>
                      <ul className="max-h-32 overflow-y-auto space-y-1">
                        {sendResult.failures.map((item, idx) => (
                          <li
                            key={`${item.recipientId || idx}`}
                            className="text-[11px] opacity-90"
                          >
                            • {item.displayName}
                            {item.username ? ` (@${item.username})` : ''}:{' '}
                            {item.error}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {/* Actions */}
              <div className="pt-1 flex flex-wrap items-center justify-between gap-2.5">
                <button
                  type="button"
                  disabled={sending || uploadingImage}
                  onClick={handleResetComposer}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors cursor-pointer disabled:opacity-50"
                >
                  Yeni Duyuru Hazırla
                </button>

                <button
                  type="button"
                  disabled={!canSubmit}
                  onClick={() => void handleRequestConfirm()}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-sm font-semibold inline-flex items-center gap-2 shadow-sm transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {sending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  <span>Duyuruyu Gönder</span>
                </button>
              </div>
            </section>
          </div>

          {/* Right Column: Live Preview */}
          <div className="lg:col-span-5 space-y-4">
            <section className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 sm:p-5 space-y-3.5 shadow-xs lg:sticky lg:top-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm font-bold text-gray-900 dark:text-white">
                  Alıcı Önizlemesi
                </h2>
                <span className="text-[11px] font-medium text-gray-400 dark:text-gray-500">
                  @talko sohbet görünümü
                </span>
              </div>

              <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-slate-50 dark:bg-gray-950 overflow-hidden">
                {/* Preview Chat Header */}
                <div className="px-3.5 py-2.5 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-full bg-blue-100 dark:bg-blue-900/40 text-[#0066FF] flex items-center justify-center overflow-hidden shrink-0">
                    <UserAvatar
                      src={ownProfile?.avatar_url}
                      alt={ownProfile?.display_name || 'Talko'}
                      iconClassName="w-4 h-4"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 min-w-0">
                      <span className="text-xs font-bold text-gray-900 dark:text-white truncate">
                        {ownProfile?.display_name || 'Talko'}
                      </span>
                      <OfficialBadge isOfficial size="xs" />
                    </div>
                    <p className="text-[11px] font-medium text-[#0066FF] dark:text-blue-400 leading-tight">
                      Resmî Hesap
                    </p>
                  </div>
                </div>

                {/* Preview Bubble Area */}
                <div className="p-4 min-h-[220px] flex flex-col justify-end">
                  {hasContent ? (
                    <div className="max-w-[90%] self-start rounded-2xl rounded-bl-sm bg-white dark:bg-gray-800 border border-gray-200/80 dark:border-gray-700 text-gray-900 dark:text-gray-100 shadow-xs overflow-hidden">
                      {uploadedMedia && (
                        <div className="p-1.5 pb-0">
                          <img
                            src={uploadedMedia.previewUrl}
                            alt="Duyuru görseli önizlemesi"
                            className="w-full max-h-64 object-cover rounded-xl bg-gray-100 dark:bg-gray-900"
                          />
                        </div>
                      )}

                      <div
                        className={
                          uploadedMedia ? 'px-3.5 pt-2 pb-2' : 'px-4 py-2.5'
                        }
                      >
                        {trimmedBody ? (
                          <FormattedAnnouncementText text={trimmedBody} />
                        ) : null}

                        <div className="mt-1 flex items-center justify-end text-[10px] text-gray-400 dark:text-gray-400 tabular-nums select-none">
                          <span>{previewTime}</span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="py-10 text-center space-y-1.5">
                      <p className="text-xs font-medium text-gray-500 dark:text-gray-400">
                        Önizleme burada görünecek
                      </p>
                      <p className="text-[11px] text-gray-400 dark:text-gray-500">
                        Duyuru metni yazdığınızda veya görsel eklediğinizde
                        alıcıların göreceği balon burada canlı olarak
                        güncellenir.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </section>
          </div>
        </div>
      </div>

      {/* Confirmation Modal */}
      {confirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
          onClick={() => !countingRecipients && setConfirmOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-announcement-title"
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 shadow-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-[#0066FF] dark:text-blue-400 flex items-center justify-center shrink-0">
                <Megaphone className="w-5 h-5" />
              </div>
              <div className="space-y-1 min-w-0">
                <h2
                  id="confirm-announcement-title"
                  className="font-display text-base font-bold text-gray-900 dark:text-white"
                >
                  Duyuru Gönderimini Onayla
                </h2>
                <p className="text-xs text-gray-600 dark:text-gray-300 leading-relaxed">
                  {countingRecipients ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0066FF]" />
                      Alıcı sayısı sunucudan doğrulanıyor...
                    </span>
                  ) : (
                    <>
                      Bu resmî duyuru{' '}
                      <strong className="font-bold text-gray-900 dark:text-white">
                        {confirmedRecipientCount ?? targetRecipientCount}{' '}
                        kullanıcıya
                      </strong>{' '}
                      (@talko sohbeti üzerinden){' '}
                      {audienceMode === 'all'
                        ? 'toplu olarak'
                        : 'seçili alıcılara'}{' '}
                      gönderilecek. Devam etmek istiyor musunuz?
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-gray-50 dark:bg-gray-800/80 border border-gray-200 dark:border-gray-700 p-3 text-xs text-gray-600 dark:text-gray-300 space-y-1">
              <p>
                • Hedef kitle:{' '}
                <strong className="font-semibold text-gray-900 dark:text-white">
                  {audienceMode === 'all' ? 'Herkes' : 'Belirli Kullanıcılar'}
                </strong>
              </p>
              <p>• @talko hesabı ve banlı hesaplar otomatik hariç tutulur.</p>
              {uploadedMedia && <p>• Ek: 1 adet görsel dahil</p>}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={countingRecipients}
                onClick={() => setConfirmOpen(false)}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-semibold text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer"
              >
                Vazgeç
              </button>
              <button
                type="button"
                disabled={countingRecipients || !confirmedRecipientCount}
                onClick={() => void handleConfirmSend()}
                className="min-h-[42px] px-5 py-2 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Evet, Gönder</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
