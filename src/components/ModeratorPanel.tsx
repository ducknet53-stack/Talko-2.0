import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileClock,
  Flag,
  Loader2,
  MessageSquareText,
  RefreshCw,
  Search,
  Shield,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  fetchStaffAuditLogs,
  fetchStaffChatLogs,
  fetchStaffReports,
  fetchStaffUsers,
  formatModerationDateTime,
  moderationMuteUser,
  moderationUnmuteUser,
  reviewModerationReport,
  submitMessageReport,
} from '../lib/moderation';
import type {
  AuditEventType,
  AuditLogEntry,
  ChatLogEntry,
  ModerationReportItem,
  ModerationReportStatus,
  StaffManagedUser,
  UserRole,
} from '../types/talko';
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

  const [chatLogs, setChatLogs] = useState<ChatLogEntry[]>([]);
  const [chatLogsLoading, setChatLogsLoading] = useState(false);
  const [chatLogsError, setChatLogsError] = useState<string | null>(null);
  const [chatLogSearch, setChatLogSearch] = useState('');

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

  // Escalate message to moderation review state
  const [escalateLog, setEscalateLog] = useState<ChatLogEntry | null>(null);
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

  const loadChatLogs = useCallback(async (search = chatLogSearch) => {
    setChatLogsLoading(true);
    setChatLogsError(null);
    const res = await fetchStaffChatLogs({ search, limit: 150 });
    setChatLogsLoading(false);
    if (res.error) {
      setChatLogsError(res.error);
      return;
    }
    setChatLogs(res.logs);
  }, [chatLogSearch]);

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
      void loadChatLogs(chatLogSearch);
    } else if (activeTab === 'auditlogs') {
      void loadOwnAuditLogs();
    }
  }, [
    activeTab,
    currentRole,
    loadChatLogs,
    loadOwnAuditLogs,
    loadReports,
    loadUsers,
    reportFilter,
  ]);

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
        <div className="max-w-5xl mx-auto space-y-4">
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
                    const isRegularUser = u.role === 'user';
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
                              <VerifiedBadge
                                isVerified={u.isVerified}
                                badgeUrl={verifiedBadgeUrl}
                                size="sm"
                              />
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

          {/* TAB 3: CHAT LOGS + SEND TO MODERATION REVIEW */}
          {activeTab === 'chatlogs' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 justify-between">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void loadChatLogs(chatLogSearch);
                  }}
                  className="relative flex items-center flex-1 max-w-md gap-2"
                >
                  <div className="relative flex-1 flex items-center">
                    <Search className="w-4 h-4 text-gray-400 absolute left-3 pointer-events-none" />
                    <input
                      type="search"
                      value={chatLogSearch}
                      onChange={(e) => setChatLogSearch(e.target.value)}
                      placeholder="Gönderen, grup veya mesaj içeriği ara..."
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
                  onClick={() => void loadChatLogs(chatLogSearch)}
                  disabled={chatLogsLoading}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${chatLogsLoading ? 'animate-spin' : ''}`} />
                  <span>Yenile</span>
                </button>
              </div>

              {chatLogsError && (
                <div className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300">
                  {chatLogsError}
                </div>
              )}

              {chatLogsLoading && chatLogs.length === 0 ? (
                <div className="py-12 flex items-center justify-center gap-2 text-xs text-gray-500">
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                  <span>Sohbet logları yükleniyor...</span>
                </div>
              ) : chatLogs.length === 0 ? (
                <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-8 text-center text-xs text-gray-500">
                  Gösterilecek sohbet kaydı bulunamadı.
                </div>
              ) : (
                <div className="space-y-2">
                  {chatLogs.map((log) => {
                    const isDeleted = Boolean(log.deletedAt);
                    const isEdited = Boolean(log.editedAt) && !isDeleted;
                    return (
                      <div
                        key={log.messageId}
                        className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <span className="px-2 py-0.5 rounded-md bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 text-[10px] font-semibold">
                              {log.isGroup ? 'Grup' : 'DM'}: {log.conversationLabel}
                            </span>
                            <span className="font-semibold text-gray-900 dark:text-white inline-flex items-center gap-1">
                              {log.senderName}
                              <VerifiedBadge
                                isVerified={log.senderIsVerified}
                                badgeUrl={verifiedBadgeUrl}
                                size="xs"
                              />
                            </span>
                            {log.senderUsername && (
                              <span className="text-gray-400">@{log.senderUsername}</span>
                            )}
                            <span className="text-[11px] text-gray-400 tabular-nums">
                              • {formatModerationDateTime(log.createdAt)}
                            </span>
                          </div>

                          {isDeleted ? (
                            <p className="text-xs italic text-gray-500 dark:text-gray-400">
                              Bu mesaj silindi
                              {log.deletedByName ? ` (${log.deletedByName})` : ''} •{' '}
                              {formatModerationDateTime(log.deletedAt)}
                            </p>
                          ) : (
                            <div className="text-xs text-gray-800 dark:text-gray-200">
                              {log.hasMedia && (
                                <span className="inline-block px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/50 text-[#0066FF] dark:text-blue-300 text-[10px] font-semibold mr-1.5">
                                  Fotoğraf Mesajı
                                </span>
                              )}
                              <span className="break-words [overflow-wrap:anywhere]">
                                {log.body || (log.hasMedia ? '(Açıklama yok)' : '')}
                              </span>
                              {isEdited && (
                                <span className="ml-2 italic text-[11px] text-gray-400">
                                  Düzenlendi
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        {!isDeleted && (
                          <button
                            type="button"
                            onClick={() => {
                              clearFeedback();
                              setEscalateLog(log);
                              setEscalateReason('');
                            }}
                            className="min-h-[34px] px-3 py-1 rounded-xl border border-indigo-200 dark:border-indigo-900/50 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 self-start sm:self-center"
                          >
                            <Flag className="w-3.5 h-3.5" />
                            <span>İncelemeye Gönder</span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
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
    </div>
  );
};
