import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Edit3,
  Eye,
  Gift,
  Loader2,
  Megaphone,
  Plus,
  RefreshCw,
  Send,
  Shuffle,
  Snowflake,
  Square,
  Trash2,
  Users,
} from 'lucide-react';
import {
  createFestivalLaunchIdempotencyKey,
  DEFAULT_FESTIVAL_ANNOUNCEMENT_TEMPLATE,
  deleteOfficialWinterFestivalMission,
  distributeOfficialWinterFestivalMissions,
  endOfficialWinterFestival,
  fetchOfficialWinterFestivalDashboard,
  getCosmeticCatalogEntry,
  launchOfficialWinterFestival,
  MISSION_KEY_META,
  upsertOfficialWinterFestivalEvent,
  upsertOfficialWinterFestivalMission,
  upsertOfficialWinterFestivalReward,
} from '../lib/winterFestival';
import type {
  AnnouncementProgress,
  AnnouncementSendResult,
  ProfileRecord,
  WinterFestivalAdminEvent,
  WinterFestivalAdminMission,
  WinterFestivalAdminReward,
  WinterFestivalMissionKey,
} from '../types/talko';
import { FormattedAnnouncementText } from './FormattedAnnouncementText';
import { OfficialBadge } from './OfficialBadge';
import { UserAvatar } from './UserAvatar';
import {
  WinterRewardPreviewModal,
  type WinterRewardPreviewItem,
} from './WinterRewardPreviewModal';

interface OfficialFestivalManagerProps {
  ownProfile: ProfileRecord | null;
  userEmail?: string | null;
  verifiedBadgeUrl?: string | null;
  totalEligibleRecipients: number;
  onFestivalChanged?: () => Promise<void> | void;
}

function toDatetimeLocalValue(iso?: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const offset = date.getTimezoneOffset();
  const local = new Date(date.getTime() - offset * 60_000);
  return local.toISOString().slice(0, 16);
}

function fromDatetimeLocalValue(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return new Date().toISOString();
  }
  return parsed.toISOString();
}

function getDefaultDateWindow(): { startsAt: string; endsAt: string } {
  const start = new Date();
  const end = new Date(start.getTime() + 14 * 24 * 60 * 60 * 1000);
  return {
    startsAt: toDatetimeLocalValue(start.toISOString()),
    endsAt: toDatetimeLocalValue(end.toISOString()),
  };
}

const MISSION_KEYS_LIST: WinterFestivalMissionKey[] = [
  'send_dm_message',
  'send_group_message',
  'personalize_chat',
  'profile_personalization',
  'friend_conversation',
];

export const OfficialFestivalManager: React.FC<
  OfficialFestivalManagerProps
