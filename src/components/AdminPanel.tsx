import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowLeftRight,
  BadgeCheck,
  Ban,
  Bot,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Clock,
  FileClock,
  Flag,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  MessageSquareText,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  ShieldCheck,
  ShieldOff,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { MAX_BADGE_PNG_SIZE_LABEL, validatePngBadgeFile } from '../lib/media';
import {
  adminBanUser,
  adminClearVerifiedBadgePng,
  adminSetUserRole,
  adminSetUserVerified,
  adminUnbanUser,
  adminUploadVerifiedBadgePng,
  fetchAdminChatLogConversations,
  fetchAdminConversationMessages,
  fetchStaffAuditLogs,
  fetchStaffReports,
  fetchStaffUsers,
  formatModerationDateTime,
  formatModerationDuration,
  isSparkDmLogConversationId,
  moderationMuteUser,
  moderationUnmuteUser,
  reviewModerationReport,
} from '../lib/moderation';
import type {
  AdminChatLogConversation,
  AdminChatLogMessage,
  AdminChatLogTypeFilter,
  AuditEventType,
  AuditLogEntry,
  ModerationReportItem,
  ModerationReportStatus,
  StaffManagedUser,
  UserRole,
} from '../types/talko';
import { OfficialBadge } from './OfficialBadge';
import { TalkoAiFounderPanel } from './TalkoAiFounderPanel';
import { UserAvatar } from './UserAvatar';
import { VerifiedBadge } from './VerifiedBadge';

type AdminTab =
  | 'users'
  | 'banned'
  | 'reports'
  | 'chatlogs'
  | 'auditlogs'
  | 'settings'
  | 'talko-ai';

interface AdminPanelProps {
  currentUserId: string;
  currentRole: UserRole;
  verifiedBadgeUrl: string | null;
  isTalkoAiFounder?: boolean;
  initialTab?: AdminTab;
  onClose: () => void;
  onModerationMutated: () => Promise<void> | void;
}

interface SanctionDialogState {
  kind: 'ban' | 'mute';
  user: {
    id: string;
    displayName: string;
    username: string;
  };
}

const DURATION_PRESETS: Array<{ label: string; minutes: number | null }> = [
  { label: '15 dk', minutes: 15 },
  { label: '1 saat', minutes: 60 },
  { label: '6 saat', minutes: 360 },
  { label: '24 saat', minutes: 1440 },
  { label: '7 gün', minutes: 10080 },
  { label: 'Süresiz', minutes: null },
];

const AUDIT_EVENT_LABELS: Record<AuditEventType, string> = {
  message_sent: 'Mesaj Gönderildi',
  message_edited: 'Mesaj Düzenlendi',
  message_deleted: 'Mesaj Silindi',
  user_banned: 'Kullanıcı Banlandı',
  user_unbanned: 'Ban Kaldırıldı',
  user_muted: 'Kullanıcı Susturuldu',
  user_unmuted: 'Susturma Kaldırıldı',
  verified_granted: 'Mavi Tik Verildi',
  verified_revoked: 'Mavi Tik Kaldırıldı',
  badge_asset_updated: 'Mavi Tik Görseli Güncellendi',
  moderator_assigned: 'Moderatör Atandı',
  moderator_revoked: 'Moderatör Yetkisi Alındı',
  report_created: 'İnceleme Talebi Oluşturuldu',
  report_reviewed: 'Şikâyet İncelendi',
};

const REPORT_STATUS_LABELS: Record<ModerationReportStatus, string> = {
  pending: 'Beklemede',
  reviewed: 'İncelendi',
  dismissed: 'Reddedildi',
};

