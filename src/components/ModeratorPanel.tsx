import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowLeftRight,
  Ban,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Clock,
  FileClock,
  Flag,
  Image as ImageIcon,
  Loader2,
  MessageSquareText,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  fetchStaffAuditLogs,
  fetchStaffChatLogConversations,
  fetchStaffConversationMessages,
  fetchStaffReports,
  fetchStaffUsers,
  formatModerationDateTime,
  isSparkDmLogConversationId,
  moderationBanUser,
  moderationMuteUser,
  moderationUnbanUser,
  moderationUnmuteUser,
  reviewModerationReport,
  submitMessageReport,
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
import { UserAvatar } from './UserAvatar';
import { VerifiedBadge } from './VerifiedBadge';

type ModeratorTab = 'users' | 'reports' | 'chatlogs' | 'auditlogs';

interface ModeratorPanelProps {
  currentUserId: string;
  currentRole: UserRole;
  verifiedBadgeUrl: string | null;
  onClose: () => void;
  onModerationMutated: () => Promise<void> | void;
}

interface TimedMuteTarget {
  id: string;
  displayName: string;
  username: string;
}

// Moderatörler yalnızca süreli susturma yapabilir (Süresiz seçeneği bulunmaz)
const TIMED_MUTE_PRESETS: Array<{ label: string; minutes: number }> = [
  { label: '15 dk', minutes: 15 },
  { label: '1 saat', minutes: 60 },
  { label: '6 saat', minutes: 360 },
  { label: '24 saat', minutes: 1440 },
  { label: '7 gün', minutes: 10080 },
];

const AUDIT_EVENT_LABELS: Partial<Record<AuditEventType, string>> = {
  user_banned: 'Ban Uygulandı',
  user_unbanned: 'Ban Kaldırıldı',
  user_muted: 'Süreli Susturma Uygulandı',
  user_unmuted: 'Susturma Kaldırıldı',
  report_created: 'Mesaj İncelemeye Gönderildi',
  report_reviewed: 'Şikâyet İncelendi',
};

const REPORT_STATUS_LABELS: Record<ModerationReportStatus, string> = {
  pending: 'Beklemede',
  reviewed: 'İncelendi',
  dismissed: 'Reddedildi',
};

