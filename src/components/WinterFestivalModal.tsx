import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Eye,
  Gift,
  Lock,
  RefreshCw,
  Snowflake,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import {
  claimWinterFestivalReward,
  fetchMyWinterFestivalState,
  getCosmeticCatalogEntry,
  MISSION_KEY_META,
  WINTER_FESTIVAL_HERO_IMAGE_URL,
} from '../lib/winterFestival';
import type { ProfileRecord, WinterFestivalUserState } from '../types/talko';
import {
  WinterRewardPreviewModal,
  type WinterRewardPreviewItem,
} from './WinterRewardPreviewModal';

interface WinterFestivalModalProps {
  open: boolean;
  targetEventId?: string | null;
  initialState?: WinterFestivalUserState | null;
  ownProfile?: ProfileRecord | null;
  userEmail?: string | null;
  verifiedBadgeUrl?: string | null;
  onClose: () => void;
  onStateUpdated?: (next: WinterFestivalUserState) => void;
  onOpenInventory?: () => void;
  onCosmeticUnlocked?: () => Promise<void> | void;
}

function formatRemainingCountdown(
  endsAtIso: string,
  status: 'active' | 'ended',
  nowMs: number
): { label: string; expired: boolean } {
  if (status === 'ended') {
    return { label: 'Etkinlik Sona Erdi', expired: true };
  }
  const endMs = Date.parse(endsAtIso);
  if (!Number.isFinite(endMs)) {
    return { label: 'Süre Belirtilmedi', expired: false };
  }
  const diffMs = endMs - nowMs;
  if (diffMs <= 0) {
    return { label: 'Süre Doldu', expired: true };
  }
  const totalMinutes = Math.floor(diffMs / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return { label: `${days}g ${hours}s ${minutes}dk kaldı`, expired: false };
  }
  if (hours > 0) {
    return { label: `${hours}s ${minutes}dk kaldı`, expired: false };
  }
  return { label: `${Math.max(1, minutes)}dk kaldı`, expired: false };
}