export const AdminPanel: React.FC<AdminPanelProps> = ({
  currentUserId,
  currentRole,
  verifiedBadgeUrl,
  isTalkoAiFounder = false,
  initialTab,
  onClose,
  onModerationMutated,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>(
    initialTab ?? (currentRole === 'admin' ? 'users' : 'talko-ai')
  );

  const [users, setUsers] = useState<StaffManagedUser[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [userSearch, setUserSearch] = useState('');

  const [reports, setReports] = useState<ModerationReportItem[]>([]);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [reportsError, setReportsError] = useState<string | null>(null);
  const [reportFilter, setReportFilter] = useState<ModerationReportStatus | 'all'>('all');
  const [reviewingReport, setReviewingReport] = useState<ModerationReportItem | null>(null);
  const [reviewNoteInput, setReviewNoteInput] = useState('');
  const [savingReview, setSavingReview] = useState(false);

  const [chatLogConvs, setChatLogConvs] = useState<AdminChatLogConversation[]>([]);
  const [chatLogConvsLoading, setChatLogConvsLoading] = useState(false);
  const [chatLogConvsError, setChatLogConvsError] = useState<string | null>(null);
  const [chatLogSearch, setChatLogSearch] = useState('');
  const [chatLogTypeFilter, setChatLogTypeFilter] =
    useState<AdminChatLogTypeFilter>('all');
  const [selectedChatConvId, setSelectedChatConvId] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<AdminChatLogMessage[]>([]);
  const [chatMessagesLoading, setChatMessagesLoading] = useState(false);
  const [chatMessagesError, setChatMessagesError] = useState<string | null>(null);
  const [previewLogImage, setPreviewLogImage] = useState<{
    url: string;
    senderName: string;
  } | null>(null);
  const chatMessagesReqSeqRef = useRef(0);

  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [auditLogsLoading, setAuditLogsLoading] = useState(false);
  const [auditLogsError, setAuditLogsError] = useState<string | null>(null);
  const [auditEventFilter, setAuditEventFilter] = useState<AuditEventType | 'all'>('all');

  const [actionBusyKey, setActionBusyKey] = useState<string | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackSuccess, setFeedbackSuccess] = useState<string | null>(null);

  const [sanctionDialog, setSanctionDialog] = useState<SanctionDialogState | null>(null);
  const [sanctionPreset, setSanctionPreset] = useState<number | null | 'custom'>(60);
  const [customMinutes, setCustomMinutes] = useState('30');
  const [sanctionReason, setSanctionReason] = useState('');
  const [submittingSanction, setSubmittingSanction] = useState(false);

  // Badge PNG Upload with Pre-Save Real Preview
  const [pendingBadgeFile, setPendingBadgeFile] = useState<File | null>(null);
  const [pendingBadgePreviewUrl, setPendingBadgePreviewUrl] = useState<string | null>(null);
  const [uploadingBadge, setUploadingBadge] = useState(false);
  const badgeInputRef = useRef<HTMLInputElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  useEffect(() => {
    previewUrlRef.current = pendingBadgePreviewUrl;
  }, [pendingBadgePreviewUrl]);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  const clearPendingBadge = useCallback(() => {
    setPendingBadgeFile(null);
    setPendingBadgePreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, []);

  const loadUsers = useCallback(async (search = userSearch) => {
    setUsersLoading(true);
    setUsersError(null);
    const res = await fetchStaffUsers(search);
    setUsersLoading(false);
    if (res.error) {
      setUsersError(res.error);
      return;
    }
    setUsers(res.users);
  }, [userSearch]);

  const loadReports = useCallback(async (filter = reportFilter) => {
    setReportsLoading(true);
    setReportsError(null);
    const res = await fetchStaffReports(filter === 'all' ? null : filter);
    setReportsLoading(false);
    if (res.error) {
      setReportsError(res.error);
      return;
    }
    setReports(res.reports);
  }, [reportFilter]);

  const loadChatLogMessages = useCallback(async (conversationId: string) => {
    const seq = ++chatMessagesReqSeqRef.current;
    setChatMessagesLoading(true);
    setChatMessagesError(null);
    const res = await fetchAdminConversationMessages({
      conversationId,
      limit: 500,
    });
    if (seq !== chatMessagesReqSeqRef.current) return;
    setChatMessagesLoading(false);
    if (res.error) {
      setChatMessagesError(res.error);
      setChatMessages([]);
      return;
    }
    setChatMessages(res.messages);
  }, []);

  const loadChatLogConversations = useCallback(
    async (
      search = chatLogSearch,
      typeFilter: AdminChatLogTypeFilter = chatLogTypeFilter
    ) => {
      setChatLogConvsLoading(true);
      setChatLogConvsError(null);
      const res = await fetchAdminChatLogConversations({
        search,
        typeFilter,
        limit: 150,
      });
      setChatLogConvsLoading(false);
      if (res.error) {
        setChatLogConvsError(res.error);
        return;
      }
      setChatLogConvs(res.conversations);
      setSelectedChatConvId((prevId) => {
        if (!prevId) return null;
        const stillExists = res.conversations.some(
          (c) => c.conversationId === prevId
        );
        if (!stillExists) {
          setChatMessages([]);
          setChatMessagesError(null);
          return null;
        }
        return prevId;
      });
    },
    [chatLogSearch, chatLogTypeFilter]
  );

  const handleSelectChatConversation = useCallback(
    (conversationId: string) => {
      setSelectedChatConvId(conversationId);
      void loadChatLogMessages(conversationId);
    },
    [loadChatLogMessages]
  );

  const handleRefreshChatLogs = useCallback(async () => {
    await loadChatLogConversations(chatLogSearch, chatLogTypeFilter);
    if (selectedChatConvId) {
      await loadChatLogMessages(selectedChatConvId);
    }
  }, [
    chatLogSearch,
    chatLogTypeFilter,
    loadChatLogConversations,
    loadChatLogMessages,
    selectedChatConvId,
  ]);

  const loadAuditLogs = useCallback(async (eventFilter = auditEventFilter) => {
    setAuditLogsLoading(true);
    setAuditLogsError(null);
    const res = await fetchStaffAuditLogs({
      limit: 180,
      eventType: eventFilter === 'all' ? null : eventFilter,
    });
    setAuditLogsLoading(false);
    if (res.error) {
      setAuditLogsError(res.error);
      return;
    }
    setAuditLogs(res.logs);
  }, [auditEventFilter]);

  useEffect(() => {
    if (currentRole !== 'admin') return;
    if (activeTab === 'users' || activeTab === 'banned') {
      void loadUsers(activeTab === 'banned' ? '' : userSearch);
    } else if (activeTab === 'reports') {
      void loadReports(reportFilter);
    } else if (activeTab === 'chatlogs') {
      void loadChatLogConversations(chatLogSearch, chatLogTypeFilter);
    } else if (activeTab === 'auditlogs') {
      void loadAuditLogs(auditEventFilter);
    }
  }, [
    activeTab,
    auditEventFilter,
    chatLogTypeFilter,
    currentRole,
    loadAuditLogs,
    loadChatLogConversations,
    loadReports,
    loadUsers,
    reportFilter,
  ]);

  const selectedChatConversation = useMemo(
    () =>
      chatLogConvs.find((c) => c.conversationId === selectedChatConvId) ?? null,
    [chatLogConvs, selectedChatConvId]
  );

  const bannedUsers = useMemo(
    () => users.filter((u) => Boolean(u.activeBanId)),
    [users]
  );

  // Strict UI role check
  if (currentRole !== 'admin') {
    return null;
  }

  const clearFeedback = () => {
    setFeedbackError(null);
    setFeedbackSuccess(null);
  };

  const openSanctionDialog = (
    kind: 'ban' | 'mute',
    user: { id: string; displayName: string; username: string }
  ) => {
    clearFeedback();
    setSanctionDialog({ kind, user });
    setSanctionPreset(kind === 'ban' ? null : 60);
    setCustomMinutes('30');
    setSanctionReason('');
  };

  const handleSubmitSanction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sanctionDialog || submittingSanction) return;

    const trimmedReason = sanctionReason.trim();
    if (!trimmedReason) {
      setFeedbackError('Lütfen bir işlem nedeni girin.');
      return;
    }

    let durationMinutes: number | null = null;
    if (sanctionPreset === 'custom') {
      const parsed = Number.parseInt(customMinutes, 10);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        setFeedbackError('Lütfen 0’dan büyük bir dakika değeri girin.');
        return;
      }
      durationMinutes = parsed;
    } else {
      durationMinutes = sanctionPreset;
    }

    setSubmittingSanction(true);
    clearFeedback();

    const res =
      sanctionDialog.kind === 'ban'
        ? await adminBanUser({
            userId: sanctionDialog.user.id,
            reason: trimmedReason,
            durationMinutes,
          })
        : await moderationMuteUser({
            userId: sanctionDialog.user.id,
            reason: trimmedReason,
            durationMinutes,
          });

    setSubmittingSanction(false);

    if (!res.ok) {
      setFeedbackError(res.error || 'İşlem tamamlanamadı.');
      return;
    }

    setFeedbackSuccess(
      sanctionDialog.kind === 'ban'
        ? `${sanctionDialog.user.displayName} banlandı.`
        : `${sanctionDialog.user.displayName} susturuldu.`
    );
    setSanctionDialog(null);
    await Promise.all([loadUsers(), onModerationMutated()]);
  };

  const handleUnban = async (user: StaffManagedUser) => {
    if (actionBusyKey) return;
    clearFeedback();
    setActionBusyKey(`unban-${user.id}`);
    const res = await adminUnbanUser(user.id);
    setActionBusyKey(null);
    if (!res.ok) {
      setFeedbackError(res.error || 'Ban kaldırılamadı.');
      return;
    }
    setFeedbackSuccess(`${user.displayName} kullanıcısının banı kaldırıldı.`);
    await Promise.all([loadUsers(), onModerationMutated()]);
  };

  const handleUnmute = async (user: StaffManagedUser) => {
    if (actionBusyKey) return;
    clearFeedback();
    setActionBusyKey(`unmute-${user.id}`);
    const res = await moderationUnmuteUser(user.id);
    setActionBusyKey(null);
    if (!res.ok) {
      setFeedbackError(res.error || 'Susturma kaldırılamadı.');
      return;
    }
    setFeedbackSuccess(`${user.displayName} kullanıcısının susturması kaldırıldı.`);
    await Promise.all([loadUsers(), onModerationMutated()]);
  };

  const handleToggleVerified = async (user: StaffManagedUser) => {
    if (actionBusyKey) return;
    clearFeedback();
    setActionBusyKey(`verify-${user.id}`);
    const nextVerified = !user.isVerified;
    const res = await adminSetUserVerified({
      userId: user.id,
      verified: nextVerified,
    });
    setActionBusyKey(null);
    if (!res.ok) {
      setFeedbackError(res.error || 'Mavi tik güncellenemedi.');
      return;
    }
    setFeedbackSuccess(
      nextVerified
        ? `${user.displayName} hesabına Mavi Tik verildi.`
        : `${user.displayName} hesabından Mavi Tik kaldırıldı.`
    );
    await Promise.all([loadUsers(), onModerationMutated()]);
  };

  const handleToggleModeratorRole = async (user: StaffManagedUser) => {
    if (actionBusyKey || user.role === 'admin') return;
    clearFeedback();
    const nextRole: 'user' | 'moderator' =
      user.role === 'moderator' ? 'user' : 'moderator';
    setActionBusyKey(`role-${user.id}`);
    const res = await adminSetUserRole({
      userId: user.id,
      role: nextRole,
    });
    setActionBusyKey(null);
    if (!res.ok) {
      setFeedbackError(res.error || 'Rol güncellenemedi.');
      return;
    }
    setFeedbackSuccess(
      nextRole === 'moderator'
        ? `${user.displayName} Moderatör olarak atandı.`
        : `${user.displayName} kullanıcısının Moderatör yetkisi alındı.`
    );
    await Promise.all([loadUsers(), onModerationMutated()]);
  };

  const handlePickBadgePng = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    clearFeedback();
    const validation = validatePngBadgeFile(file);
    if (!validation.valid) {
      setFeedbackError(validation.error || 'Geçersiz PNG dosyası.');
      return;
    }

    const previewUrl = URL.createObjectURL(file);
    setPendingBadgeFile(file);
    setPendingBadgePreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return previewUrl;
    });
  };

  const handleSaveBadgePng = async () => {
    if (!pendingBadgeFile || uploadingBadge) return;
    clearFeedback();
    setUploadingBadge(true);
    const res = await adminUploadVerifiedBadgePng({
      file: pendingBadgeFile,
      previousBadgeUrl: verifiedBadgeUrl,
    });
    setUploadingBadge(false);
    if (res.error || !res.badgeUrl) {
      setFeedbackError(res.error || 'Mavi tik PNG kaydedilemedi.');
      return;
    }
    clearPendingBadge();
    setFeedbackSuccess('Özel Mavi Tik PNG görseli kaydedildi ve tüm uygulamada güncellendi.');
    await onModerationMutated();
  };

  const handleResetBadgePng = async () => {
    if (!verifiedBadgeUrl || uploadingBadge) return;
    clearFeedback();
    setUploadingBadge(true);
    const res = await adminClearVerifiedBadgePng(verifiedBadgeUrl);
    setUploadingBadge(false);
    if (!res.ok) {
      setFeedbackError(res.error || 'Varsayılan rozete dönülemedi.');
      return;
    }
    clearPendingBadge();
    setFeedbackSuccess('Varsayılan Mavi Tik simgesine geri dönüldü.');
    await onModerationMutated();
  };

  const handleReviewReportSubmit = async (
    nextStatus: ModerationReportStatus
  ) => {
    if (!reviewingReport || savingReview) return;
    clearFeedback();
    setSavingReview(true);
    const res = await reviewModerationReport({
      reportId: reviewingReport.id,
      status: nextStatus,
      reviewNote: reviewNoteInput,
    });
    setSavingReview(false);
    if (!res.ok) {
      setFeedbackError(res.error || 'Şikâyet güncellenemedi.');
      return;
    }
    setReviewingReport(null);
    setReviewNoteInput('');
    setFeedbackSuccess('Şikâyet inceleme durumu güncellendi.');
    await loadReports(reportFilter);
  };

  const isAdmin = currentRole === 'admin';
  const tabs: Array<{
    id: AdminTab;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    ...(isAdmin
      ? [
          { id: 'users' as AdminTab, label: 'Kullanıcılar', icon: <Users className="w-4 h-4" /> },
          {
            id: 'banned' as AdminTab,
            label: 'Banlı Kullanıcılar',
            icon: <Ban className="w-4 h-4" />,
            badge: bannedUsers.length > 0 ? bannedUsers.length : undefined,
          },
          { id: 'reports' as AdminTab, label: 'Şikâyetler', icon: <Flag className="w-4 h-4" /> },
          {
            id: 'chatlogs' as AdminTab,
            label: 'Sohbet Logları',
            icon: <MessageSquareText className="w-4 h-4" />,
          },
          {
            id: 'auditlogs' as AdminTab,
            label: 'Denetim Kayıtları',
            icon: <ClipboardList className="w-4 h-4" />,
          },
          {
            id: 'settings' as AdminTab,
            label: 'Mavi Tik & Ayarlar',
            icon: <BadgeCheck className="w-4 h-4" />,
          },
        ]
      : []),
    ...(isTalkoAiFounder
      ? [
          {
            id: 'talko-ai' as AdminTab,
            label: 'Talko Spark Görünümü',
            icon: <Bot className="w-4 h-4" />,
          },
        ]
      : []),
  ];

  return (
    <div className="h-dvh w-full flex flex-col bg-slate-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100 overflow-hidden">
      {/* Top Header */}
      <header className="h-14 shrink-0 px-4 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-3 py-1.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 text-xs font-semibold text-gray-700 dark:text-gray-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Sohbete Dön</span>
          </button>

          <div className="flex items-center gap-2 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-[#0066FF]/10 text-[#0066FF] dark:text-blue-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h1 className="font-display text-sm sm:text-base font-bold text-gray-900 dark:text-white truncate">
                {isAdmin ? 'Yönetici Paneli' : 'Talko Spark Görünümü'}
              </h1>
              <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate hidden sm:block">
                {isAdmin
                  ? 'Tam yetkili sistem, rozet, moderatör atama ve güvenlik yönetimi'
                  : 'Kurucu yetkisiyle küresel Talko Spark profil fotoğrafı yönetimi'}
              </p>
            </div>
          </div>
        </div>

        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0066FF] text-white text-[11px] font-semibold shrink-0">
          {isAdmin ? <Shield className="w-3 h-3" /> : <Bot className="w-3 h-3" />}
          <span>{isAdmin ? 'Admin' : 'Kurucu'}</span>
        </span>
      </header>

      {/* Navigation Tabs */}
      <nav
        aria-label="Yönetici paneli sekmeleri"
        className="shrink-0 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 px-3 sm:px-4 overflow-x-auto"
      >
        <div className="flex items-center gap-1.5 py-2 min-w-max">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  clearFeedback();
                  setActiveTab(tab.id);
                }}
                className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#0066FF] text-white shadow-2xs'
                    : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
                {tab.badge !== undefined && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Main Content */}
      <main className="flex-1 min-h-0 overflow-y-auto talko-scroll p-4 sm:p-6">
        <div
          className={`mx-auto space-y-4 ${
            activeTab === 'chatlogs' ? 'max-w-6xl' : 'max-w-5xl'
          }`}
        >
          {feedbackError && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-3 flex items-start justify-between gap-2 text-xs text-red-700 dark:text-red-300"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{feedbackError}</span>
              </div>
              <button
                type="button"
                onClick={() => setFeedbackError(null)}
                className="cursor-pointer text-red-500 hover:text-red-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {feedbackSuccess && (
            <div
              role="status"
              className="rounded-xl border border-blue-200 dark:border-blue-900/50 bg-blue-50 dark:bg-blue-950/30 p-3 flex items-start justify-between gap-2 text-xs text-[#0066FF] dark:text-blue-300"
            >
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{feedbackSuccess}</span>
              </div>
              <button
                type="button"
                onClick={() => setFeedbackSuccess(null)}
                className="cursor-pointer text-blue-500 hover:text-blue-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* TAB 1: USERS */}
          {activeTab === 'users' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 justify-between">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void loadUsers(userSearch);
                  }}
                  className="relative flex items-center flex-1 max-w-md gap-2"
                >
                  <div className="relative flex-1 flex items-center">
                    <Search className="w-4 h-4 text-gray-400 absolute left-3 pointer-events-none" />
                    <input
                      type="search"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Ad, kullanıcı adı veya e-posta ara..."
                      className="w-full h-10 pl-9 pr-3 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 text-xs text-gray-900 dark:text-white focus:ring-2 focus:ring-[#0066FF] outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="min-h-[40px] px-3.5 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-semibold cursor-pointer"
                  >
                    Ara
                  </button>
                </form>

                <button
                  type="button"
                  onClick={() => void loadUsers(userSearch)}
                  disabled={usersLoading}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${usersLoading ? 'animate-spin' : ''}`} />
                  <span>Yenile ({users.length})</span>
                </button>
              </div>

              {usersError && (
                <div className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300">
                  {usersError}
                </div>
              )}

              {usersLoading && users.length === 0 ? (
                <div className="py-12 flex items-center justify-center gap-2 text-xs text-gray-500">
                  <Loader2 className="w-4 h-4 animate-spin text-[#0066FF]" />
                  <span>Kullanıcılar yükleniyor...</span>
                </div>
              ) : users.length === 0 ? (
                <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-8 text-center text-xs text-gray-500">
                  Eşleşen kullanıcı bulunamadı.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {users.map((u) => {
                    const isSelf = u.id === currentUserId;
                    const isTargetProtected = u.role === 'admin' || u.isOfficial;
                    const isBanned = Boolean(u.activeBanId);
                    const isMuted = Boolean(u.activeMuteId);

                    return (
                      <div
                        key={u.id}
                        className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="w-11 h-11 rounded-full bg-blue-100 dark:bg-blue-900/30 text-[#0066FF] dark:text-blue-400 flex items-center justify-center shrink-0 overflow-hidden">
                            <UserAvatar
                              src={u.avatarUrl}
                              alt={u.displayName}
                              iconClassName="w-5 h-5"
                            />
                          </div>

                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-sm text-gray-900 dark:text-white">
                                {u.displayName}
                              </span>
                              {u.isOfficial ? (
                                <OfficialBadge isOfficial size="sm" />
                              ) : (
                                <VerifiedBadge
                                  isVerified={u.isVerified}
                                  badgeUrl={verifiedBadgeUrl}
                                  size="sm"
                                />
                              )}
                              {u.isOfficial && (
                                <span className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-[#0066FF] dark:text-blue-300 text-[10px] font-bold">
                                  Resmî Hesap
                                </span>
                              )}
                              {u.role === 'admin' && (
                                <span className="px-2 py-0.5 rounded-md bg-blue-100 dark:bg-blue-900/50 text-[#0066FF] dark:text-blue-300 text-[10px] font-bold">
                                  Yönetici
                                </span>
                              )}
                              {u.role === 'moderator' && (
                                <span className="px-2 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold">
                                  Moderatör
                                </span>
                              )}
                              {isBanned && (
                                <span className="px-2 py-0.5 rounded-md bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 text-[10px] font-bold">
                                  Banlı
                                </span>
                              )}
                              {isMuted && (
                                <span className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                                  Susturulmuş
                                </span>
                              )}
                            </div>

                            <p className="text-xs text-gray-500 dark:text-gray-400 break-words">
                              @{u.username}
                              {u.email ? ` • ${u.email}` : ''}
                            </p>

                            {isMuted && (
                              <p className="text-[11px] text-amber-700 dark:text-amber-300">
                                Susturma:{' '}
                                {u.muteIsPermanent
                                  ? 'Süresiz'
                                  : `Bitiş: ${formatModerationDateTime(u.muteExpiresAt)}`}{' '}
                                {u.muteReason ? `— ${u.muteReason}` : ''}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {/* Blue tick toggle */}
                          {!u.isOfficial && (
                            <button
                              type="button"
                              disabled={Boolean(actionBusyKey)}
                              onClick={() => void handleToggleVerified(u)}
                              className={`min-h-[34px] px-2.5 py-1 rounded-xl border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                                u.isVerified
                                  ? 'border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-[#0066FF] dark:text-blue-300'
                                  : 'border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700'
                              }`}
                            >
                              <BadgeCheck className="w-3.5 h-3.5" />
                              <span>
                                {u.isVerified ? 'Mavi Tik Kaldır' : 'Mavi Tik Ver'}
                              </span>
                            </button>
                          )}

                          {!isSelf && !isTargetProtected && (
                            <>
                              {/* Moderator Assign / Revoke */}
                              <button
                                type="button"
                                disabled={Boolean(actionBusyKey)}
                                onClick={() => void handleToggleModeratorRole(u)}
                                className={`min-h-[34px] px-2.5 py-1 rounded-xl border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                                  u.role === 'moderator'
                                    ? 'border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300'
                                    : 'border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700'
                                }`}
                              >
                                {u.role === 'moderator' ? (
                                  <ShieldOff className="w-3.5 h-3.5" />
                                ) : (
                                  <Shield className="w-3.5 h-3.5" />
                                )}
                                <span>
                                  {u.role === 'moderator'
                                    ? 'Moderatörlüğü Al'
                                    : 'Moderatör Yap'}
                                </span>
                              </button>

                              {/* Mute / Unmute */}
                              {isMuted ? (
                                <button
                                  type="button"
                                  disabled={Boolean(actionBusyKey)}
                                  onClick={() => void handleUnmute(u)}
                                  className="min-h-[34px] px-2.5 py-1 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  <Volume2 className="w-3.5 h-3.5" />
                                  <span>Susturmayı Kaldır</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={Boolean(actionBusyKey)}
                                  onClick={() =>
                                    openSanctionDialog('mute', {
                                      id: u.id,
                                      displayName: u.displayName,
                                      username: u.username,
                                    })
                                  }
                                  className="min-h-[34px] px-2.5 py-1 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/25 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  <VolumeX className="w-3.5 h-3.5" />
                                  <span>Sustur</span>
                                </button>
                              )}

                              {/* Ban / Unban */}
                              {isBanned ? (
                                <button
                                  type="button"
                                  disabled={Boolean(actionBusyKey)}
                                  onClick={() => void handleUnban(u)}
                                  className="min-h-[34px] px-2.5 py-1 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  <span>Banı Kaldır</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={Boolean(actionBusyKey)}
                                  onClick={() =>
                                    openSanctionDialog('ban', {
                                      id: u.id,
                                      displayName: u.displayName,
                                      username: u.username,
                                    })
                                  }
                                  className="min-h-[34px] px-2.5 py-1 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50/70 dark:bg-red-950/25 text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-950/50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  <Ban className="w-3.5 h-3.5" />
                                  <span>Banla</span>
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: BANNED USERS */}
          {activeTab === 'banned' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-bold text-gray-900 dark:text-white">
                    Banlı Kullanıcılar
                  </h2>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    Aktif ban kayıtları, nedenleri, ban tarihi, işlemi yapan yönetici ve süresi
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void loadUsers('')}
                  disabled={usersLoading}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${usersLoading ? 'animate-spin' : ''}`} />
                  <span>Yenile</span>
                </button>
              </div>

              {usersLoading && users.length === 0 ? (
                <div className="py-12 flex items-center justify-center gap-2 text-xs text-gray-500">
                  <Loader2 className="w-4 h-4 animate-spin text-[#0066FF]" />
                  <span>Banlı kullanıcılar yükleniyor...</span>
                </div>
              ) : bannedUsers.length === 0 ? (
                <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-8 text-center space-y-2">
                  <Ban className="w-7 h-7 text-gray-400 mx-auto" />
                  <p className="text-sm font-semibold text-gray-800 dark:text-gray-200">
                    Şu anda banlı kullanıcı bulunmuyor
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {bannedUsers.map((u) => {
                    const durationMinutes =
                      u.banCreatedAt && u.banExpiresAt
                        ? Math.max(
                            1,
                            Math.round(
                              (new Date(u.banExpiresAt).getTime() -
                                new Date(u.banCreatedAt).getTime()) /
                                60000
                            )
                          )
                        : null;
                    const durationText = formatModerationDuration(
                      durationMinutes,
                      u.banIsPermanent
                    );

                    return (
                      <div
                        key={u.id}
                        className="rounded-2xl border border-red-200/80 dark:border-red-900/50 bg-white dark:bg-gray-900 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-sm text-gray-900 dark:text-white">
                              {u.displayName}
                            </span>
                            <span className="text-xs text-gray-500">@{u.username}</span>
                            {u.email && (
                              <span className="text-xs text-gray-400">({u.email})</span>
                            )}
                            <span className="px-2 py-0.5 rounded-md bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 text-[10px] font-bold">
                              {durationText}
                            </span>
                          </div>

                          <p className="text-xs text-gray-800 dark:text-gray-200 break-words">
                            <span className="font-semibold">Neden:</span>{' '}
                            {u.banReason || 'Belirtilmedi'}
                          </p>

                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-gray-500 dark:text-gray-400">
                            <span>
                              Banlayan: <strong>{u.bannedByName || 'Yönetici'}</strong>
                            </span>
                            <span>
                              Tarih: <strong>{formatModerationDateTime(u.banCreatedAt)}</strong>
                            </span>
                            {!u.banIsPermanent && u.banExpiresAt && (
                              <span>
                                Bitiş: <strong>{formatModerationDateTime(u.banExpiresAt)}</strong>
                              </span>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={Boolean(actionBusyKey)}
                          onClick={() => void handleUnban(u)}
                          className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Banı Kaldır</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: REPORTS */}
          {activeTab === 'reports' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['all', 'pending', 'reviewed', 'dismissed'] as const).map((statusKey) => (
                    <button
                      key={statusKey}
                      type="button"
                      onClick={() => setReportFilter(statusKey)}
                      className={`min-h-[34px] px-3 py-1 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                        reportFilter === statusKey
                          ? 'bg-[#0066FF] text-white'
                          : 'bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 text-gray-700 dark:text-gray-300'
                      }`}
                    >
                      {statusKey === 'all' ? 'Tümü' : REPORT_STATUS_LABELS[statusKey]}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => void loadReports(reportFilter)}
                  disabled={reportsLoading}
                  className="min-h-[34px] px-3 py-1 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${reportsLoading ? 'animate-spin' : ''}`} />
                  <span>Yenile</span>
                </button>
              </div>

              {reportsError && (
                <div className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300">
                  {reportsError}
                </div>
              )}

              {reportsLoading && reports.length === 0 ? (
                <div className="py-12 flex items-center justify-center gap-2 text-xs text-gray-500">
                  <Loader2 className="w-4 h-4 animate-spin text-[#0066FF]" />
                  <span>Şikâyetler yükleniyor...</span>
                </div>
              ) : reports.length === 0 ? (
                <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-8 text-center text-xs text-gray-500">
                  Bu filtreye uygun inceleme talebi bulunmuyor.
                </div>
              ) : (
                <div className="space-y-3">
                  {reports.map((rep) => (
                    <div
                      key={rep.id}
                      className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                              rep.status === 'pending'
                                ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                                : rep.status === 'reviewed'
                                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300'
                            }`}
                          >
                            {REPORT_STATUS_LABELS[rep.status]}
                          </span>
                          <span className="font-semibold text-gray-900 dark:text-white">
                            Bildirilen: {rep.reportedName} (@{rep.reportedUsername})
                          </span>
                          <span className="text-gray-400">•</span>
                          <span className="text-gray-500">
                            Bildiren: {rep.reporterName} (@{rep.reporterUsername})
                          </span>
                        </div>
                        <span className="text-[11px] text-gray-400 tabular-nums">
                          {formatModerationDateTime(rep.createdAt)}
                        </span>
                      </div>

                      <div className="rounded-xl bg-gray-50 dark:bg-gray-800/60 border border-gray-100 dark:border-gray-800 p-3 text-xs space-y-1">
                        <p className="text-[11px] font-semibold text-gray-500 dark:text-gray-400">
                          {rep.conversationTitle}
                        </p>
                        {rep.messageDeleted ? (
                          <p className="italic text-gray-500 dark:text-gray-400">
                            Bu mesaj silindi
                          </p>
                        ) : (
                          <p className="text-gray-800 dark:text-gray-200 break-words">
                            {rep.messageExcerpt || 'Mesaj içeriği yok'}
                          </p>
                        )}
                      </div>

                      <p className="text-xs text-gray-700 dark:text-gray-300">
                        <strong>Bildirim Nedeni:</strong> {rep.reason}
                      </p>

                      {rep.reviewNote && (
                        <p className="text-xs text-[#0066FF] dark:text-blue-300">
                          <strong>İnceleme Notu ({rep.reviewedByName || 'Yetkili'}):</strong>{' '}
                          {rep.reviewNote}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setReviewingReport(rep);
                            setReviewNoteInput(rep.reviewNote ?? '');
                          }}
                          className="min-h-[34px] px-3 py-1 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-semibold cursor-pointer"
                        >
                          İncele / Durum Güncelle
                        </button>

                        {rep.reportedUserId !== currentUserId && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                openSanctionDialog('mute', {
                                  id: rep.reportedUserId,
                                  displayName: rep.reportedName,
                                  username: rep.reportedUsername,
                                })
                              }
                              className="min-h-[34px] px-3 py-1 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/25 text-amber-800 dark:text-amber-300 text-xs font-semibold cursor-pointer"
                            >
                              Kullanıcıyı Sustur
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                openSanctionDialog('ban', {
                                  id: rep.reportedUserId,
                                  displayName: rep.reportedName,
                                  username: rep.reportedUsername,
                                })
                              }
                              className="min-h-[34px] px-3 py-1 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50/70 dark:bg-red-950/25 text-red-600 dark:text-red-400 text-xs font-semibold cursor-pointer"
                            >
                              Kullanıcıyı Banla
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: GROUPED CHAT LOGS */}
          {activeTab === 'chatlogs' && (
            <div className="space-y-4">
              {/* Search + Type Filters + Refresh */}
              <div className="flex flex-col lg:flex-row lg:items-center gap-2.5 justify-between">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void loadChatLogConversations(chatLogSearch, chatLogTypeFilter);
                  }}
                  className="relative flex items-center flex-1 max-w-md gap-2"
                >
                  <div className="relative flex-1 flex items-center">
                    <Search className="w-4 h-4 text-gray-400 absolute left-3 pointer-events-none" />
                    <input
                      type="search"
                      value={chatLogSearch}
                      onChange={(e) => setChatLogSearch(e.target.value)}
                      placeholder="Kullanıcı adı, ad veya grup adı ara..."
                      className="w-full h-10 pl-9 pr-3 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 text-xs text-gray-900 dark:text-white focus:ring-2 focus:ring-[#0066FF] outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="min-h-[40px] px-3.5 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-semibold cursor-pointer"
                  >
                    Ara
                  </button>
                </form>

                <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2">
                  <div
                    role="group"
                    aria-label="Sohbet türü filtresi"
                    className="inline-flex items-center p-1 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 gap-1"
                  >
                    {(
                      [
                        { id: 'all', label: 'Tümü' },
                        { id: 'dm', label: 'DM' },
                        { id: 'group', label: 'Grup' },
                      ] as const
                    ).map((opt) => {
                      const active = chatLogTypeFilter === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setChatLogTypeFilter(opt.id)}
                          className={`min-h-[30px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#0066FF] text-white'
                              : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleRefreshChatLogs()}
                    disabled={chatLogConvsLoading || chatMessagesLoading}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${
                        chatLogConvsLoading || chatMessagesLoading
                          ? 'animate-spin'
                          : ''
                      }`}
                    />
                    <span>Yenile ({chatLogConvs.length})</span>
                  </button>
                </div>
              </div>

              {chatLogConvsError && (
                <div className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300">
                  {chatLogConvsError}
                </div>
              )}

              {/* Master-Detail Split Layout */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                {/* Conversation List Pane */}
                <section
                  aria-label="Sohbet listesi"
                  className={`lg:col-span-5 rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 overflow-hidden ${
                    selectedChatConversation ? 'hidden lg:block' : 'block'
                  }`}
                >
                  <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between gap-2 bg-gray-50/70 dark:bg-gray-900/80">
                    <div className="flex items-center gap-2">
                      <MessageSquareText className="w-4 h-4 text-[#0066FF]" />
                      <h2 className="text-xs font-bold text-gray-900 dark:text-white uppercase tracking-wide">
                        Konuşmalar
                      </h2>
                    </div>
                    <span className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 tabular-nums">
                      {chatLogConvs.length} sohbet
                    </span>
                  </div>

                  {chatLogConvsLoading && chatLogConvs.length === 0 ? (
                    <div className="py-12 px-4 flex items-center justify-center gap-2 text-xs text-gray-500">
                      <Loader2 className="w-4 h-4 animate-spin text-[#0066FF]" />
                      <span>Konuşmalar yükleniyor...</span>
                    </div>
                  ) : chatLogConvs.length === 0 ? (
                    <div className="p-8 text-center text-xs text-gray-500 dark:text-gray-400">
                      Kriterlere uygun sohbet kaydı bulunamadı.
                    </div>
                  ) : (
                    <div className="divide-y divide-gray-100 dark:divide-gray-800/80 max-h-[68vh] overflow-y-auto talko-scroll">
                      {chatLogConvs.map((conv) => {
                        const isSelected =
                          conv.conversationId === selectedChatConvId;
                        const firstParticipant = conv.participants[0] ?? null;
                        const secondParticipant = conv.participants[1] ?? null;
                        const groupTitle = conv.title?.trim() || 'Grup Sohbeti';
                        const memberPreviewNames = conv.participants
                          .slice(0, 4)
                          .map((p) => p.displayName)
                          .join(', ');
                        const extraMembers = Math.max(
                          0,
                          conv.memberCount - Math.min(4, conv.participants.length)
                        );

                        return (
                          <button
                            key={conv.conversationId}
                            type="button"
                            onClick={() =>
                              handleSelectChatConversation(conv.conversationId)
                            }
                            className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer flex items-start gap-3 ${
                              isSelected
                                ? 'bg-blue-50/90 dark:bg-blue-950/35'
                                : 'hover:bg-gray-50 dark:hover:bg-gray-800/50'
                            }`}
                          >
                            {/* Avatar(s) */}
                            {conv.isGroup ? (
                              <div className="w-11 h-11 rounded-full bg-blue-100 dark:bg-blue-900/30 text-[#0066FF] dark:text-blue-400 flex items-center justify-center shrink-0 overflow-hidden">
                                <UserAvatar
                                  src={conv.avatarUrl}
                                  alt={groupTitle}
                                  isGroup
                                  iconClassName="w-5 h-5"
                                />
                              </div>
                            ) : (
                              <div className="flex items-center -space-x-3 shrink-0 pt-0.5">
                                <div className="w-9 h-9 rounded-full bg-blue-100 dark:bg-blue-900/30 text-[#0066FF] dark:text-blue-400 flex items-center justify-center overflow-hidden ring-2 ring-white dark:ring-gray-900">
                                  <UserAvatar
                                    src={firstParticipant?.avatarUrl}
                                    alt={
                                      firstParticipant?.displayName ??
                                      'Kullanıcı 1'
                                    }
                                    iconClassName="w-4 h-4"
                                  />
                                </div>
                                <div className="w-9 h-9 rounded-full bg-slate-200 dark:bg-gray-800 text-gray-600 dark:text-gray-300 flex items-center justify-center overflow-hidden ring-2 ring-white dark:ring-gray-900">
                                  <UserAvatar
                                    src={secondParticipant?.avatarUrl}
                                    alt={
                                      secondParticipant?.displayName ??
                                      'Kullanıcı 2'
                                    }
                                    iconClassName="w-4 h-4"
                                  />
                                </div>
                              </div>
                            )}

                            {/* Conversation Meta */}
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  {conv.isGroup ? (
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="font-semibold text-xs text-gray-900 dark:text-white truncate">
                                        {groupTitle}
                                      </span>
                                      <span className="px-1.5 py-0.5 rounded-md bg-blue-100 dark:bg-blue-900/50 text-[#0066FF] dark:text-blue-300 text-[10px] font-bold shrink-0">
                                        Grup • {conv.memberCount} üye
                                      </span>
                                    </div>
                                  ) : (
                                    <div className="flex flex-wrap items-center gap-1 text-xs font-semibold text-gray-900 dark:text-white">
                                      <span className="inline-flex items-center gap-1">
                                        <span>
                                          {firstParticipant?.displayName ??
                                            'Kullanıcı'}
                                        </span>
                                        {firstParticipant?.isVerified && (
                                          <VerifiedBadge
                                            isVerified
                                            badgeUrl={verifiedBadgeUrl}
                                            size="xs"
                                          />
                                        )}
                                        {firstParticipant?.username && (
                                          <span className="font-normal text-gray-500 dark:text-gray-400">
                                            (@{firstParticipant.username})
                                          </span>
                                        )}
                                      </span>
                                      <ArrowLeftRight className="w-3 h-3 text-gray-400 shrink-0 mx-0.5" />
                                      <span className="inline-flex items-center gap-1">
                                        <span>
                                          {secondParticipant?.displayName ??
                                            'Kullanıcı'}
                                        </span>
                                        {secondParticipant?.isVerified && (
                                          <VerifiedBadge
                                            isVerified
                                            badgeUrl={verifiedBadgeUrl}
                                            size="xs"
                                          />
                                        )}
                                        {secondParticipant?.username && (
                                          <span className="font-normal text-gray-500 dark:text-gray-400">
                                            (@{secondParticipant.username})
                                          </span>
                                        )}
                                      </span>
                                      {isSparkDmLogConversationId(conv.conversationId) && (
                                        <span className="px-1.5 py-0.5 rounded-md bg-sky-100 dark:bg-sky-900/50 text-sky-700 dark:text-sky-300 text-[10px] font-bold shrink-0">
                                          Spark DM
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>

                                <ChevronRight className="w-4 h-4 text-gray-400 shrink-0 mt-0.5" />
                              </div>

                              {conv.isGroup && conv.participants.length > 0 && (
                                <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                                  Üyeler: {memberPreviewNames}
                                  {extraMembers > 0
                                    ? ` (+${extraMembers} kişi)`
                                    : ''}
                                </p>
                              )}

                              <p className="text-xs text-gray-600 dark:text-gray-300 truncate">
                                {conv.lastMessageText ? (
                                  <>
                                    {conv.isGroup &&
                                      conv.lastMessageSenderName && (
                                        <span className="font-medium text-gray-700 dark:text-gray-200">
                                          {conv.lastMessageSenderName}:{' '}
                                        </span>
                                      )}
                                    <span
                                      className={
                                        conv.lastMessageText ===
                                        'Bu mesaj silindi'
                                          ? 'italic text-gray-400'
                                          : ''
                                      }
                                    >
                                      {conv.lastMessageText}
                                    </span>
                                  </>
                                ) : (
                                  <span className="italic text-gray-400">
                                    Henüz mesaj yok
                                  </span>
                                )}
                              </p>

                              <div className="flex items-center justify-between gap-2 text-[11px] text-gray-400 pt-0.5">
                                <span className="tabular-nums truncate">
                                  {conv.lastMessageAt
                                    ? formatModerationDateTime(
                                        conv.lastMessageAt
                                      )
                                    : formatModerationDateTime(conv.createdAt)}
                                </span>
                                <span className="px-1.5 py-0.5 rounded-md bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 text-[10px] font-semibold tabular-nums shrink-0">
                                  {conv.messageCount} mesaj
                                </span>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* Conversation Detail / Message History Pane */}
                <section
                  aria-label="Seçili sohbet mesaj geçmişi"
                  className={`lg:col-span-7 rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 overflow-hidden ${
                    selectedChatConversation ? 'block' : 'hidden lg:block'
                  }`}
                >
                  {!selectedChatConversation ? (
                    <div className="p-10 min-h-[360px] flex flex-col items-center justify-center text-center gap-2.5 text-gray-500 dark:text-gray-400">
                      <span className="w-11 h-11 rounded-2xl bg-blue-50 dark:bg-blue-950/40 text-[#0066FF] dark:text-blue-400 flex items-center justify-center">
                        <MessageSquareText className="w-5 h-5" />
                      </span>
                      <p className="text-sm font-semibold text-gray-800 dark:text-gray-200">
                        Sohbet Detayı
                      </p>
                      <p className="text-xs max-w-xs">
                        Tüm mesaj geçmişini ve katılımcı bilgilerini görüntülemek
                        için sol listeden bir DM veya grup sohbeti seçin.
                      </p>
                    </div>
                  ) : (
                    <div className="flex flex-col">
                      {/* Detail Header */}
                      <div className="px-4 py-3.5 border-b border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-900/90 space-y-2.5">
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="flex items-center gap-3 min-w-0">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedChatConvId(null);
                                setChatMessages([]);
                                setChatMessagesError(null);
                              }}
                              aria-label="Sohbet listesine dön"
                              className="lg:hidden min-h-[36px] px-2.5 py-1.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                            >
                              <ArrowLeft className="w-3.5 h-3.5" />
                              <span>Liste</span>
                            </button>

                            {selectedChatConversation.isGroup ? (
                              <div className="w-10 h-10 rounded-full bg-blue-100 dark:bg-blue-900/30 text-[#0066FF] dark:text-blue-400 flex items-center justify-center shrink-0 overflow-hidden">
                                <UserAvatar
                                  src={selectedChatConversation.avatarUrl}
                                  alt={
                                    selectedChatConversation.title ||
                                    'Grup Sohbeti'
                                  }
                                  isGroup
                                  iconClassName="w-5 h-5"
                                />
                              </div>
                            ) : (
                              <div className="flex items-center -space-x-2.5 shrink-0">
                                {selectedChatConversation.participants
                                  .slice(0, 2)
                                  .map((p) => (
                                    <div
                                      key={p.id}
                                      className="w-9 h-9 rounded-full bg-blue-100 dark:bg-blue-900/30 text-[#0066FF] dark:text-blue-400 flex items-center justify-center overflow-hidden ring-2 ring-white dark:ring-gray-900"
                                    >
                                      <UserAvatar
                                        src={p.avatarUrl}
                                        alt={p.displayName}
                                        iconClassName="w-4 h-4"
                                      />
                                    </div>
                                  ))}
                              </div>
                            )}

                            <div className="min-w-0">
                              {selectedChatConversation.isGroup ? (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <h3 className="font-display text-sm font-bold text-gray-900 dark:text-white truncate">
                                    {selectedChatConversation.title ||
                                      'Grup Sohbeti'}
                                  </h3>
                                  <span className="px-2 py-0.5 rounded-md bg-blue-100 dark:bg-blue-900/50 text-[#0066FF] dark:text-blue-300 text-[10px] font-bold">
                                    Grup •{' '}
                                    {selectedChatConversation.memberCount} üye
                                  </span>
                                </div>
                              ) : (
                                <div className="flex flex-wrap items-center gap-1 text-xs sm:text-sm font-bold text-gray-900 dark:text-white">
                                  {selectedChatConversation.participants.map(
                                    (p, idx) => (
                                      <React.Fragment key={p.id}>
                                        {idx > 0 && (
                                          <ArrowLeftRight className="w-3.5 h-3.5 text-gray-400 mx-0.5 shrink-0" />
                                        )}
                                        <span className="inline-flex items-center gap-1">
                                          <span>{p.displayName}</span>
                                          <VerifiedBadge
                                            isVerified={p.isVerified}
                                            badgeUrl={verifiedBadgeUrl}
                                            size="xs"
                                          />
                                          {p.username && (
                                            <span className="font-normal text-xs text-gray-500 dark:text-gray-400">
                                              (@{p.username})
                                            </span>
                                          )}
                                        </span>
                                      </React.Fragment>
                                    )
                                  )}
                                </div>
                              )}
                              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                                Toplam {selectedChatConversation.messageCount}{' '}
                                mesaj • Kronolojik geçmiş
                                {isSparkDmLogConversationId(
                                  selectedChatConversation.conversationId
                                )
                                  ? ' • Talko Spark DM'
                                  : ''}
                              </p>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              void loadChatLogMessages(
                                selectedChatConversation.conversationId
                              )
                            }
                            disabled={chatMessagesLoading}
                            className="min-h-[34px] px-2.5 py-1 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`w-3 h-3 ${
                                chatMessagesLoading ? 'animate-spin' : ''
                              }`}
                            />
                            <span className="hidden sm:inline">Yenile</span>
                          </button>
                        </div>

                        {/* Group Members List */}
                        {selectedChatConversation.isGroup &&
                          selectedChatConversation.participants.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              <span className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 mr-1 inline-flex items-center gap-1">
                                <Users className="w-3 h-3" />
                                <span>Üyeler:</span>
                              </span>
                              {selectedChatConversation.participants.map(
                                (member) => (
                                  <span
                                    key={member.id}
                                    className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-[11px] text-gray-700 dark:text-gray-200"
                                  >
                                    <span className="w-4 h-4 rounded-full bg-blue-100 dark:bg-blue-900/30 text-[#0066FF] dark:text-blue-400 flex items-center justify-center overflow-hidden shrink-0">
                                      <UserAvatar
                                        src={member.avatarUrl}
                                        alt={member.displayName}
                                        iconClassName="w-2.5 h-2.5"
                                      />
                                    </span>
                                    <span className="font-medium">
                                      {member.displayName}
                                    </span>
                                    <VerifiedBadge
                                      isVerified={member.isVerified}
                                      badgeUrl={verifiedBadgeUrl}
                                      size="xs"
                                    />
                                    {member.username && (
                                      <span className="text-gray-400">
                                        @{member.username}
                                      </span>
                                    )}
                                    {member.isGroupAdmin && (
                                      <span className="px-1 py-0.2 rounded bg-blue-50 dark:bg-blue-950/60 text-[#0066FF] dark:text-blue-300 text-[9px] font-bold">
                                        Grup Yöneticisi
                                      </span>
                                    )}
                                  </span>
                                )
                              )}
                            </div>
                          )}
                      </div>

                      {/* Messages Body */}
                      {chatMessagesError && (
                        <div className="m-4 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300">
                          {chatMessagesError}
                        </div>
                      )}

                      {chatMessagesLoading && chatMessages.length === 0 ? (
                        <div className="py-16 flex items-center justify-center gap-2 text-xs text-gray-500">
                          <Loader2 className="w-4 h-4 animate-spin text-[#0066FF]" />
                          <span>Mesaj geçmişi yükleniyor...</span>
                        </div>
                      ) : chatMessages.length === 0 ? (
                        <div className="p-10 text-center text-xs text-gray-500 dark:text-gray-400">
                          Bu konuşmada henüz mesaj bulunmuyor.
                        </div>
                      ) : (
                        <div className="divide-y divide-gray-100 dark:divide-gray-800/80 max-h-[60vh] overflow-y-auto talko-scroll p-4 space-y-3">
                          {chatMessages.map((msg) => {
                            const isDeleted = Boolean(msg.deletedAt);
                            const isEdited = Boolean(msg.editedAt) && !isDeleted;
                            const isImage =
                              !isDeleted &&
                              (msg.messageType === 'image' || msg.hasMedia);

                            return (
                              <article
                                key={msg.messageId}
                                className="pt-3 first:pt-0 flex items-start gap-3"
                              >
                                <div className="w-8 h-8 rounded-full bg-blue-100 dark:bg-blue-900/30 text-[#0066FF] dark:text-blue-400 flex items-center justify-center shrink-0 overflow-hidden mt-0.5">
                                  <UserAvatar
                                    src={msg.senderAvatarUrl}
                                    alt={msg.senderName}
                                    iconClassName="w-4 h-4"
                                  />
                                </div>

                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                      <span className="font-semibold text-gray-900 dark:text-white inline-flex items-center gap-1">
                                        <span>{msg.senderName}</span>
                                        <VerifiedBadge
                                          isVerified={msg.senderIsVerified}
                                          badgeUrl={verifiedBadgeUrl}
                                          size="xs"
                                        />
                                      </span>
                                      {msg.senderUsername && (
                                        <span className="text-gray-400 text-[11px]">
                                          @{msg.senderUsername}
                                        </span>
                                      )}
                                      {isEdited && (
                                        <span className="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400 text-[10px] font-medium">
                                          Düzenlendi
                                        </span>
                                      )}
                                    </div>
                                    <time
                                      dateTime={msg.createdAt}
                                      className="text-[11px] text-gray-400 tabular-nums shrink-0"
                                    >
                                      {formatModerationDateTime(msg.createdAt)}
                                    </time>
                                  </div>

                                  {isDeleted ? (
                                    <div className="rounded-xl bg-gray-50 dark:bg-gray-800/60 border border-dashed border-gray-200 dark:border-gray-700 px-3 py-2 text-xs italic text-gray-500 dark:text-gray-400">
                                      Bu mesaj silindi
                                      {msg.deletedByName
                                        ? ` • Silen: ${msg.deletedByName}`
                                        : ''}
                                      {msg.deletedAt
                                        ? ` • ${formatModerationDateTime(
                                            msg.deletedAt
                                          )}`
                                        : ''}
                                    </div>
                                  ) : (
                                    <div className="space-y-1.5 text-xs text-gray-800 dark:text-gray-200">
                                      {isImage && (
                                        <div className="space-y-1.5">
                                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/50 text-[#0066FF] dark:text-blue-300 text-[10px] font-semibold">
                                            <ImageIcon className="w-3 h-3" />
                                            <span>Fotoğraf</span>
                                          </span>
                                          {msg.mediaUrl ? (
                                            <div>
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setPreviewLogImage({
                                                    url: msg.mediaUrl!,
                                                    senderName: msg.senderName,
                                                  })
                                                }
                                                className="block rounded-xl overflow-hidden border border-gray-200 dark:border-gray-800 hover:opacity-95 transition-opacity cursor-pointer"
                                              >
                                                <img
                                                  src={msg.mediaUrl}
                                                  alt={`${msg.senderName} tarafından gönderilen fotoğraf`}
                                                  className="max-h-52 w-auto object-cover"
                                                />
                                              </button>
                                            </div>
                                          ) : isSparkDmLogConversationId(
                                              selectedChatConversation.conversationId
                                            ) ? (
                                            <p className="text-[11px] italic text-gray-400">
                                              Görsel eki (sunucuda saklanmıyor)
                                            </p>
                                          ) : null}
                                        </div>
                                      )}

                                      {msg.body ? (
                                        <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-relaxed">
                                          {msg.body}
                                        </p>
                                      ) : !isImage ? (
                                        <p className="italic text-gray-400">
                                          (Boş mesaj)
                                        </p>
                                      ) : null}
                                    </div>
                                  )}
                                </div>
                              </article>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </section>
              </div>
            </div>
          )}

          {/* TAB 5: AUDIT LOGS */}
          {activeTab === 'auditlogs' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <select
                  aria-label="Denetim olayı filtresi"
                  value={auditEventFilter}
                  onChange={(e) =>
                    setAuditEventFilter(e.target.value as AuditEventType | 'all')
                  }
                  className="h-10 px-3 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 text-xs text-gray-900 dark:text-white focus:ring-2 focus:ring-[#0066FF] outline-none"
                >
                  <option value="all">Tüm Olay Türleri</option>
                  {(Object.keys(AUDIT_EVENT_LABELS) as AuditEventType[]).map((key) => (
                    <option key={key} value={key}>
                      {AUDIT_EVENT_LABELS[key]}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => void loadAuditLogs(auditEventFilter)}
                  disabled={auditLogsLoading}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${auditLogsLoading ? 'animate-spin' : ''}`} />
                  <span>Yenile</span>
                </button>
              </div>

              {auditLogsError && (
                <div className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300">
                  {auditLogsError}
                </div>
              )}

              {auditLogsLoading && auditLogs.length === 0 ? (
                <div className="py-12 flex items-center justify-center gap-2 text-xs text-gray-500">
                  <Loader2 className="w-4 h-4 animate-spin text-[#0066FF]" />
                  <span>Denetim kayıtları yükleniyor...</span>
                </div>
              ) : auditLogs.length === 0 ? (
                <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-8 text-center text-xs text-gray-500">
                  Denetim kaydı bulunamadı.
                </div>
              ) : (
                <div className="space-y-2">
                  {auditLogs.map((entry) => {
                    const metaReason =
                      typeof entry.metadata.reason === 'string'
                        ? entry.metadata.reason
                        : null;
                    const metaFinalBody =
                      typeof entry.metadata.final_body === 'string'
                        ? entry.metadata.final_body
                        : null;
                    const metaPreview =
                      typeof entry.metadata.preview === 'string'
                        ? entry.metadata.preview
                        : null;
                    const isDeletedMsg = entry.metadata.deleted === true || entry.eventType === 'message_deleted';

                    return (
                      <div
                        key={entry.id}
                        className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-3.5 space-y-1"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/50 text-[#0066FF] dark:text-blue-300 text-[10px] font-bold inline-flex items-center gap-1">
                              <FileClock className="w-3 h-3" />
                              {AUDIT_EVENT_LABELS[entry.eventType] ?? entry.eventType}
                            </span>
                            <span className="font-semibold text-gray-900 dark:text-white">
                              {entry.actorName}
                              {entry.actorUsername ? ` (@${entry.actorUsername})` : ''}
                            </span>
                            {entry.targetName && (
                              <span className="text-gray-500 dark:text-gray-400">
                                → {entry.targetName}
                                {entry.targetUsername ? ` (@${entry.targetUsername})` : ''}
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-gray-400 tabular-nums">
                            {formatModerationDateTime(entry.createdAt)}
                          </span>
                        </div>

                        {metaReason && (
                          <p className="text-xs text-gray-700 dark:text-gray-300">
                            Neden: {metaReason}
                          </p>
                        )}
                        {entry.eventType === 'message_deleted' && (
                          <p className="text-xs italic text-gray-500 dark:text-gray-400">
                            Mesaj herkesten silindi (eski içerik gizlilik gereği saklanmaz).
                          </p>
                        )}
                        {!isDeletedMsg && metaFinalBody && (
                          <p className="text-xs text-gray-700 dark:text-gray-300 break-words">
                            Güncel içerik (Düzenlendi): {metaFinalBody}
                          </p>
                        )}
                        {!isDeletedMsg && !metaFinalBody && metaPreview && (
                          <p className="text-xs text-gray-700 dark:text-gray-300 break-words">
                            Mesaj: {metaPreview}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 6: BLUE TICK PNG SETTINGS & REAL PREVIEW BEFORE SAVING */}
          {activeTab === 'settings' && (
            <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-5 space-y-5">
              <div>
                <h2 className="font-display text-base font-bold text-gray-900 dark:text-white">
                  Mavi Tik PNG Görseli Yönetimi
                </h2>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  Doğrulanmış hesapların yanında görünecek Mavi Tik simgesi için PNG
                  dosyası yükleyebilirsiniz. Kaydetmeden önce gerçek boyutlarda canlı
                  önizlemesini görebilirsiniz.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Currently saved badge */}
                <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-800/40 p-4 space-y-3">
                  <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                    Şu An Aktif Rozet
                  </p>
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 flex items-center justify-center">
                      <VerifiedBadge
                        isVerified
                        badgeUrl={verifiedBadgeUrl}
                        size="lg"
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-gray-900 dark:text-white inline-flex items-center gap-1.5">
                        <span>Örnek Doğrulanmış Hesap</span>
                        <VerifiedBadge
                          isVerified
                          badgeUrl={verifiedBadgeUrl}
                          size="sm"
                        />
                      </p>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                        {verifiedBadgeUrl
                          ? 'Özel yüklenmiş PNG aktif'
                          : 'Talko varsayılan Mavi Tik simgesi aktif'}
                      </p>
                    </div>
                  </div>

                  {verifiedBadgeUrl && (
                    <button
                      type="button"
                      disabled={uploadingBadge}
                      onClick={() => void handleResetBadgePng()}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50/70 dark:bg-red-950/25 text-red-600 dark:text-red-400 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Özel PNG’yi Kaldır (Varsayılana Dön)</span>
                    </button>
                  )}
                </div>

                {/* Upload + Live Pre-Save Preview */}
                <div className="rounded-xl border border-blue-200/80 dark:border-blue-900/50 bg-blue-50/40 dark:bg-blue-950/20 p-4 space-y-3">
                  <p className="text-xs font-semibold text-[#0066FF] dark:text-blue-300 uppercase tracking-wider">
                    Yeni PNG Seç & Kaydetmeden Önizle
                  </p>

                  <input
                    ref={badgeInputRef}
                    type="file"
                    accept=".png,image/png"
                    onChange={handlePickBadgePng}
                    className="hidden"
                    aria-label="Mavi tik PNG dosyası seç"
                  />

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={uploadingBadge}
                      onClick={() => badgeInputRef.current?.click()}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800 text-xs font-semibold text-gray-800 dark:text-gray-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <ImagePlus className="w-4 h-4 text-[#0066FF]" />
                      <span>PNG Dosyası Seç</span>
                    </button>
                    <span className="text-[11px] text-gray-500 dark:text-gray-400">
                      Yalnızca .png • Maks. {MAX_BADGE_PNG_SIZE_LABEL}
                    </span>
                  </div>

                  {pendingBadgePreviewUrl && pendingBadgeFile && (
                    <div className="rounded-xl bg-white dark:bg-gray-900 border border-blue-200 dark:border-blue-800 p-3.5 space-y-3">
                      <p className="text-[11px] font-semibold text-gray-600 dark:text-gray-300">
                        Kaydetmeden Önce Gerçek Önizleme ({pendingBadgeFile.name}):
                      </p>

                      <div className="flex flex-wrap items-center gap-4">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-gray-400">Sohbet:</span>
                          <span className="text-sm font-semibold text-gray-900 dark:text-white inline-flex items-center gap-1">
                            Talko Kullanıcısı
                            <img
                              src={pendingBadgePreviewUrl}
                              alt="Sohbet rozet önizlemesi"
                              className="w-4 h-4 object-contain"
                            />
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-gray-400">Profil:</span>
                          <span className="text-base font-bold text-gray-900 dark:text-white inline-flex items-center gap-1.5">
                            Talko Kullanıcısı
                            <img
                              src={pendingBadgePreviewUrl}
                              alt="Profil rozet önizlemesi"
                              className="w-5 h-5 object-contain"
                            />
                          </span>
                        </div>

                        <div className="w-12 h-12 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 flex items-center justify-center">
                          <img
                            src={pendingBadgePreviewUrl}
                            alt="Büyük rozet önizlemesi"
                            className="w-9 h-9 object-contain"
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          disabled={uploadingBadge}
                          onClick={clearPendingBadge}
                          className="min-h-[36px] px-3 py-1.5 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-semibold text-gray-700 dark:text-gray-200 cursor-pointer"
                        >
                          İptal
                        </button>
                        <button
                          type="button"
                          disabled={uploadingBadge}
                          onClick={() => void handleSaveBadgePng()}
                          className="min-h-[36px] px-4 py-1.5 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          {uploadingBadge && (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          )}
                          <span>Kaydet ve Yayınla</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'talko-ai' && <TalkoAiFounderPanel />}
        </div>
      </main>

      {/* Ban / Mute Modal */}
      {sanctionDialog && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => {
            if (!submittingSanction) setSanctionDialog(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-gray-900 dark:text-white">
                {sanctionDialog.kind === 'ban'
                  ? `Kullanıcıyı Banla: ${sanctionDialog.user.displayName}`
                  : `Kullanıcıyı Sustur: ${sanctionDialog.user.displayName}`}
              </h3>
              <button
                type="button"
                disabled={submittingSanction}
                onClick={() => setSanctionDialog(null)}
                className="text-gray-400 hover:text-gray-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmitSanction(e)} className="space-y-3.5">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-gray-700 dark:text-gray-300 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#0066FF]" />
                  <span>Süre Seçimi</span>
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {DURATION_PRESETS.map((preset) => {
                    const active = sanctionPreset === preset.minutes;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setSanctionPreset(preset.minutes)}
                        className={`min-h-[34px] px-2.5 py-1 rounded-xl text-xs font-semibold cursor-pointer border ${
                          active
                            ? 'bg-[#0066FF] border-[#0066FF] text-white'
                            : 'bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setSanctionPreset('custom')}
                    className={`min-h-[34px] px-2.5 py-1 rounded-xl text-xs font-semibold cursor-pointer border ${
                      sanctionPreset === 'custom'
                        ? 'bg-[#0066FF] border-[#0066FF] text-white'
                        : 'bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300'
                    }`}
                  >
                    Özel (dk)
                  </button>
                </div>

                {sanctionPreset === 'custom' && (
                  <input
                    type="number"
                    min={1}
                    max={525600}
                    value={customMinutes}
                    onChange={(e) => setCustomMinutes(e.target.value)}
                    placeholder="Dakika cinsinden süre..."
                    className="mt-2 w-full h-10 px-3 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs text-gray-900 dark:text-white"
                  />
                )}
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="admin-sanction-reason"
                  className="block text-xs font-semibold text-gray-700 dark:text-gray-300"
                >
                  İşlem Nedeni
                </label>
                <textarea
                  id="admin-sanction-reason"
                  rows={3}
                  required
                  maxLength={500}
                  value={sanctionReason}
                  onChange={(e) => setSanctionReason(e.target.value)}
                  placeholder="Kullanıcıya gösterilecek nedeni yazın..."
                  className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs text-gray-900 dark:text-white resize-none focus:ring-2 focus:ring-[#0066FF] outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={submittingSanction}
                  onClick={() => setSanctionDialog(null)}
                  className="min-h-[40px] px-4 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-semibold cursor-pointer"
                >
                  Vazgeç
                </button>
                <button
                  type="submit"
                  disabled={submittingSanction || !sanctionReason.trim()}
                  className={`min-h-[40px] px-4 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                    sanctionDialog.kind === 'ban'
                      ? 'bg-red-600 hover:bg-red-700'
                      : 'bg-amber-600 hover:bg-amber-700'
                  }`}
                >
                  {submittingSanction && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  <span>
                    {sanctionDialog.kind === 'ban' ? 'Banı Uygula' : 'Susturmayı Uygula'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Report Review Modal */}
      {reviewingReport && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => {
            if (!savingReview) setReviewingReport(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-gray-900 dark:text-white">
                Şikâyeti İncele
              </h3>
              <button
                type="button"
                disabled={savingReview}
                onClick={() => setReviewingReport(null)}
                className="text-gray-400 hover:text-gray-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="admin-review-note"
                className="block text-xs font-semibold text-gray-700 dark:text-gray-300"
              >
                İnceleme Notu (İsteğe Bağlı)
              </label>
              <textarea
                id="admin-review-note"
                rows={3}
                maxLength={500}
                value={reviewNoteInput}
                onChange={(e) => setReviewNoteInput(e.target.value)}
                placeholder="Karar notunu yazın..."
                className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs text-gray-900 dark:text-white resize-none focus:ring-2 focus:ring-[#0066FF] outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={savingReview}
                onClick={() => void handleReviewReportSubmit('dismissed')}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-semibold cursor-pointer"
              >
                Reddet
              </button>
              <button
                type="button"
                disabled={savingReview}
                onClick={() => void handleReviewReportSubmit('reviewed')}
                className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {savingReview && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>İncelendi Olarak İşaretle</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Chat Log Image Preview Modal */}
      {previewLogImage && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setPreviewLogImage(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-3xl max-h-[85vh] flex flex-col items-center gap-3"
          >
            <div className="w-full flex items-center justify-between gap-4 text-white text-xs">
              <span className="font-semibold truncate">
                {previewLogImage.senderName} • Fotoğraf
              </span>
              <button
                type="button"
                onClick={() => setPreviewLogImage(null)}
                aria-label="Görseli kapat"
                className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={previewLogImage.url}
              alt={`${previewLogImage.senderName} fotoğraf önizlemesi`}
              className="max-h-[75vh] max-w-full rounded-2xl object-contain shadow-2xl"
            />
          </div>
        </div>
      )}
    </div>
  );
};