export const ModeratorPanel: React.FC<ModeratorPanelProps> = ({
  currentUserId,
  currentRole,
  verifiedBadgeUrl,
  onClose,
  onModerationMutated,
}) => {
  const [activeTab, setActiveTab] = useState<ModeratorTab>('users');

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

  const [myAuditLogs, setMyAuditLogs] = useState<AuditLogEntry[]>([]);
  const [auditLogsLoading, setAuditLogsLoading] = useState(false);
  const [auditLogsError, setAuditLogsError] = useState<string | null>(null);

  const [actionBusyKey, setActionBusyKey] = useState<string | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackSuccess, setFeedbackSuccess] = useState<string | null>(null);

  // Timed mute modal state
  const [muteTarget, setMuteTarget] = useState<TimedMuteTarget | null>(null);
  const [mutePreset, setMutePreset] = useState<number | 'custom'>(60);
  const [customMinutes, setCustomMinutes] = useState('30');
  const [muteReason, setMuteReason] = useState('');
  const [submittingMute, setSubmittingMute] = useState(false);

  // Permanent ban modal state
  const [banTarget, setBanTarget] = useState<TimedMuteTarget | null>(null);
  const [banReason, setBanReason] = useState('');
  const [submittingBan, setSubmittingBan] = useState(false);

  // Escalate message to moderation review state
  const [escalateLog, setEscalateLog] = useState<AdminChatLogMessage | null>(null);
  const [escalateReason, setEscalateReason] = useState('');
  const [submittingEscalate, setSubmittingEscalate] = useState(false);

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
    const res = await fetchStaffConversationMessages({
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
      const res = await fetchStaffChatLogConversations({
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

  const loadOwnAuditLogs = useCallback(async () => {
    setAuditLogsLoading(true);
    setAuditLogsError(null);
    const res = await fetchStaffAuditLogs({ limit: 150 });
    setAuditLogsLoading(false);
    if (res.error) {
      setAuditLogsError(res.error);
      return;
    }
    setMyAuditLogs(res.logs);
  }, []);

  useEffect(() => {
    if (currentRole !== 'moderator') return;
    if (activeTab === 'users') {
      void loadUsers(userSearch);
    } else if (activeTab === 'reports') {
      void loadReports(reportFilter);
    } else if (activeTab === 'chatlogs') {
      void loadChatLogConversations(chatLogSearch, chatLogTypeFilter);
    } else if (activeTab === 'auditlogs') {
      void loadOwnAuditLogs();
    }
  }, [
    activeTab,
    chatLogTypeFilter,
    currentRole,
    loadChatLogConversations,
    loadOwnAuditLogs,
    loadReports,
    loadUsers,
    reportFilter,
  ]);

  const selectedChatConversation = useMemo(
    () =>
      chatLogConvs.find((c) => c.conversationId === selectedChatConvId) ?? null,
    [chatLogConvs, selectedChatConvId]
  );

  // Strict UI role check: only moderators may view ModeratorPanel
  if (currentRole !== 'moderator') {
    return null;
  }

  const clearFeedback = () => {
    setFeedbackError(null);
    setFeedbackSuccess(null);
  };

  const openTimedMuteDialog = (target: TimedMuteTarget) => {
    clearFeedback();
    setMuteTarget(target);
    setMutePreset(60);
    setCustomMinutes('30');
    setMuteReason('');
  };

  const handleSubmitTimedMute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!muteTarget || submittingMute) return;

    const trimmedReason = muteReason.trim();
    if (!trimmedReason) {
      setFeedbackError('Lütfen susturma nedenini yazın.');
      return;
    }

    const durationMinutes =
      mutePreset === 'custom' ? Number.parseInt(customMinutes, 10) : mutePreset;

    if (!Number.isFinite(durationMinutes) || durationMinutes <= 0) {
      setFeedbackError('Moderatörler yalnızca geçerli bir süreli susturma uygulayabilir.');
      return;
    }

    setSubmittingMute(true);
    clearFeedback();
    const res = await moderationMuteUser({
      userId: muteTarget.id,
      reason: trimmedReason,
      durationMinutes,
    });
    setSubmittingMute(false);

    if (!res.ok) {
      setFeedbackError(res.error || 'Süreli susturma uygulanamadı.');
      return;
    }

    setFeedbackSuccess(`${muteTarget.displayName} süreli olarak susturuldu.`);
    setMuteTarget(null);
    await Promise.all([loadUsers(), onModerationMutated()]);
  };

  const handleUnmute = async (user: StaffManagedUser) => {
    if (actionBusyKey || user.role !== 'user') return;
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

  const openBanDialog = (target: TimedMuteTarget) => {
    clearFeedback();
    setBanTarget(target);
    setBanReason('');
  };

  const handleSubmitBan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!banTarget || submittingBan) return;

    const trimmedReason = banReason.trim();
    if (!trimmedReason) {
      setFeedbackError('Lütfen ban nedenini yazın.');
      return;
    }

    setSubmittingBan(true);
    clearFeedback();
    const res = await moderationBanUser({
      userId: banTarget.id,
      reason: trimmedReason,
      durationMinutes: null,
    });
    setSubmittingBan(false);

    if (!res.ok) {
      setFeedbackError(res.error || 'Kullanıcı banlanamadı.');
      return;
    }

    setFeedbackSuccess(`${banTarget.displayName} süresiz olarak banlandı.`);
    setBanTarget(null);
    setBanReason('');
    await Promise.all([loadUsers(), onModerationMutated()]);
  };

  const handleUnban = async (user: StaffManagedUser) => {
    if (actionBusyKey || user.role !== 'user' || user.isOfficial) return;
    clearFeedback();
    setActionBusyKey(`unban-${user.id}`);
    const res = await moderationUnbanUser(user.id);
    setActionBusyKey(null);
    if (!res.ok) {
      setFeedbackError(res.error || 'Ban kaldırılamadı.');
      return;
    }
    setFeedbackSuccess(`${user.displayName} kullanıcısının banı kaldırıldı.`);
    await Promise.all([loadUsers(), onModerationMutated()]);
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

  const handleEscalateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!escalateLog || submittingEscalate) return;
    const trimmed = escalateReason.trim();
    if (!trimmed) {
      setFeedbackError('Lütfen inceleme nedenini yazın.');
      return;
    }
    setSubmittingEscalate(true);
    clearFeedback();
    const res = await submitMessageReport({
      messageId: escalateLog.messageId,
      reason: trimmed,
    });
    setSubmittingEscalate(false);
    if (!res.ok) {
      setFeedbackError(res.error || 'Mesaj incelemeye gönderilemedi.');
      return;
    }
    setEscalateLog(null);
    setEscalateReason('');
    setFeedbackSuccess('Mesaj moderasyon inceleme listesine gönderildi.');
  };

  const tabs: Array<{ id: ModeratorTab; label: string; icon: React.ReactNode }> = [
    { id: 'users', label: 'Kullanıcılar', icon: <Users className="w-4 h-4" /> },
    { id: 'reports', label: 'Şikâyetler', icon: <Flag className="w-4 h-4" /> },
    {
      id: 'chatlogs',
      label: 'Sohbet Logları',
      icon: <MessageSquareText className="w-4 h-4" />,
    },
    {
      id: 'auditlogs',
      label: 'İşlemlerim',
      icon: <ClipboardList className="w-4 h-4" />,
    },
  ];

  return (
    <div className="h-dvh w-full flex flex-col bg-slate-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100 overflow-hidden">
      {/* Header */}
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
            <span className="w-8 h-8 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <Shield className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h1 className="font-display text-sm sm:text-base font-bold text-gray-900 dark:text-white truncate">
                Moderatör Paneli
              </h1>
              <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate hidden sm:block">
                Şikâyet inceleme, sohbet logları ve süreli susturma araçları
              </p>
            </div>
          </div>
        </div>

        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[11px] font-semibold shrink-0">
          <Shield className="w-3 h-3" />
          <span>Moderatör</span>
        </span>
      </header>

      {/* Tabs */}
      <nav
        aria-label="Moderatör paneli sekmeleri"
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
                    ? 'bg-indigo-600 text-white shadow-2xs'
                    : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Main Content */}
      <main className="flex-1 min-h-0 overflow-y-auto talko-scroll p-4 sm:p-6">
        <div className="max-w-6xl mx-auto space-y-4">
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

          {/* TAB 1: USERS (NO BAN / NO BLUE TICK / NO ROLE CHANGE / TIMED MUTE ONLY FOR REGULAR USERS) */}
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
                      placeholder="Ad veya kullanıcı adı ara..."
                      className="w-full h-10 pl-9 pr-3 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 text-xs text-gray-900 dark:text-white focus:ring-2 focus:ring-indigo-600 outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="min-h-[40px] px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    Ara
                  </button>
                </form>

                <button
                  type="button"
                  onClick={() => void loadUsers(userSearch)}
                  disabled={usersLoading}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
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
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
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
                    const isRegularUser = u.role === 'user' && !u.isOfficial;
                    const isMuted = Boolean(u.activeMuteId);
                    const isBanned = Boolean(u.activeBanId);

                    return (
                      <div
                        key={u.id}
                        className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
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

                            <p className="text-xs text-gray-500 dark:text-gray-400">
                              @{u.username}
                            </p>

                            {isBanned && (
                              <p className="text-[11px] text-red-600 dark:text-red-400">
                                Ban:{' '}
                                {u.banIsPermanent
                                  ? 'Süresiz'
                                  : `Bitiş: ${formatModerationDateTime(u.banExpiresAt)}`}
                                {u.banReason ? ` — ${u.banReason}` : ''}
                              </p>
                            )}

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

                        {!isSelf && isRegularUser && (
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            {isMuted ? (
                              <button
                                type="button"
                                disabled={Boolean(actionBusyKey)}
                                onClick={() => void handleUnmute(u)}
                                className="min-h-[34px] px-3 py-1 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <Volume2 className="w-3.5 h-3.5" />
                                <span>Susturmayı Kaldır</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={Boolean(actionBusyKey)}
                                onClick={() =>
                                  openTimedMuteDialog({
                                    id: u.id,
                                    displayName: u.displayName,
                                    username: u.username,
                                  })
                                }
                                className="min-h-[34px] px-3 py-1 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/25 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <VolumeX className="w-3.5 h-3.5" />
                                <span>Süreli Sustur</span>
                              </button>
                            )}

                            {isBanned ? (
                              <button
                                type="button"
                                disabled={Boolean(actionBusyKey)}
                                onClick={() => void handleUnban(u)}
                                className="min-h-[34px] px-3 py-1 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>Banı Kaldır</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={Boolean(actionBusyKey)}
                                onClick={() =>
                                  openBanDialog({
                                    id: u.id,
                                    displayName: u.displayName,
                                    username: u.username,
                                  })
                                }
                                className="min-h-[34px] px-3 py-1 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50/70 dark:bg-red-950/25 text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-950/50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <Ban className="w-3.5 h-3.5" />
                                <span>Banla</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: REPORTS */}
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
                          ? 'bg-indigo-600 text-white'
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
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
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
                        <p className="text-xs text-indigo-600 dark:text-indigo-300">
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
                          className="min-h-[34px] px-3 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                        >
                          İncele / Durum Güncelle
                        </button>

                        {rep.reportedUserId !== currentUserId && (
                          <button
                            type="button"
                            onClick={() =>
                              openTimedMuteDialog({
                                id: rep.reportedUserId,
                                displayName: rep.reportedName,
                                username: rep.reportedUsername,
                              })
                            }
                            className="min-h-[34px] px-3 py-1 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/25 text-amber-800 dark:text-amber-300 text-xs font-semibold cursor-pointer"
                          >
                            Süreli Sustur
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: GROUPED CHAT LOGS (CONVERSATIONS + MESSAGE HISTORY + ESCALATE) */}
          {activeTab === 'chatlogs' && (
            <div className="space-y-4">
              {/* Search + Type Filter + Refresh */}
              <div className="flex flex-col lg:flex-row lg:items-center gap-2.5 justify-between">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void loadChatLogConversations(
                      chatLogSearch,
                      chatLogTypeFilter
                    );
                  }}
                  className="relative flex items-center flex-1 max-w-md gap-2"
                >
                  <div className="relative flex-1 flex items-center">
                    <Search className="w-4 h-4 text-gray-400 absolute left-3 pointer-events-none" />
                    <input
                      type="search"
                      value={chatLogSearch}
                      onChange={(e) => setChatLogSearch(e.target.value)}
                      placeholder="Kullanıcı adı, ad, grup veya mesaj ara..."
                      className="w-full h-10 pl-9 pr-3 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 text-xs text-gray-900 dark:text-white focus:ring-2 focus:ring-indigo-600 outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="min-h-[40px] px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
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
                              ? 'bg-indigo-600 text-white'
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
                      <MessageSquareText className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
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
                      <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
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
                                ? 'bg-indigo-50/90 dark:bg-indigo-950/35'
                                : 'hover:bg-gray-50 dark:hover:bg-gray-800/50'
                            }`}
                          >
                            {/* Avatar(s) */}
                            {conv.isGroup ? (
                              <div className="w-11 h-11 rounded-full bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 overflow-hidden">
                                <UserAvatar
                                  src={conv.avatarUrl}
                                  alt={groupTitle}
                                  isGroup
                                  iconClassName="w-5 h-5"
                                />
                              </div>
                            ) : (
                              <div className="flex items-center -space-x-3 shrink-0 pt-0.5">
                                <div className="w-9 h-9 rounded-full bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 flex items-center justify-center overflow-hidden ring-2 ring-white dark:ring-gray-900">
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
                                      <span className="px-1.5 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold shrink-0">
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
                      <span className="w-11 h-11 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                        <MessageSquareText className="w-5 h-5" />
                      </span>
                      <p className="text-sm font-semibold text-gray-800 dark:text-gray-200">
                        Konuşma Geçmişi
                      </p>
                      <p className="text-xs max-w-xs">
                        Yalnızca seçili konuşmaya ait kronolojik mesaj geçmişini
                        görüntülemek için sol listeden bir DM veya grup seçin.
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
                              aria-label="Konuşma listesine dön"
                              className="lg:hidden min-h-[36px] px-2.5 py-1.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                            >
                              <ArrowLeft className="w-3.5 h-3.5" />
                              <span>Liste</span>
                            </button>

                            {selectedChatConversation.isGroup ? (
                              <div className="w-10 h-10 rounded-full bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 overflow-hidden">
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
                                      className="w-9 h-9 rounded-full bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 flex items-center justify-center overflow-hidden ring-2 ring-white dark:ring-gray-900"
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
                                  <span className="px-2 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold">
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
                                    <span className="w-4 h-4 rounded-full bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 flex items-center justify-center overflow-hidden shrink-0">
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
                                      <span className="px-1 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[9px] font-bold">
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
                          <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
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
                                <div className="w-8 h-8 rounded-full bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 overflow-hidden mt-0.5">
                                  <UserAvatar
                                    src={msg.senderAvatarUrl}
                                    alt={msg.senderName}
                                    iconClassName="w-4 h-4"
                                  />
                                </div>

                                <div className="min-w-0 flex-1 space-y-1.5">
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
                                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                                      <div className="space-y-1.5 text-xs text-gray-800 dark:text-gray-200 min-w-0 flex-1">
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

                                      {!isSparkDmLogConversationId(
                                        selectedChatConversation.conversationId
                                      ) && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            clearFeedback();
                                            setEscalateLog(msg);
                                            setEscalateReason('');
                                          }}
                                          className="min-h-[30px] px-2.5 py-1 rounded-xl border border-indigo-200 dark:border-indigo-900/50 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-950/60 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 self-start"
                                        >
                                          <Flag className="w-3 h-3" />
                                          <span>İncelemeye Gönder</span>
                                        </button>
                                      )}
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

          {/* TAB 4: MODERATOR'S OWN AUDIT LOGS */}
          {activeTab === 'auditlogs' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-bold text-gray-900 dark:text-white">
                    Kendi Moderasyon İşlemlerim
                  </h2>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    Yalnızca sizin gerçekleştirdiğiniz susturma ve şikâyet inceleme
                    işlemleri listelenir
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void loadOwnAuditLogs()}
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

              {auditLogsLoading && myAuditLogs.length === 0 ? (
                <div className="py-12 flex items-center justify-center gap-2 text-xs text-gray-500">
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                  <span>İşlem kayıtları yükleniyor...</span>
                </div>
              ) : myAuditLogs.length === 0 ? (
                <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-8 text-center text-xs text-gray-500">
                  Henüz size ait bir moderasyon işlemi bulunmuyor.
                </div>
              ) : (
                <div className="space-y-2">
                  {myAuditLogs.map((entry) => {
                    const metaReason =
                      typeof entry.metadata.reason === 'string'
                        ? entry.metadata.reason
                        : null;
                    const metaReviewNote =
                      typeof entry.metadata.review_note === 'string'
                        ? entry.metadata.review_note
                        : null;

                    return (
                      <div
                        key={entry.id}
                        className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-3.5 space-y-1"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold inline-flex items-center gap-1">
                              <FileClock className="w-3 h-3" />
                              {AUDIT_EVENT_LABELS[entry.eventType] ?? entry.eventType}
                            </span>
                            {entry.targetName && (
                              <span className="font-semibold text-gray-900 dark:text-white">
                                Hedef: {entry.targetName}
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
                        {metaReviewNote && (
                          <p className="text-xs text-gray-700 dark:text-gray-300">
                            İnceleme notu: {metaReviewNote}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </main>

      {/* Timed Mute Modal (Strictly Timed Only) */}
      {muteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => {
            if (!submittingMute) setMuteTarget(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-gray-900 dark:text-white">
                Süreli Sustur: {muteTarget.displayName}
              </h3>
              <button
                type="button"
                disabled={submittingMute}
                onClick={() => setMuteTarget(null)}
                className="text-gray-400 hover:text-gray-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmitTimedMute(e)} className="space-y-3.5">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-gray-700 dark:text-gray-300 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Susturma Süresi (Süreli)</span>
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {TIMED_MUTE_PRESETS.map((preset) => {
                    const active = mutePreset === preset.minutes;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setMutePreset(preset.minutes)}
                        className={`min-h-[34px] px-2.5 py-1 rounded-xl text-xs font-semibold cursor-pointer border ${
                          active
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : 'bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setMutePreset('custom')}
                    className={`min-h-[34px] px-2.5 py-1 rounded-xl text-xs font-semibold cursor-pointer border ${
                      mutePreset === 'custom'
                        ? 'bg-indigo-600 border-indigo-600 text-white'
                        : 'bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300'
                    }`}
                  >
                    Özel (dk)
                  </button>
                </div>

                {mutePreset === 'custom' && (
                  <input
                    type="number"
                    min={1}
                    max={43200}
                    value={customMinutes}
                    onChange={(e) => setCustomMinutes(e.target.value)}
                    placeholder="Dakika cinsinden süre..."
                    className="mt-2 w-full h-10 px-3 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs text-gray-900 dark:text-white"
                  />
                )}
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="mod-mute-reason"
                  className="block text-xs font-semibold text-gray-700 dark:text-gray-300"
                >
                  Susturma Nedeni
                </label>
                <textarea
                  id="mod-mute-reason"
                  rows={3}
                  required
                  maxLength={500}
                  value={muteReason}
                  onChange={(e) => setMuteReason(e.target.value)}
                  placeholder="Susturma nedenini yazın..."
                  className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs text-gray-900 dark:text-white resize-none focus:ring-2 focus:ring-indigo-600 outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={submittingMute}
                  onClick={() => setMuteTarget(null)}
                  className="min-h-[40px] px-4 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-semibold cursor-pointer"
                >
                  Vazgeç
                </button>
                <button
                  type="submit"
                  disabled={submittingMute || !muteReason.trim()}
                  className="min-h-[40px] px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {submittingMute && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Susturmayı Uygula</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Permanent Ban Modal */}
      {banTarget && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => {
            if (!submittingBan) setBanTarget(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <Ban className="w-4 h-4 text-red-600 dark:text-red-400" />
                <span>Kullanıcıyı Banla: {banTarget.displayName}</span>
              </h3>
              <button
                type="button"
                disabled={submittingBan}
                onClick={() => setBanTarget(null)}
                className="text-gray-400 hover:text-gray-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50/70 dark:bg-red-950/30 p-3 text-xs text-red-800 dark:text-red-200">
              <p className="font-semibold">Süresiz Ban</p>
              <p className="mt-0.5 text-[11px] text-red-700/90 dark:text-red-300/90">
                Banlanan @{banTarget.username} hesabı ban kaldırılana kadar
                uygulamaya giriş yapamaz ve mesaj gönderemez.
              </p>
            </div>

            <form onSubmit={(e) => void handleSubmitBan(e)} className="space-y-3.5">
              <div className="space-y-1">
                <label
                  htmlFor="mod-ban-reason"
                  className="block text-xs font-semibold text-gray-700 dark:text-gray-300"
                >
                  Ban Nedeni
                </label>
                <textarea
                  id="mod-ban-reason"
                  rows={3}
                  required
                  maxLength={500}
                  value={banReason}
                  onChange={(e) => setBanReason(e.target.value)}
                  placeholder="Ban nedenini yazın..."
                  className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs text-gray-900 dark:text-white resize-none focus:ring-2 focus:ring-red-600 outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={submittingBan}
                  onClick={() => setBanTarget(null)}
                  className="min-h-[40px] px-4 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-semibold cursor-pointer"
                >
                  Vazgeç
                </button>
                <button
                  type="submit"
                  disabled={submittingBan || !banReason.trim()}
                  className="min-h-[40px] px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {submittingBan && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Banı Uygula</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Review Report Modal */}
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
                htmlFor="mod-review-note"
                className="block text-xs font-semibold text-gray-700 dark:text-gray-300"
              >
                İnceleme Notu (İsteğe Bağlı)
              </label>
              <textarea
                id="mod-review-note"
                rows={3}
                maxLength={500}
                value={reviewNoteInput}
                onChange={(e) => setReviewNoteInput(e.target.value)}
                placeholder="Karar notunu yazın..."
                className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs text-gray-900 dark:text-white resize-none focus:ring-2 focus:ring-indigo-600 outline-none"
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
                className="min-h-[38px] px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {savingReview && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>İncelendi Olarak İşaretle</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Escalate Message to Moderation Review Modal */}
      {escalateLog && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => {
            if (!submittingEscalate) setEscalateLog(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-gray-900 dark:text-white">
                Mesajı İncelemeye Gönder
              </h3>
              <button
                type="button"
                disabled={submittingEscalate}
                onClick={() => setEscalateLog(null)}
                className="text-gray-400 hover:text-gray-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-xl bg-gray-50 dark:bg-gray-800/60 border border-gray-100 dark:border-gray-800 p-3 text-xs space-y-1">
              <p className="font-semibold text-gray-800 dark:text-gray-200">
                {escalateLog.senderName} (@{escalateLog.senderUsername})
              </p>
              <p className="text-gray-600 dark:text-gray-300 break-words">
                {escalateLog.body || 'Fotoğraf mesajı'}
              </p>
            </div>

            <form onSubmit={(e) => void handleEscalateSubmit(e)} className="space-y-3">
              <div className="space-y-1">
                <label
                  htmlFor="mod-escalate-reason"
                  className="block text-xs font-semibold text-gray-700 dark:text-gray-300"
                >
                  İnceleme Nedeni
                </label>
                <textarea
                  id="mod-escalate-reason"
                  rows={3}
                  required
                  maxLength={500}
                  value={escalateReason}
                  onChange={(e) => setEscalateReason(e.target.value)}
                  placeholder="İnceleme gerekçesini yazın..."
                  className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs text-gray-900 dark:text-white resize-none focus:ring-2 focus:ring-indigo-600 outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={submittingEscalate}
                  onClick={() => setEscalateLog(null)}
                  className="min-h-[38px] px-4 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-semibold cursor-pointer"
                >
                  İptal
                </button>
                <button
                  type="submit"
                  disabled={submittingEscalate || !escalateReason.trim()}
                  className="min-h-[38px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {submittingEscalate && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  <span>İncelemeye Gönder</span>
                </button>
              </div>
            </form>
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