> = ({
  ownProfile,
  userEmail = null,
  verifiedBadgeUrl = null,
  totalEligibleRecipients,
  onFestivalChanged,
}) => {
  const [events, setEvents] = useState<WinterFestivalAdminEvent[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [creatingNewDraft, setCreatingNewDraft] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Event form state
  const [title, setTitle] = useState('❄️ Talko Kar Festivali');
  const [description, setDescription] = useState(
    'Kış boyunca görevlerini tamamla, kar puanları kazan ve kalıcı kış ödüllerini profiline ekle!'
  );
  const [startsAtInput, setStartsAtInput] = useState(
    () => getDefaultDateWindow().startsAt
  );
  const [endsAtInput, setEndsAtInput] = useState(
    () => getDefaultDateWindow().endsAt
  );
  const [savingEvent, setSavingEvent] = useState(false);

  // Mission composer / editor state
  const [editingMissionId, setEditingMissionId] = useState<string | null>(null);
  const [missionKey, setMissionKey] =
    useState<WinterFestivalMissionKey>('send_dm_message');
  const [missionTitle, setMissionTitle] = useState('');
  const [missionDesc, setMissionDesc] = useState('');
  const [missionPoints, setMissionPoints] = useState(30);
  const [missionTargetCount, setMissionTargetCount] = useState(1);
  const [missionActive, setMissionActive] = useState(true);
  const [savingMission, setSavingMission] = useState(false);
  const [deletingMissionId, setDeletingMissionId] = useState<string | null>(
    null
  );

  // Reward editor & preview state
  const [editingRewardId, setEditingRewardId] = useState<string | null>(null);
  const [rewardTitle, setRewardTitle] = useState('');
  const [rewardDesc, setRewardDesc] = useState('');
  const [rewardPointsReq, setRewardPointsReq] = useState(50);
  const [savingReward, setSavingReward] = useState(false);
  const [previewReward, setPreviewReward] =
    useState<WinterRewardPreviewItem | null>(null);

  // Distribution / Launch / End states
  const [distributing, setDistributing] = useState(false);
  const [launchModalOpen, setLaunchModalOpen] = useState(false);
  const [announcementBody, setAnnouncementBody] = useState(
    DEFAULT_FESTIVAL_ANNOUNCEMENT_TEMPLATE
  );
  const [launchKey, setLaunchKey] = useState(() =>
    createFestivalLaunchIdempotencyKey()
  );
  const [launching, setLaunching] = useState(false);
  const [launchProgress, setLaunchProgress] =
    useState<AnnouncementProgress | null>(null);
  const [launchResult, setLaunchResult] =
    useState<AnnouncementSendResult | null>(null);

  const [confirmEndOpen, setConfirmEndOpen] = useState(false);
  const [endingEvent, setEndingEvent] = useState(false);

  const selectedEvent = useMemo(
    () =>
      creatingNewDraft
        ? null
        : events.find((e) => e.id === selectedEventId) ?? events[0] ?? null,
    [creatingNewDraft, events, selectedEventId]
  );

  const syncFormFromEvent = useCallback((ev: WinterFestivalAdminEvent | null) => {
    if (!ev) {
      const defaults = getDefaultDateWindow();
      setTitle('❄️ Talko Kar Festivali');
      setDescription(
        'Kış boyunca görevlerini tamamla, kar puanları kazan ve kalıcı kış ödüllerini profiline ekle!'
      );
      setStartsAtInput(defaults.startsAt);
      setEndsAtInput(defaults.endsAt);
      return;
    }
    setTitle(ev.title);
    setDescription(ev.description);
    setStartsAtInput(toDatetimeLocalValue(ev.startsAt));
    setEndsAtInput(toDatetimeLocalValue(ev.endsAt));
  }, []);

  const loadDashboard = useCallback(
    async (preferredEventId?: string | null) => {
      setLoading(true);
      setError(null);
      const res = await fetchOfficialWinterFestivalDashboard();
      setLoading(false);

      if (res.error) {
        setError(res.error);
        return;
      }

      setEvents(res.events);
      if (res.events.length > 0 && !creatingNewDraft) {
        const nextSelected =
          (preferredEventId
            ? res.events.find((e) => e.id === preferredEventId)
            : null) ??
          (selectedEventId
            ? res.events.find((e) => e.id === selectedEventId)
            : null) ??
          res.events.find((e) => e.status === 'active') ??
          res.events.find((e) => e.status === 'draft') ??
          res.events[0];

        if (nextSelected) {
          setSelectedEventId(nextSelected.id);
          syncFormFromEvent(nextSelected);
        }
      } else if (res.events.length === 0) {
        setCreatingNewDraft(true);
        syncFormFromEvent(null);
      }
    },
    [creatingNewDraft, selectedEventId, syncFormFromEvent]
  );

  useEffect(() => {
    void loadDashboard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectEvent = (ev: WinterFestivalAdminEvent) => {
    setCreatingNewDraft(false);
    setSelectedEventId(ev.id);
    syncFormFromEvent(ev);
    setEditingMissionId(null);
    setEditingRewardId(null);
    setError(null);
    setNotice(null);
    setLaunchResult(null);
  };

  const handleStartNewDraft = () => {
    setCreatingNewDraft(true);
    setSelectedEventId(null);
    syncFormFromEvent(null);
    setEditingMissionId(null);
    setEditingRewardId(null);
    setError(null);
    setNotice(null);
    setLaunchResult(null);
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingEvent) return;
    setError(null);
    setNotice(null);

    if (!title.trim()) {
      setError('Etkinlik adı boş bırakılamaz.');
      return;
    }

    const startIso = fromDatetimeLocalValue(startsAtInput);
    const endIso = fromDatetimeLocalValue(endsAtInput);
    if (Date.parse(endIso) <= Date.parse(startIso)) {
      setError('Bitiş tarihi başlangıç tarihinden sonra olmalıdır.');
      return;
    }

    setSavingEvent(true);
    const res = await upsertOfficialWinterFestivalEvent({
      eventId: creatingNewDraft ? null : selectedEvent?.id ?? null,
      title: title.trim(),
      description: description.trim(),
      startsAt: startIso,
      endsAt: endIso,
    });
    setSavingEvent(false);

    if (res.error || !res.eventId) {
      setError(res.error || 'Etkinlik kaydedilemedi.');
      return;
    }

    setCreatingNewDraft(false);
    setSelectedEventId(res.eventId);
    setNotice(
      creatingNewDraft
        ? 'Yeni Kar Festivali taslağı varsayılan görev ve ödül havuzuyla oluşturuldu.'
        : 'Etkinlik bilgileri güncellendi.'
    );
    await loadDashboard(res.eventId);
    await onFestivalChanged?.();
  };

  const startEditMission = (m: WinterFestivalAdminMission) => {
    setEditingMissionId(m.id);
    setMissionKey(m.missionKey);
    setMissionTitle(m.title);
    setMissionDesc(m.description);
    setMissionPoints(m.points);
    setMissionTargetCount(m.targetCount);
    setMissionActive(m.isActive);
  };

  const resetMissionForm = () => {
    setEditingMissionId(null);
    setMissionKey('send_dm_message');
    setMissionTitle('');
    setMissionDesc('');
    setMissionPoints(30);
    setMissionTargetCount(1);
    setMissionActive(true);
  };

  const handleSaveMission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEvent || savingMission) return;
    setError(null);
    setNotice(null);

    if (!missionTitle.trim()) {
      setError('Görev başlığı boş olamaz.');
      return;
    }

    setSavingMission(true);
    const res = await upsertOfficialWinterFestivalMission({
      eventId: selectedEvent.id,
      missionId: editingMissionId,
      missionKey,
      title: missionTitle.trim(),
      description: missionDesc.trim(),
      points: Math.max(1, Math.round(Number(missionPoints) || 1)),
      targetCount: Math.max(1, Math.round(Number(missionTargetCount) || 1)),
      isActive: missionActive,
    });
    setSavingMission(false);

    if (res.error) {
      setError(res.error);
      return;
    }

    setNotice(
      editingMissionId ? 'Görev güncellendi.' : 'Yeni görev havuza eklendi.'
    );
    resetMissionForm();
    await loadDashboard(selectedEvent.id);
  };

  const handleToggleMissionActive = async (m: WinterFestivalAdminMission) => {
    if (!selectedEvent || savingMission) return;
    setError(null);
    setSavingMission(true);
    const res = await upsertOfficialWinterFestivalMission({
      eventId: selectedEvent.id,
      missionId: m.id,
      missionKey: m.missionKey,
      title: m.title,
      description: m.description,
      points: m.points,
      targetCount: m.targetCount,
      isActive: !m.isActive,
    });
    setSavingMission(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    await loadDashboard(selectedEvent.id);
  };

  const handleDeleteMission = async (missionId: string) => {
    if (!selectedEvent || deletingMissionId) return;
    setError(null);
    setNotice(null);
    setDeletingMissionId(missionId);
    const res = await deleteOfficialWinterFestivalMission(missionId);
    setDeletingMissionId(null);

    if (res.error) {
      setError(res.error);
      return;
    }

    if (editingMissionId === missionId) {
      resetMissionForm();
    }
    setNotice('Görev havuzdan kaldırıldı.');
    await loadDashboard(selectedEvent.id);
  };

  const startEditReward = (r: WinterFestivalAdminReward) => {
    setEditingRewardId(r.id);
    setRewardTitle(r.title);
    setRewardDesc(r.description);
    setRewardPointsReq(r.pointsRequired);
  };

  const handleSaveReward = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEvent || !editingRewardId || savingReward) return;
    setError(null);
    setNotice(null);
    setSavingReward(true);
    const res = await upsertOfficialWinterFestivalReward({
      rewardId: editingRewardId,
      title: rewardTitle.trim(),
      description: rewardDesc.trim(),
      pointsRequired: Math.max(1, Math.round(Number(rewardPointsReq) || 1)),
    });
    setSavingReward(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    setEditingRewardId(null);
    setNotice('Ödül eşiği güncellendi.');
    await loadDashboard(selectedEvent.id);
  };

  const handleDistributeMissions = async () => {
    if (!selectedEvent || distributing) return;
    setError(null);
    setNotice(null);
    setDistributing(true);
    const res = await distributeOfficialWinterFestivalMissions(selectedEvent.id);
    setDistributing(false);

    if (res.error) {
      setError(res.error);
      return;
    }

    setNotice(
      res.newlyAssignedUsers > 0
        ? `${res.newlyAssignedUsers} kullanıcıya toplam ${res.newlyAssignedMissions} rastgele görev dağıtıldı.`
        : 'Tüm uygun kullanıcıların görevleri zaten atanmış durumda.'
    );
    await loadDashboard(selectedEvent.id);
    await onFestivalChanged?.();
  };

  const handleConfirmLaunch = async () => {
    if (!selectedEvent || launching) return;
    const trimmedAnnouncement = announcementBody.trim();
    if (!trimmedAnnouncement) {
      setError('Duyuru mesajı boş bırakılamaz.');
      return;
    }

    setError(null);
    setNotice(null);
    setLaunching(true);
    setLaunchResult(null);
    setLaunchProgress({
      sentCount: 0,
      failedCount: 0,
      totalRecipients: totalEligibleRecipients,
    });

    const res = await launchOfficialWinterFestival({
      eventId: selectedEvent.id,
      idempotencyKey: launchKey,
      announcementBody: trimmedAnnouncement,
      onProgress: (prog) => setLaunchProgress(prog),
    });

    setLaunching(false);

    if (res.result) {
      setLaunchResult(res.result);
    }

    if (res.error) {
      setError(res.error);
      return;
    }

    setLaunchModalOpen(false);
    setLaunchKey(createFestivalLaunchIdempotencyKey());
    setNotice(
      `Kar Festivali başlatıldı, görevler dağıtıldı ve ${res.result?.sentCount ?? 0} kullanıcıya @talko duyurusu gönderildi.`
    );
    await loadDashboard(selectedEvent.id);
    await onFestivalChanged?.();
  };

  const handleConfirmEndEvent = async () => {
    if (!selectedEvent || endingEvent) return;
    setError(null);
    setNotice(null);
    setEndingEvent(true);
    const res = await endOfficialWinterFestival(selectedEvent.id);
    setEndingEvent(false);

    if (res.error) {
      setError(res.error);
      return;
    }

    setConfirmEndOpen(false);
    setNotice(
      'Kar Festivali sonlandırıldı. Kullanıcıların kazandığı kozmetikler kalıcı olarak korundu.'
    );
    await loadDashboard(selectedEvent.id);
    await onFestivalChanged?.();
  };

  const activeMissionsCount =
    selectedEvent?.missions.filter((m) => m.isActive).length ?? 0;

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-5">
      {/* Top Event Selector & Refresh */}
      <section className="rounded-2xl border border-sky-200/80 dark:border-sky-900/50 bg-white dark:bg-gray-900 p-4 sm:p-5 space-y-3.5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-500 to-blue-600 text-white flex items-center justify-center shrink-0">
              <Snowflake className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display text-sm sm:text-base font-bold text-gray-900 dark:text-white">
                ❄️ Kar Festivali Yönetimi
              </h2>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                Taslak etkinlikler normal kullanıcılardan gizlidir; yalnızca
                başlatıldığında görünür ve @talko duyurusu gönderilir.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadDashboard(selectedEvent?.id)}
              className="min-h-[38px] px-3 py-1.5 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
              />
              <span>Yenile</span>
            </button>

            <button
              type="button"
              onClick={handleStartNewDraft}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Yeni Taslak</span>
            </button>
          </div>
        </div>

        {events.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {events.map((ev) => {
              const isSelected = !creatingNewDraft && selectedEvent?.id === ev.id;
              return (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => handleSelectEvent(ev)}
                  className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-blue-50 dark:bg-blue-950/50 border-[#0066FF] text-[#0066FF] dark:text-sky-300'
                      : 'bg-gray-50 dark:bg-gray-800/70 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800'
                  }`}
                >
                  <span className="truncate max-w-[180px]">{ev.title}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                      ev.status === 'active'
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                        : ev.status === 'draft'
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                          : 'bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-300'
                    }`}
                  >
                    {ev.status === 'active'
                      ? 'Aktif'
                      : ev.status === 'draft'
                        ? 'Taslak'
                        : 'Bitti'}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-3 flex items-start gap-2 text-xs text-red-700 dark:text-red-300"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/30 p-3 flex items-start gap-2 text-xs text-emerald-800 dark:text-emerald-200"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{notice}</span>
          </div>
        )}
      </section>

      {/* Selected Event Stats + Lifecycle Actions */}
      {selectedEvent && !creatingNewDraft && (
        <section className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 sm:p-5 space-y-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                  Etkinlik Durumu
                </span>
                <span
                  className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                    selectedEvent.status === 'active'
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                      : selectedEvent.status === 'draft'
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                        : 'bg-gray-200 text-gray-700 dark:bg-gray-800 dark:text-gray-300'
                  }`}
                >
                  {selectedEvent.status === 'active'
                    ? 'Yayında (Aktif)'
                    : selectedEvent.status === 'draft'
                      ? 'Taslak (Yalnızca @talko görür)'
                      : 'Sona Erdi'}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedEvent.status === 'draft' && (
                <button
                  type="button"
                  disabled={activeMissionsCount < 3 || launching}
                  onClick={() => {
                    setLaunchResult(null);
                    setError(null);
                    setLaunchModalOpen(true);
                  }}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 shadow-xs transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Megaphone className="w-4 h-4" />
                  <span>Etkinliği Başlat ve Duyur</span>
                </button>
              )}

              {selectedEvent.status === 'active' && (
                <>
                  <button
                    type="button"
                    disabled={distributing}
                    onClick={() => void handleDistributeMissions()}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/50 dark:hover:bg-sky-900/50 border border-sky-200 dark:border-sky-800 text-[#0066FF] dark:text-sky-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {distributing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Shuffle className="w-3.5 h-3.5" />
                    )}
                    <span>Eksik Kullanıcılara Görev Dağıt</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setConfirmEndOpen(true)}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl bg-red-50 hover:bg-red-100 dark:bg-red-950/30 dark:hover:bg-red-950/50 border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Square className="w-3.5 h-3.5" />
                    <span>Etkinliği Bitir</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {selectedEvent.status === 'draft' && activeMissionsCount < 3 && (
            <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
              Etkinliği başlatabilmek için görev havuzunda en az 3 aktif görev
              bulunmalıdır (şu an {activeMissionsCount}).
            </p>
          )}

          {/* Live / Historical Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <div className="rounded-xl bg-slate-50 dark:bg-gray-800/70 border border-gray-200/70 dark:border-gray-700/70 p-3">
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                Katılımcı
              </p>
              <p className="font-display text-lg font-extrabold text-gray-900 dark:text-white tabular-nums">
                {selectedEvent.stats.participantCount}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-gray-800/70 border border-gray-200/70 dark:border-gray-700/70 p-3">
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                Dağıtılan Görev
              </p>
              <p className="font-display text-lg font-extrabold text-gray-900 dark:text-white tabular-nums">
                {selectedEvent.stats.assignedMissionsCount}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-gray-800/70 border border-gray-200/70 dark:border-gray-700/70 p-3">
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                Tamamlanan
              </p>
              <p className="font-display text-lg font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {selectedEvent.stats.completedMissionsCount}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-gray-800/70 border border-gray-200/70 dark:border-gray-700/70 p-3">
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                Verilen Puan
              </p>
              <p className="font-display text-lg font-extrabold text-[#0066FF] dark:text-sky-400 tabular-nums">
                {selectedEvent.stats.totalPointsAwarded}
              </p>
            </div>
            <div className="col-span-2 sm:col-span-1 rounded-xl bg-slate-50 dark:bg-gray-800/70 border border-gray-200/70 dark:border-gray-700/70 p-3">
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                Ödül Talebi
              </p>
              <p className="font-display text-lg font-extrabold text-gray-900 dark:text-white tabular-nums">
                {selectedEvent.stats.totalClaimsCount}
              </p>
            </div>
          </div>

          {confirmEndOpen && (
            <div className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50/80 dark:bg-red-950/30 p-3.5 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-red-800 dark:text-red-200 font-medium">
                Etkinlik bitirildiğinde yeni görev ilerlemesi durdurulur; kazanılmış
                kozmetikler kullanıcılarda kalıcı olarak kalır. Onaylıyor musunuz?
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={endingEvent}
                  onClick={() => setConfirmEndOpen(false)}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-xs font-semibold text-gray-700 dark:text-gray-200 cursor-pointer"
                >
                  Vazgeç
                </button>
                <button
                  type="button"
                  disabled={endingEvent}
                  onClick={() => void handleConfirmEndEvent()}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {endingEvent && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Evet, Etkinliği Bitir</span>
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Event Metadata Form */}
      <form
        onSubmit={handleSaveEvent}
        className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 sm:p-5 space-y-4 shadow-xs"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#0066FF] dark:text-sky-400" />
            <h3 className="font-display text-sm font-bold text-gray-900 dark:text-white">
              {creatingNewDraft
                ? 'Yeni Etkinlik Taslağı Oluştur'
                : 'Etkinlik Bilgileri'}
            </h3>
          </div>
          {selectedEvent && !creatingNewDraft && (
            <span className="text-[11px] text-gray-400 dark:text-gray-500">
              ID: {selectedEvent.id.slice(0, 8)}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="sm:col-span-2 space-y-1">
            <label
              htmlFor="festival-title-input"
              className="block text-xs font-semibold text-gray-700 dark:text-gray-300"
            >
              Etkinlik Adı
            </label>
            <input
              id="festival-title-input"
              type="text"
              required
              maxLength={100}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-[#0066FF] outline-none"
            />
          </div>

          <div className="sm:col-span-2 space-y-1">
            <label
              htmlFor="festival-desc-input"
              className="block text-xs font-semibold text-gray-700 dark:text-gray-300"
            >
              Etkinlik Açıklaması
            </label>
            <textarea
              id="festival-desc-input"
              rows={2}
              maxLength={500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-[#0066FF] outline-none resize-y"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="festival-starts-at"
              className="block text-xs font-semibold text-gray-700 dark:text-gray-300"
            >
              Başlangıç Tarihi
            </label>
            <input
              id="festival-starts-at"
              type="datetime-local"
              required
              value={startsAtInput}
              onChange={(e) => setStartsAtInput(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-[#0066FF] outline-none"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="festival-ends-at"
              className="block text-xs font-semibold text-gray-700 dark:text-gray-300"
            >
              Bitiş Tarihi
            </label>
            <input
              id="festival-ends-at"
              type="datetime-local"
              required
              value={endsAtInput}
              onChange={(e) => setEndsAtInput(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-[#0066FF] outline-none"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2">
          <button
            type="submit"
            disabled={savingEvent}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {savingEvent && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {creatingNewDraft ? 'Taslak Oluştur' : 'Etkinliği Kaydet'}
            </span>
          </button>
        </div>
      </form>

      {/* Mission Pool & Rewards Managers */}
      {selectedEvent && !creatingNewDraft && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Mission Pool */}
          <section className="lg:col-span-7 rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 sm:p-5 space-y-4 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold text-gray-900 dark:text-white">
                  Görev Havuzu ({selectedEvent.missions.length})
                </h3>
                <p className="text-[11px] text-gray-500 dark:text-gray-400">
                  Aktif görevlerden her kullanıcıya rastgele 3 görev atanır.
                </p>
              </div>
              <span className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/50 text-[11px] font-bold text-[#0066FF] dark:text-sky-300 tabular-nums">
                {activeMissionsCount} aktif
              </span>
            </div>

            <div className="space-y-2">
              {selectedEvent.missions.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-xl border p-3 space-y-1.5 ${
                    m.isActive
                      ? 'border-gray-200/80 dark:border-gray-800 bg-slate-50/70 dark:bg-gray-800/40'
                      : 'border-dashed border-gray-200 dark:border-gray-800 bg-gray-50/40 dark:bg-gray-900 opacity-70'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-xs sm:text-sm font-bold text-gray-900 dark:text-white">
                          {m.title}
                        </p>
                        <span className="px-1.5 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 text-[10px] font-bold text-[#0066FF] dark:text-sky-300 tabular-nums">
                          +{m.points} KP
                        </span>
                        <span className="px-1.5 py-0.5 rounded-md bg-gray-200/70 dark:bg-gray-700 text-[10px] font-semibold text-gray-700 dark:text-gray-300 tabular-nums">
                          Hedef: {m.targetCount}
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                        {m.description}
                      </p>
                      <p className="text-[10.5px] text-gray-400 dark:text-gray-500 mt-1 tabular-nums">
                        Doğrulama: {MISSION_KEY_META[m.missionKey]?.label} • Atanan:{' '}
                        {m.assignedCount} • Tamamlanan: {m.completedCount}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleToggleMissionActive(m)}
                        disabled={savingMission}
                        className={`min-h-[32px] px-2 rounded-lg text-[11px] font-semibold cursor-pointer ${
                          m.isActive
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
                        }`}
                      >
                        {m.isActive ? 'Aktif' : 'Pasif'}
                      </button>
                      <button
                        type="button"
                        onClick={() => startEditMission(m)}
                        aria-label="Görevi düzenle"
                        className="min-w-[32px] min-h-[32px] rounded-lg flex items-center justify-center text-gray-500 hover:text-[#0066FF] hover:bg-blue-50 dark:hover:bg-gray-800 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={deletingMissionId === m.id}
                        onClick={() => void handleDeleteMission(m.id)}
                        aria-label="Görevi sil"
                        className="min-w-[32px] min-h-[32px] rounded-lg flex items-center justify-center text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Add / Edit Mission Form */}
            <form
              onSubmit={handleSaveMission}
              className="pt-3 border-t border-gray-100 dark:border-gray-800 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-gray-800 dark:text-gray-200">
                  {editingMissionId ? 'Görevi Düzenle' : 'Havuza Yeni Görev Ekle'}
                </p>
                {editingMissionId && (
                  <button
                    type="button"
                    onClick={resetMissionForm}
                    className="text-[11px] font-semibold text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 cursor-pointer"
                  >
                    Yeni Göreve Geç
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="sm:col-span-2 space-y-1">
                  <label className="block text-[11px] font-semibold text-gray-600 dark:text-gray-400">
                    Gerçek Eylem Doğrulaması
                  </label>
                  <select
                    value={missionKey}
                    onChange={(e) =>
                      setMissionKey(e.target.value as WinterFestivalMissionKey)
                    }
                    className="w-full h-10 px-3 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#0066FF]"
                  >
                    {MISSION_KEYS_LIST.map((k) => (
                      <option key={k} value={k}>
                        {MISSION_KEY_META[k].label}
                      </option>
                    ))}
                  </select>
                  <p className="text-[10.5px] text-gray-400 dark:text-gray-500">
                    {MISSION_KEY_META[missionKey].verificationHint}
                  </p>
                </div>

                <div className="sm:col-span-2 space-y-1">
                  <label className="block text-[11px] font-semibold text-gray-600 dark:text-gray-400">
                    Görev Başlığı
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={missionTitle}
                    onChange={(e) => setMissionTitle(e.target.value)}
                    placeholder="Örn: Kış selamı gönder"
                    className="w-full h-10 px-3 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#0066FF]"
                  />
                </div>

                <div className="sm:col-span-2 space-y-1">
                  <label className="block text-[11px] font-semibold text-gray-600 dark:text-gray-400">
                    Görev Açıklaması
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    value={missionDesc}
                    onChange={(e) => setMissionDesc(e.target.value)}
                    placeholder="Örn: Bir arkadaşına mesaj göndererek festival puanı kazan."
                    className="w-full h-10 px-3 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#0066FF]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-gray-600 dark:text-gray-400">
                    Kar Puanı
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    value={missionPoints}
                    onChange={(e) => setMissionPoints(Number(e.target.value))}
                    className="w-full h-10 px-3 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#0066FF]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-gray-600 dark:text-gray-400">
                    Hedef Sayısı
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={missionTargetCount}
                    onChange={(e) =>
                      setMissionTargetCount(Number(e.target.value))
                    }
                    className="w-full h-10 px-3 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#0066FF]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-gray-700 dark:text-gray-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={missionActive}
                    onChange={(e) => setMissionActive(e.target.checked)}
                    className="rounded border-gray-300 text-[#0066FF] focus:ring-[#0066FF]"
                  />
                  <span>Dağıtımda aktif</span>
                </label>

                <button
                  type="submit"
                  disabled={savingMission}
                  className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {savingMission ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {editingMissionId ? 'Görevi Güncelle' : 'Görev Ekle'}
                  </span>
                </button>
              </div>
            </form>
          </section>

          {/* Cosmetic Reward Thresholds */}
          <section className="lg:col-span-5 rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 sm:p-5 space-y-3.5 shadow-xs">
            <div className="flex items-center gap-2">
              <Gift className="w-4 h-4 text-[#0066FF] dark:text-sky-400" />
              <div>
                <h3 className="font-display text-sm font-bold text-gray-900 dark:text-white">
                  Ödül Eşikleri (4 Kalıcı Kozmetik)
                </h3>
                <p className="text-[11px] text-gray-500 dark:text-gray-400">
                  Puan eşiklerini ve açıklamaları düzenleyebilirsiniz.
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              {selectedEvent.rewards.map((reward) => {
                const catalog = getCosmeticCatalogEntry(reward.cosmeticCode);
                const isEditing = editingRewardId === reward.id;
                return (
                  <div
                    key={reward.id}
                    className="rounded-xl border border-gray-200/80 dark:border-gray-800 bg-slate-50/70 dark:bg-gray-800/40 p-3 space-y-2"
                  >
                    <div className="flex items-center gap-2.5">
                      {catalog && (
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewReward({
                              cosmeticCode: reward.cosmeticCode,
                              cosmeticSlot: reward.cosmeticSlot,
                              title: reward.title,
                              description: reward.description,
                              pointsRequired: reward.pointsRequired,
                            })
                          }
                          aria-label={`${reward.title} ödülünü önizle`}
                          title="Talko profilinde önizle"
                          className="group relative w-10 h-10 rounded-lg overflow-hidden shrink-0 border border-gray-200 dark:border-gray-700 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#0066FF]"
                        >
                          <img
                            src={catalog.imageUrl}
                            alt={reward.title}
                            referrerPolicy="no-referrer"
                            draggable={false}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-150"
                          />
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </span>
                        </button>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-bold text-gray-900 dark:text-white truncate">
                            {reward.title}
                          </p>
                          <span className="text-xs font-extrabold text-[#0066FF] dark:text-sky-400 tabular-nums shrink-0">
                            {reward.pointsRequired} KP
                          </span>
                        </div>
                        <p className="text-[10.5px] text-gray-500 dark:text-gray-400 truncate">
                          {catalog?.slotLabel} • Talep eden: {reward.claimsCount}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewReward({
                            cosmeticCode: reward.cosmeticCode,
                            cosmeticSlot: reward.cosmeticSlot,
                            title: reward.title,
                            description: reward.description,
                            pointsRequired: reward.pointsRequired,
                          })
                        }
                        aria-label={`${reward.title} ödülünü önizle`}
                        title="Talko profilinde önizle"
                        className="min-w-[32px] min-h-[32px] rounded-lg flex items-center justify-center text-gray-500 hover:text-[#0066FF] hover:bg-blue-50 dark:text-gray-400 dark:hover:text-sky-400 dark:hover:bg-gray-800 cursor-pointer shrink-0 transition-colors"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          isEditing
                            ? setEditingRewardId(null)
                            : startEditReward(reward)
                        }
                        aria-label="Ödülü düzenle"
                        className="min-w-[32px] min-h-[32px] rounded-lg flex items-center justify-center text-gray-500 hover:text-[#0066FF] hover:bg-blue-50 dark:hover:bg-gray-800 cursor-pointer shrink-0"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {isEditing && (
                      <form
                        onSubmit={handleSaveReward}
                        className="pt-2 border-t border-gray-200 dark:border-gray-700 space-y-2"
                      >
                        <input
                          type="text"
                          required
                          value={rewardTitle}
                          onChange={(e) => setRewardTitle(e.target.value)}
                          placeholder="Ödül başlığı"
                          className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs text-gray-900 dark:text-white outline-none"
                        />
                        <input
                          type="text"
                          value={rewardDesc}
                          onChange={(e) => setRewardDesc(e.target.value)}
                          placeholder="Açıklama"
                          className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs text-gray-900 dark:text-white outline-none"
                        />
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] font-semibold text-gray-600 dark:text-gray-400">
                              Gereken KP:
                            </span>
                            <input
                              type="number"
                              min={1}
                              max={10000}
                              value={rewardPointsReq}
                              onChange={(e) =>
                                setRewardPointsReq(Number(e.target.value))
                              }
                              className="w-20 h-8 px-2 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs text-gray-900 dark:text-white outline-none"
                            />
                          </div>
                          <button
                            type="submit"
                            disabled={savingReward}
                            className="min-h-[32px] px-3 rounded-lg bg-[#0066FF] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            {savingReward ? 'Kaydediliyor...' : 'Kaydet'}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* Launch Modal with Editable @talko Announcement & Live Preview */}
      {launchModalOpen && selectedEvent && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/55 backdrop-blur-xs"
          onClick={() => !launching && setLaunchModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="launch-festival-modal-title"
        >
          <div
            className="w-full sm:max-w-2xl max-h-[92dvh] flex flex-col bg-white dark:bg-gray-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-800 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Megaphone className="w-4 h-4 text-[#0066FF] shrink-0" />
                <h3
                  id="launch-festival-modal-title"
                  className="font-display text-sm sm:text-base font-bold text-gray-900 dark:text-white truncate"
                >
                  Kar Festivali’ni Başlat ve @talko Duyurusu Gönder
                </h3>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto talko-scroll p-5 space-y-4">
              <div className="rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900/50 p-3 flex items-start gap-2.5 text-xs text-sky-900 dark:text-sky-200">
                <Users className="w-4 h-4 shrink-0 mt-0.5 text-[#0066FF] dark:text-sky-400" />
                <p>
                  Bu işlem <strong>atomiktir</strong>: Etkinliği aktif hale
                  getirir, <strong>{totalEligibleRecipients}</strong> uygun
                  kullanıcıya rastgele 3 görev dağıtır ve aşağıdaki resmî @talko
                  duyurusu ile tıklanabilir festival bağlantısını gönderir.
                </p>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="festival-launch-announcement"
                  className="block text-xs font-bold text-gray-800 dark:text-gray-200"
                >
                  Düzenlenebilir @talko Duyuru Metni
                </label>
                <textarea
                  id="festival-launch-announcement"
                  rows={8}
                  maxLength={3000}
                  disabled={launching}
                  value={announcementBody}
                  onChange={(e) => setAnnouncementBody(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs sm:text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-[#0066FF] outline-none resize-y"
                />
              </div>

              {/* Preview */}
              <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-slate-50 dark:bg-gray-950 overflow-hidden">
                <div className="px-3.5 py-2 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 flex items-center gap-2">
                  <div className="w-7 h-7 rounded-full bg-blue-100 dark:bg-blue-900/40 flex items-center justify-center overflow-hidden">
                    <UserAvatar
                      src={ownProfile?.avatar_url}
                      alt="Talko"
                      iconClassName="w-3.5 h-3.5"
                    />
                  </div>
                  <span className="text-xs font-bold text-gray-900 dark:text-white">
                    {ownProfile?.display_name || 'Talko'}
                  </span>
                  <OfficialBadge isOfficial size="xs" />
                </div>

                <div className="p-3.5">
                  <div className="max-w-[92%] rounded-2xl rounded-bl-sm bg-white dark:bg-gray-800 border border-gray-200/80 dark:border-gray-700 p-3.5 space-y-2.5 shadow-xs">
                    <FormattedAnnouncementText text={announcementBody} />
                    <div className="rounded-xl border border-sky-300/70 dark:border-sky-700/60 bg-gradient-to-r from-sky-50 via-blue-50 to-indigo-50 dark:from-sky-950/60 dark:via-blue-950/50 dark:to-indigo-950/50 p-2.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-[#0066FF] text-white flex items-center justify-center shrink-0">
                          <Snowflake className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-gray-900 dark:text-white truncate">
                            {selectedEvent.title}
                          </p>
                          <p className="text-[10.5px] text-[#0066FF] dark:text-sky-300 font-semibold">
                            Kar Festivaline Katıl →
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {launching && launchProgress && (
                <div className="rounded-xl border border-blue-200 dark:border-blue-900/50 bg-blue-50/80 dark:bg-blue-950/30 p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#0066FF] dark:text-sky-300">
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Festival başlatılıyor ve duyuru iletiliyor...
                    </span>
                    <span className="tabular-nums">
                      {launchProgress.sentCount + launchProgress.failedCount} /{' '}
                      {launchProgress.totalRecipients}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-blue-100 dark:bg-blue-900/60 overflow-hidden">
                    <div
                      className="h-full bg-[#0066FF] transition-all duration-300"
                      style={{
                        width: `${
                          launchProgress.totalRecipients > 0
                            ? Math.min(
                                100,
                                Math.round(
                                  ((launchProgress.sentCount +
                                    launchProgress.failedCount) /
                                    launchProgress.totalRecipients) *
                                    100
                                )
                              )
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {launchResult && launchResult.failedCount > 0 && (
                <div className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-800 dark:text-amber-200">
                  {launchResult.sentCount} gönderildi, {launchResult.failedCount}{' '}
                  teslimat başarısız oldu.
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-gray-100 dark:border-gray-800 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={launching}
                onClick={() => setLaunchModalOpen(false)}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-semibold text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer disabled:opacity-50"
              >
                Vazgeç
              </button>
              <button
                type="button"
                disabled={launching || !announcementBody.trim()}
                onClick={() => void handleConfirmLaunch()}
                className="min-h-[42px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {launching ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span>Başlat ve Duyuruyu Gönder</span>
              </button>
            </div>
          </div>
        </div>
      )}
      <WinterRewardPreviewModal
        open={Boolean(previewReward)}
        reward={previewReward}
        allRewards={
          selectedEvent?.rewards.map((r) => ({
            cosmeticCode: r.cosmeticCode,
            cosmeticSlot: r.cosmeticSlot,
            title: r.title,
            description: r.description,
            pointsRequired: r.pointsRequired,
          })) ?? []
        }
        profile={ownProfile}
        userEmail={userEmail}
        verifiedBadgeUrl={verifiedBadgeUrl}
        isDraftPreview={selectedEvent?.status === 'draft'}
        onSelectReward={setPreviewReward}
        onClose={() => setPreviewReward(null)}
      />
    </div>
  );
};