export const WinterFestivalModal: React.FC<WinterFestivalModalProps> = ({
  open,
  targetEventId = null,
  initialState = null,
  ownProfile = null,
  userEmail = null,
  verifiedBadgeUrl = null,
  onClose,
  onStateUpdated,
  onOpenInventory,
  onCosmeticUnlocked,
}) => {
  const [state, setState] = useState<WinterFestivalUserState>(
    () =>
      initialState ?? {
        event: null,
        totalPoints: 0,
        missions: [],
        rewards: [],
        ownedCosmetics: [],
      }
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [claimNotice, setClaimNotice] = useState<string | null>(null);
  const [claimingRewardId, setClaimingRewardId] = useState<string | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [failedRewardImages, setFailedRewardImages] = useState<
    Record<string, boolean>
  >({});
  const [previewReward, setPreviewReward] =
    useState<WinterRewardPreviewItem | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const loadFestivalState = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
      }
      setError(null);
      const res = await fetchMyWinterFestivalState(targetEventId);
      if (!silent) {
        setLoading(false);
      }
      if (res.error) {
        setError(res.error);
        return;
      }
      setState(res.state);
      onStateUpdated?.(res.state);
    },
    [onStateUpdated, targetEventId]
  );

  useEffect(() => {
    if (!open) {
      setPreviewReward(null);
      return;
    }
    setClaimNotice(null);
    setError(null);
    if (initialState && (!targetEventId || initialState.event?.id === targetEventId)) {
      setState(initialState);
    }
    void loadFestivalState(Boolean(initialState?.event));
  }, [open, targetEventId, initialState, loadFestivalState]);

  useEffect(() => {
    if (!open) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (previewReward) return;
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose, previewReward]);

  if (!open) return null;

  const event = state.event;
  const countdown = event
    ? formatRemainingCountdown(event.endsAt, event.status, nowMs)
    : null;
  const completedMissionsCount = state.missions.filter((m) => m.isCompleted).length;

  const handleClaimReward = async (rewardId: string) => {
    if (!event || claimingRewardId) return;
    setClaimingRewardId(rewardId);
    setError(null);
    setClaimNotice(null);

    const res = await claimWinterFestivalReward({
      eventId: event.id,
      rewardId,
    });

    setClaimingRewardId(null);

    if (!res.ok) {
      setError(res.error || 'Ödül talep edilemedi.');
      return;
    }

    setClaimNotice(
      `${res.rewardTitle || 'Kış ödülü'} kalıcı olarak envanterine eklendi!`
    );
    await loadFestivalState(true);
    await onCosmeticUnlocked?.();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/55 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="winter-festival-modal-title"
    >
      <div
        className="w-full sm:max-w-4xl max-h-[92dvh] flex flex-col bg-slate-50 dark:bg-[#0B1322] rounded-t-2xl sm:rounded-2xl shadow-2xl border border-sky-200/60 dark:border-sky-900/50 overflow-hidden transition-colors"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Bar */}
        <div className="h-14 shrink-0 px-4 sm:px-5 bg-white dark:bg-gray-900 border-b border-gray-200/80 dark:border-gray-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-500 to-blue-600 text-white flex items-center justify-center shadow-xs shrink-0">
              <Snowflake className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="winter-festival-modal-title"
                className="font-display text-sm sm:text-base font-bold text-gray-900 dark:text-white truncate"
              >
                ❄️ Kar Festivali
              </h2>
              <p className="text-[11px] text-sky-600 dark:text-sky-400 font-medium truncate">
                Görevleri tamamla, kalıcı kış ödülleri kazan
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadFestivalState(false)}
              aria-label="Kar Festivali verilerini yenile"
              className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-gray-500 hover:text-[#0066FF] dark:text-gray-400 dark:hover:text-sky-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Kar Festivali penceresini kapat"
              className="min-w-[44px] min-h-[44px] -mr-1.5 flex items-center justify-center rounded-full text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto talko-scroll p-4 sm:p-5 space-y-5">
          {loading && !event ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-gray-500 dark:text-gray-400">
              <Snowflake className="w-7 h-7 animate-spin text-sky-500" />
              <span className="text-xs font-medium">
                Kar Festivali yükleniyor...
              </span>
            </div>
          ) : !event ? (
            <div className="rounded-2xl border border-sky-200/70 dark:border-sky-900/50 bg-white dark:bg-gray-900 p-8 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 flex items-center justify-center mx-auto">
                <Snowflake className="w-6 h-6" />
              </div>
              <h3 className="font-display text-base font-bold text-gray-900 dark:text-white">
                Şu anda aktif bir Kar Festivali bulunmuyor
              </h3>
              <p className="text-xs leading-relaxed text-gray-500 dark:text-gray-400 max-w-sm mx-auto">
                Yeni festival başladığında @talko resmî hesabı üzerinden duyuru
                yapılacak ve buradan katılabileceksiniz.
              </p>
            </div>
          ) : (
            <>
              {/* Hero Banner */}
              <section className="relative rounded-2xl overflow-hidden border border-sky-300/60 dark:border-sky-800/60 bg-gradient-to-br from-[#0B2245] via-[#123D78] to-[#1D6FE8] text-white shadow-md">
                {!heroImgFailed && (
                  <img
                    src={WINTER_FESTIVAL_HERO_IMAGE_URL}
                    alt={event.title}
                    referrerPolicy="no-referrer"
                    draggable={false}
                    onError={() => setHeroImgFailed(true)}
                    className="absolute inset-0 w-full h-full object-cover opacity-55"
                  />
                )}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-r from-[#07162E]/90 via-[#0A2247]/78 to-[#0B2245]/60"
                />

                <div className="relative z-10 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div className="space-y-2 max-w-xl">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-bold ${
                          event.status === 'active'
                            ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-300/35'
                            : 'bg-slate-900/55 text-slate-200 border border-white/20'
                        }`}
                      >
                        <Snowflake className="w-3 h-3" />
                        {event.status === 'active'
                          ? 'Aktif Etkinlik'
                          : 'Etkinlik Tamamlandı'}
                      </span>

                      {countdown && (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-950/45 border border-white/20 text-[11px] font-semibold text-sky-100 tabular-nums">
                          <Clock className="w-3 h-3 text-sky-300" />
                          {countdown.label}
                        </span>
                      )}
                    </div>

                    <h3 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-white">
                      {event.title}
                    </h3>
                    {event.description && (
                      <p className="text-xs sm:text-sm text-sky-100/90 leading-relaxed">
                        {event.description}
                      </p>
                    )}
                  </div>

                  {/* Snow Points Summary */}
                  <div className="shrink-0 rounded-2xl bg-slate-950/55 backdrop-blur-xs border border-sky-200/25 px-4 py-3 flex sm:flex-col items-center sm:items-end justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sky-200 uppercase tracking-wider">
                      <Trophy className="w-3.5 h-3.5 text-amber-300" />
                      <span>Kar Puanın</span>
                    </div>
                    <p className="font-display text-2xl sm:text-3xl font-extrabold text-white tabular-nums leading-none">
                      {state.totalPoints}
                      <span className="ml-1 text-xs font-bold text-sky-300">
                        KP
                      </span>
                    </p>
                  </div>
                </div>
              </section>

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-3 flex items-start gap-2 text-xs text-red-700 dark:text-red-300"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {claimNotice && (
                <div
                  role="status"
                  className="rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/30 p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-800 dark:text-emerald-200"
                >
                  <span className="inline-flex items-center gap-2 font-semibold">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    {claimNotice}
                  </span>
                  {onOpenInventory && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenInventory();
                      }}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      Envanterde Kullan
                    </button>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Left: User's Assigned 3 Missions */}
                <section className="lg:col-span-6 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="font-display text-sm sm:text-base font-bold text-gray-900 dark:text-white">
                        Kişisel Görevlerin
                      </h4>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400">
                        Sana özel seçilmiş görevleri tamamlayarak puan topla.
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 text-xs font-bold tabular-nums">
                      {completedMissionsCount} / {state.missions.length}
                    </span>
                  </div>

                  {state.missions.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-5 text-center space-y-1.5">
                      <p className="text-xs font-semibold text-gray-700 dark:text-gray-200">
                        {event.status === 'ended'
                          ? 'Bu etkinlik için görev kaydınız bulunmuyor.'
                          : 'Görevlerin hazırlanıyor'}
                      </p>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400">
                        Yenile düğmesine dokunarak görevlerini kontrol edebilirsin.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {state.missions.map((mission) => {
                        const target = Math.max(1, mission.targetCount);
                        const progress = Math.min(target, mission.progressCount);
                        const pct = Math.round((progress / target) * 100);
                        const meta = MISSION_KEY_META[mission.missionKey];

                        return (
                          <article
                            key={mission.id}
                            className={`rounded-2xl border p-4 space-y-2.5 transition-colors ${
                              mission.isCompleted
                                ? 'border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/65 dark:bg-emerald-950/20'
                                : 'border-gray-200/80 dark:border-gray-800 bg-white dark:bg-gray-900'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2.5">
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <h5 className="font-display text-sm font-bold text-gray-900 dark:text-white">
                                    {mission.title}
                                  </h5>
                                  {mission.isCompleted && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-bold">
                                      <CheckCircle2 className="w-3 h-3" />
                                      Tamamlandı
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs text-gray-600 dark:text-gray-300 leading-relaxed">
                                  {mission.description}
                                </p>
                              </div>

                              <span className="shrink-0 px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/60 border border-sky-200/80 dark:border-sky-800/60 text-xs font-extrabold text-[#0066FF] dark:text-sky-300 tabular-nums">
                                +{mission.pointsReward} KP
                              </span>
                            </div>

                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px] font-semibold text-gray-500 dark:text-gray-400 tabular-nums">
                                <span>{meta?.label ?? 'Görev İlerlemesi'}</span>
                                <span>
                                  {progress} / {target}
                                </span>
                              </div>
                              <div className="h-2 rounded-full bg-slate-100 dark:bg-gray-800 overflow-hidden">
                                <div
                                  className={`h-full transition-all duration-300 ${
                                    mission.isCompleted
                                      ? 'bg-emerald-500'
                                      : 'bg-gradient-to-r from-[#0066FF] to-sky-400'
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* Right: 4 Cosmetic Reward Tiers */}
                <section className="lg:col-span-6 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="font-display text-sm sm:text-base font-bold text-gray-900 dark:text-white">
                        Kalıcı Kış Ödülleri
                      </h4>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400">
                        Kazandığın kozmetikler Profilim → Envanter bölümüne kalıcı eklenir.
                      </p>
                    </div>
                    {onOpenInventory && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenInventory();
                        }}
                        className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold text-[#0066FF] dark:text-sky-400 hover:bg-blue-50 dark:hover:bg-sky-950/40 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Envanterim →
                      </button>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    {state.rewards.map((reward) => {
                      const catalog = getCosmeticCatalogEntry(reward.cosmeticCode);
                      const imgFailed = Boolean(
                        failedRewardImages[reward.cosmeticCode]
                      );
                      const canClaim =
                        state.totalPoints >= reward.pointsRequired &&
                        !reward.isClaimed &&
                        !reward.isOwned;
                      const isClaimingThis = claimingRewardId === reward.id;
                      const missingPoints = Math.max(
                        0,
                        reward.pointsRequired - state.totalPoints
                      );

                      return (
                        <article
                          key={reward.id}
                          className={`rounded-2xl border p-3.5 flex items-center gap-3.5 transition-colors ${
                            reward.isOwned || reward.isClaimed
                              ? 'border-sky-300/75 dark:border-sky-700/60 bg-gradient-to-r from-sky-50/80 to-white dark:from-sky-950/30 dark:to-gray-900'
                              : canClaim
                                ? 'border-[#0066FF]/60 bg-blue-50/50 dark:bg-blue-950/25'
                                : 'border-gray-200/80 dark:border-gray-800 bg-white dark:bg-gray-900'
                          }`}
                        >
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
                            aria-label={`${reward.title} ödülünü Talko profilinde önizle`}
                            title="Talko profilinde önizle"
                            className="group relative w-14 h-14 rounded-xl overflow-hidden bg-slate-900/20 shrink-0 ring-1 ring-gray-200 dark:ring-gray-700 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#0066FF]"
                          >
                            {catalog && !imgFailed ? (
                              <img
                                src={catalog.imageUrl}
                                alt={reward.title}
                                referrerPolicy="no-referrer"
                                draggable={false}
                                onError={() =>
                                  setFailedRewardImages((prev) => ({
                                    ...prev,
                                    [reward.cosmeticCode]: true,
                                  }))
                                }
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-150"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-sky-500 to-indigo-600 text-white">
                                <Gift className="w-5 h-5" />
                              </div>
                            )}
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white"
                            >
                              <Eye className="w-4 h-4" />
                            </span>
                          </button>

                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h5 className="font-display text-xs sm:text-sm font-bold text-gray-900 dark:text-white truncate">
                                {reward.title}
                              </h5>
                              {catalog && (
                                <span className="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-gray-800 text-[10px] font-semibold text-gray-600 dark:text-gray-300">
                                  {catalog.slotLabel}
                                </span>
                              )}
                            </div>

                            <p className="text-[11px] text-gray-500 dark:text-gray-400 leading-snug line-clamp-2">
                              {reward.description}
                            </p>

                            <p className="text-[11px] font-bold text-[#0066FF] dark:text-sky-400 tabular-nums">
                              Gereken: {reward.pointsRequired} Kar Puanı
                            </p>
                          </div>

                          <div className="shrink-0 flex items-center gap-1.5">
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
                              aria-label={`${reward.title} ödülünü Talko profilinde önizle`}
                              title="Talko profilinde önizle"
                              className="min-w-[36px] min-h-[36px] rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 hover:bg-blue-50 dark:hover:bg-sky-950/50 text-gray-500 hover:text-[#0066FF] dark:text-gray-300 dark:hover:text-sky-300 flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <Eye className="w-4 h-4" />
                            </button>

                            {reward.isClaimed || reward.isOwned ? (
                              <span className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Kazanıldı</span>
                              </span>
                            ) : canClaim ? (
                              <button
                                type="button"
                                disabled={Boolean(claimingRewardId)}
                                onClick={() => void handleClaimReward(reward.id)}
                                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                              >
                                <Sparkles className="w-3.5 h-3.5" />
                                <span>
                                  {isClaimingThis ? 'Alınıyor...' : 'Ödülü Al'}
                                </span>
                              </button>
                            ) : (
                              <span className="min-h-[38px] px-3 py-1.5 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400 text-[11px] font-semibold inline-flex items-center gap-1 tabular-nums">
                                <Lock className="w-3 h-3" />
                                <span>{missingPoints} KP kaldı</span>
                              </span>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              </div>
            </>
          )}
        </div>
      </div>

      {event && (
        <WinterRewardPreviewModal
          open={Boolean(previewReward)}
          reward={previewReward}
          allRewards={state.rewards.map((r) => ({
            cosmeticCode: r.cosmeticCode,
            cosmeticSlot: r.cosmeticSlot,
            title: r.title,
            description: r.description,
            pointsRequired: r.pointsRequired,
          }))}
          profile={ownProfile}
          userEmail={userEmail}
          verifiedBadgeUrl={verifiedBadgeUrl}
          isDraftPreview={false}
          onSelectReward={setPreviewReward}
          onClose={() => setPreviewReward(null)}
        />
      )}
    </div>
  );
};
