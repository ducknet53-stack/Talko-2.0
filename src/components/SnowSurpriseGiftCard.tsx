import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Gift,
  Loader2,
  Lock,
  Sparkles,
} from 'lucide-react';
import {
  fetchServerClockOffsetMs,
  formatCountdownParts,
  getRewardCatalogEntry,
  isNewYearRewardCode,
  NEW_YEAR_SURPRISE_BOX_IMAGE_URL,
  NEW_YEAR_UNLOCK_AT_ISO,
  SNOW_SURPRISE_BOX_IMAGE_URL,
} from '../lib/gifts';
import type { ChatMessageItem, GiftCode } from '../types/talko';
import { GiftRewardIcon } from './GiftRewardIcon';

interface SnowSurpriseGiftCardProps {
  msg?: ChatMessageItem;
  currentUserId?: string;
  otherDisplayName?: string;
  previewMode?: boolean;
  previewGiftCode?: GiftCode;
  previewCustomMessage?: string;
  onOpenOfficialGift?: (
    giftDeliveryId: string
  ) => Promise<{ ok: boolean; error: string | null }>;
}

const SNOWFLAKE_DOTS = [
  { left: '12%', top: '14%', delay: '0ms', size: 'w-1.5 h-1.5' },
  { left: '28%', top: '8%', delay: '650ms', size: 'w-2 h-2' },
  { left: '72%', top: '12%', delay: '320ms', size: 'w-1.5 h-1.5' },
  { left: '86%', top: '20%', delay: '1100ms', size: 'w-2 h-2' },
  { left: '48%', top: '6%', delay: '1650ms', size: 'w-1.5 h-1.5' },
];

const GOLD_SPARK_DOTS = [
  { left: '14%', top: '18%', delay: '0ms', size: 'w-1 h-1' },
  { left: '26%', top: '10%', delay: '700ms', size: 'w-1.5 h-1.5' },
  { left: '76%', top: '14%', delay: '350ms', size: 'w-1.5 h-1.5' },
  { left: '88%', top: '28%', delay: '1050ms', size: 'w-1 h-1' },
  { left: '50%', top: '7%', delay: '1500ms', size: 'w-1.5 h-1.5' },
];

const CONFETTI_PIECES = [
  { dx: '-86px', dy: '-96px', rot: '-260deg', color: '#F5D77F', w: 'w-2', h: 'h-3' },
  { dx: '-64px', dy: '-118px', rot: '290deg', color: '#D4AF37', w: 'w-1.5', h: 'h-2.5' },
  { dx: '-42px', dy: '-88px', rot: '-210deg', color: '#FFF8E1', w: 'w-2', h: 'h-2' },
  { dx: '-20px', dy: '-124px', rot: '340deg', color: '#E5C158', w: 'w-1.5', h: 'h-3' },
  { dx: '8px', dy: '-116px', rot: '-320deg', color: '#3B5998', w: 'w-2', h: 'h-2.5' },
  { dx: '34px', dy: '-122px', rot: '270deg', color: '#F5D77F', w: 'w-2', h: 'h-3' },
  { dx: '58px', dy: '-94px', rot: '-240deg', color: '#FFF8E1', w: 'w-1.5', h: 'h-2.5' },
  { dx: '82px', dy: '-104px', rot: '310deg', color: '#D4AF37', w: 'w-2', h: 'h-2' },
  { dx: '-94px', dy: '-54px', rot: '220deg', color: '#274472', w: 'w-2', h: 'h-2' },
  { dx: '-70px', dy: '-42px', rot: '-190deg', color: '#FFE8A3', w: 'w-1.5', h: 'h-3' },
  { dx: '68px', dy: '-48px', rot: '250deg', color: '#FFE8A3', w: 'w-1.5', h: 'h-2.5' },
  { dx: '92px', dy: '-60px', rot: '-280deg', color: '#1B2A4A', w: 'w-2', h: 'h-2' },
  { dx: '-34px', dy: '-68px', rot: '180deg', color: '#F5D77F', w: 'w-1.5', h: 'h-2.5' },
  { dx: '28px', dy: '-70px', rot: '-200deg', color: '#D4AF37', w: 'w-2', h: 'h-2.5' },
];

export const SnowSurpriseGiftCard: React.FC<SnowSurpriseGiftCardProps> = ({
  msg,
  currentUserId,
  otherDisplayName,
  previewMode = false,
  previewGiftCode = 'snow_surprise',
  previewCustomMessage = '',
  onOpenOfficialGift,
}) => {
  const [boxImageError, setBoxImageError] = useState(false);
  const [rewardImageError, setRewardImageError] = useState(false);
  const [openingPhase, setOpeningPhase] = useState<'idle' | 'opening'>('idle');
  const [openError, setOpenError] = useState<string | null>(null);
  const [showConfetti, setShowConfetti] = useState(false);
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const openTimerRef = useRef<number | null>(null);
  const confettiTimerRef = useRef<number | null>(null);

  const delivery = msg?.giftDelivery ?? null;
  const share = msg?.rewardShare ?? null;

  const activeGiftCode: GiftCode = previewMode
    ? previewGiftCode
    : delivery?.giftCode === 'new_year_surprise'
      ? 'new_year_surprise'
      : 'snow_surprise';
  const isNewYearBox = activeGiftCode === 'new_year_surprise';
  const isOpened = !previewMode && Boolean(delivery?.isOpened);

  const unlockAtMs = useMemo(() => {
    if (!isNewYearBox) return null;
    const raw = previewMode
      ? NEW_YEAR_UNLOCK_AT_ISO
      : (delivery?.unlockAt ?? NEW_YEAR_UNLOCK_AT_ISO);
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) ? parsed : Date.parse(NEW_YEAR_UNLOCK_AT_ISO);
  }, [isNewYearBox, previewMode, delivery?.unlockAt]);

  useEffect(() => {
    return () => {
      if (openTimerRef.current !== null) {
        window.clearTimeout(openTimerRef.current);
      }
      if (confettiTimerRef.current !== null) {
        window.clearTimeout(confettiTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setRewardImageError(false);
  }, [delivery?.rewardCode, share?.rewardCode]);

  useEffect(() => {
    setBoxImageError(false);
  }, [activeGiftCode]);

  // Sync with server clock & tick countdown for locked New Year gift boxes
  useEffect(() => {
    if (!isNewYearBox || isOpened || unlockAtMs === null) return;

    let cancelled = false;
    void fetchServerClockOffsetMs().then((offset) => {
      if (!cancelled) {
        setServerOffsetMs(offset);
        setNowMs(Date.now());
      }
    });

    const initialRemaining = unlockAtMs - (Date.now() + serverOffsetMs);
    if (initialRemaining <= 0) {
      return () => {
        cancelled = true;
      };
    }

    const interval = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (unlockAtMs - (current + serverOffsetMs) <= 0) {
        window.clearInterval(interval);
      }
    }, 1000);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [isNewYearBox, isOpened, unlockAtMs, serverOffsetMs]);

  const remainingMs =
    isNewYearBox && !isOpened && unlockAtMs !== null
      ? Math.max(0, unlockAtMs - (nowMs + serverOffsetMs))
      : 0;
  const countdown = formatCountdownParts(remainingMs);
  const isLocked = isNewYearBox && !isOpened && !countdown.isUnlocked;

  // 1. Friend Shared Reward Card
  if (share || (!previewMode && msg?.rewardShareId)) {
    if (!share) {
      return (
        <div className="w-[240px] sm:w-[270px] rounded-xl bg-slate-100/80 dark:bg-gray-900/60 p-4 flex items-center justify-center gap-2 text-xs text-gray-500 dark:text-gray-400">
          <Loader2 className="w-4 h-4 animate-spin text-[#0066FF]" />
          <span>Hediye ödülü yükleniyor...</span>
        </div>
      );
    }

    const catalog = getRewardCatalogEntry(share.rewardCode);
    const isNewYearShared = isNewYearRewardCode(share.rewardCode);
    const isOutgoing = msg?.direction === 'outgoing';
    const headerLabel = isOutgoing
      ? '🎁 Arkadaşına bir ödül gönderdin'
      : `🎁 ${otherDisplayName || 'Arkadaşın'} sana bir ödül gönderdi`;

    return (
      <div className="w-[238px] sm:w-[276px] space-y-2.5 text-left">
        <div className="flex items-center justify-between gap-2">
          <p
            className={`text-[11px] font-semibold leading-snug ${
              isOutgoing
                ? 'text-blue-50'
                : isNewYearShared
                  ? 'text-[#B8860B] dark:text-[#F5D77F]'
                  : 'text-[#0066FF] dark:text-blue-300'
            }`}
          >
            {headerLabel}
          </p>
        </div>

        <div
          className={`relative overflow-hidden rounded-2xl border bg-gradient-to-br p-3.5 shadow-sm ${
            catalog?.frameGradientClass ??
            'from-sky-500/20 via-indigo-500/15 to-purple-500/20 border-sky-300/60 dark:border-sky-500/40'
          }`}
        >
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            {(isNewYearShared ? GOLD_SPARK_DOTS : SNOWFLAKE_DOTS).map(
              (dot, idx) => (
                <span
                  key={idx}
                  style={{ left: dot.left, top: dot.top, animationDelay: dot.delay }}
                  className={`absolute ${dot.size} rounded-full ${
                    isNewYearShared ? 'bg-[#F5D77F]/85' : 'bg-white/80'
                  } talko-snow-particle`}
                />
              )
            )}
          </div>

          <div className="relative flex flex-col items-center text-center gap-2.5">
            <div
              className={`relative w-28 h-28 sm:w-32 sm:h-32 rounded-2xl overflow-hidden shadow-lg ring-2 bg-slate-950/30 ${
                isNewYearShared
                  ? 'ring-[#F5D77F]/60'
                  : 'ring-white/70 dark:ring-white/25'
              } ${catalog?.animationClass ?? 'talko-reward-crystal'}`}
            >
              {catalog && !rewardImageError ? (
                <img
                  src={catalog.imageUrl}
                  alt={share.rewardName}
                  referrerPolicy="no-referrer"
                  draggable={false}
                  onError={() => setRewardImageError(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-4xl bg-gradient-to-br from-[#0B1224] to-[#1D2D50] text-[#F5D77F]">
                  <GiftRewardIcon
                    code={share.rewardCode}
                    className="w-12 h-12"
                  />
                </div>
              )}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 w-1/2 bg-gradient-to-r from-transparent via-white/40 to-transparent talko-gift-sheen"
              />
            </div>

            <div className="space-y-1">
              <p
                className={`font-display text-sm sm:text-base font-bold leading-tight inline-flex items-center justify-center gap-1.5 ${
                  isOutgoing || isNewYearShared
                    ? 'text-white'
                    : 'text-gray-900 dark:text-white'
                }`}
              >
                <GiftRewardIcon
                  code={share.rewardCode}
                  className={`w-4 h-4 shrink-0 ${
                    isNewYearShared ? 'text-[#F5D77F]' : ''
                  }`}
                />
                <span>{share.rewardName}</span>
              </p>
              <div className="inline-flex items-center justify-center">
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-bold tracking-wide ${
                    isOutgoing && !isNewYearShared
                      ? 'bg-white/20 text-white border border-white/30'
                      : (catalog?.rarityPillClass ??
                        'bg-blue-50 text-[#0066FF] border border-blue-200')
                  }`}
                >
                  <Sparkles className="w-3 h-3" />
                  {share.rewardRarity}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 2. Official @talko Gift Card (Kar Sürprizi & Yılbaşı Sürprizi)
  if (!previewMode && msg?.giftDeliveryId && !delivery) {
    return (
      <div className="w-[244px] sm:w-[280px] rounded-xl bg-slate-100/80 dark:bg-gray-900/60 p-4 flex items-center justify-center gap-2 text-xs text-gray-500 dark:text-gray-400">
        <Loader2 className="w-4 h-4 animate-spin text-[#0066FF]" />
        <span>Hediye yükleniyor...</span>
      </div>
    );
  }

  const isOutgoing = !previewMode && msg?.direction === 'outgoing';
  const isRecipient =
    !previewMode &&
    Boolean(
      delivery &&
        currentUserId &&
        delivery.recipientId === currentUserId &&
        msg?.direction !== 'outgoing'
    );
  const customMessageText = previewMode
    ? previewCustomMessage.trim()
    : (delivery?.customMessage ?? '').trim();
  const rewardEntry = isOpened
    ? getRewardCatalogEntry(delivery?.rewardCode)
    : null;

  const triggerConfettiBurst = () => {
    setShowConfetti(true);
    if (confettiTimerRef.current !== null) {
      window.clearTimeout(confettiTimerRef.current);
    }
    confettiTimerRef.current = window.setTimeout(() => {
      setShowConfetti(false);
    }, 1850);
  };

  const handleTapGiftBox = async () => {
    if (
      previewMode ||
      !isRecipient ||
      !delivery?.id ||
      isOpened ||
      isLocked ||
      openingPhase === 'opening' ||
      !onOpenOfficialGift
    ) {
      return;
    }

    setOpenError(null);
    setOpeningPhase('opening');

    const minAnimationPromise = new Promise<void>((resolve) => {
      openTimerRef.current = window.setTimeout(resolve, 680);
    });

    const [openRes] = await Promise.all([
      onOpenOfficialGift(delivery.id),
      minAnimationPromise,
    ]);

    setOpeningPhase('idle');

    if (!openRes.ok) {
      if (openRes.error) {
        setOpenError(openRes.error);
      }
      return;
    }

    if (isNewYearBox) {
      triggerConfettiBurst();
    }
  };

  const boxImageSrc = isNewYearBox
    ? NEW_YEAR_SURPRISE_BOX_IMAGE_URL
    : SNOW_SURPRISE_BOX_IMAGE_URL;

  const headerTitle = isNewYearBox
    ? 'Yılbaşı Sürprizi 2027'
    : '❄️ Kar Sürprizi';

  const headerSubtitle = isNewYearBox
    ? isOpened
      ? 'Yeni yıl hediyen açıldı!'
      : isLocked
        ? '1 Ocak 2027 · 00:00 İstanbul’da açılır'
        : 'Kilit açıldı! Sürprizini keşfet'
    : 'Seni bekleyen bir hediye var!';

  return (
    <div className="w-[250px] sm:w-[296px] space-y-2.5 text-left relative">
      {/* Header Copy */}
      <div className="space-y-1">
        <p
          className={`font-display text-sm sm:text-base font-extrabold tracking-tight flex items-center gap-1.5 ${
            isOutgoing ? 'text-white' : 'text-gray-900 dark:text-white'
          }`}
        >
          {isNewYearBox && (
            <Gift
              aria-hidden="true"
              className={`w-4 h-4 shrink-0 ${
                isOutgoing
                  ? 'text-[#F5D77F]'
                  : 'text-[#B8860B] dark:text-[#F5D77F]'
              }`}
            />
          )}
          <span>{headerTitle}</span>
        </p>
        <p
          className={`text-xs sm:text-[13px] font-medium leading-snug flex items-center gap-1.5 ${
            isOutgoing
              ? 'text-blue-50'
              : isNewYearBox
                ? 'text-[#8C6D1F] dark:text-[#F5D77F]/90'
                : 'text-gray-700 dark:text-gray-200'
          }`}
        >
          {isNewYearBox &&
            (isLocked ? (
              <Clock aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Sparkles aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
            ))}
          <span>{headerSubtitle}</span>
        </p>
        {customMessageText && (
          <p
            dir="auto"
            className={`mt-1.5 rounded-xl px-2.5 py-2 text-xs leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${
              isOutgoing
                ? 'bg-white/15 text-white border border-white/20'
                : isNewYearBox
                  ? 'bg-[#0B1224]/[0.05] dark:bg-[#0B1224]/75 text-gray-800 dark:text-slate-100 border border-[#D4AF37]/35'
                  : 'bg-sky-50/90 dark:bg-gray-900/70 text-gray-800 dark:text-gray-200 border border-sky-200/70 dark:border-gray-700'
            }`}
          >
            {customMessageText}
          </p>
        )}
      </div>

      {/* Main Gift Stage / Revealed Reward */}
      {isOpened && rewardEntry ? (
        <div
          className={`relative overflow-hidden rounded-2xl border bg-gradient-to-br p-3.5 shadow-sm talko-reward-reveal ${rewardEntry.frameGradientClass}`}
        >
          {/* Confetti burst only when freshly opened in this live session */}
          {showConfetti && isNewYearBox && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center overflow-visible"
            >
              {CONFETTI_PIECES.map((piece, idx) => (
                <span
                  key={idx}
                  style={
                    {
                      backgroundColor: piece.color,
                      '--ny-dx': piece.dx,
                      '--ny-dy': piece.dy,
                      '--ny-rot': piece.rot,
                      animationDelay: `${(idx % 5) * 35}ms`,
                    } as React.CSSProperties
                  }
                  className={`absolute ${piece.w} ${piece.h} rounded-[2px] talko-ny-confetti-piece`}
                />
              ))}
            </div>
          )}

          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            {(isNewYearBox ? GOLD_SPARK_DOTS : SNOWFLAKE_DOTS).map((dot, idx) => (
              <span
                key={idx}
                style={{ left: dot.left, top: dot.top, animationDelay: dot.delay }}
                className={`absolute ${dot.size} rounded-full ${
                  isNewYearBox ? 'bg-[#F5D77F]/85' : 'bg-white/85'
                } talko-snow-particle`}
              />
            ))}
          </div>

          <div className="relative flex flex-col items-center text-center gap-2.5">
            <div
              className={`relative w-32 h-32 sm:w-36 sm:h-36 rounded-2xl overflow-hidden shadow-xl ring-2 bg-slate-950/30 ${
                isNewYearBox
                  ? 'ring-[#F5D77F]/70'
                  : 'ring-white/80 dark:ring-white/25'
              } ${rewardEntry.animationClass}`}
            >
              {!rewardImageError ? (
                <img
                  src={rewardEntry.imageUrl}
                  alt={delivery?.rewardName || rewardEntry.name}
                  referrerPolicy="no-referrer"
                  draggable={false}
                  onError={() => setRewardImageError(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-4xl bg-gradient-to-br from-[#0B1224] to-[#1D2D50] text-[#F5D77F]">
                  <GiftRewardIcon
                    code={rewardEntry.code}
                    className="w-14 h-14"
                  />
                </div>
              )}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 w-1/2 bg-gradient-to-r from-transparent via-white/40 to-transparent talko-gift-sheen"
              />
            </div>

            <div className="space-y-1">
              <p
                className={`font-display text-sm sm:text-base font-bold inline-flex items-center justify-center gap-1.5 ${
                  isOutgoing || isNewYearBox
                    ? 'text-white'
                    : 'text-gray-900 dark:text-white'
                }`}
              >
                <GiftRewardIcon
                  code={rewardEntry.code}
                  className={`w-4 h-4 shrink-0 ${
                    isNewYearBox ? 'text-[#F5D77F]' : ''
                  }`}
                />
                <span>{delivery?.rewardName || rewardEntry.name}</span>
              </p>
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-bold ${
                  isOutgoing && !isNewYearBox
                    ? 'bg-white/20 text-white border border-white/30'
                    : rewardEntry.rarityPillClass
                }`}
              >
                <Sparkles className="w-3 h-3" />
                Nadirlik: {delivery?.rewardRarity || rewardEntry.rarity}
              </span>
            </div>

            {!isOutgoing && (
              <p
                className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                  isNewYearBox
                    ? 'text-[#F5D77F]'
                    : 'text-emerald-700 dark:text-emerald-300'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>Koleksiyonuna ve profil vitrinine eklendi</span>
              </p>
            )}
          </div>
        </div>
      ) : isNewYearBox ? (
        /* Midnight Navy & Gold New Year Box Stage */
        <div className="space-y-2.5">
          <div className="relative w-full rounded-2xl overflow-hidden border border-[#D4AF37]/50 bg-gradient-to-br from-[#0B1224] via-[#14213D] to-[#0D162D] p-4 flex flex-col items-center justify-center shadow-md">
            {/* Subtle champagne gold radial halo */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-4 bg-[radial-gradient(circle_at_35%_25%,rgba(245,215,127,0.22),transparent_55%),radial-gradient(circle_at_75%_80%,rgba(212,175,55,0.18),transparent_60%)] talko-ny-gold-halo"
            />

            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden"
            >
              {GOLD_SPARK_DOTS.map((dot, idx) => (
                <span
                  key={idx}
                  style={{
                    left: dot.left,
                    top: dot.top,
                    animationDelay: dot.delay,
                  }}
                  className={`absolute ${dot.size} rounded-full bg-[#F5D77F]/80 talko-snow-particle`}
                />
              ))}
            </div>

            {openingPhase === 'opening' && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-2 rounded-full bg-[radial-gradient(circle,rgba(255,232,163,0.9)_0%,rgba(212,175,55,0.45)_45%,transparent_75%)] talko-burst-halo"
              />
            )}

            {/* 3D Midnight & Gold Box */}
            <div className="relative py-2 flex items-center justify-center">
              <div
                aria-hidden="true"
                className="absolute bottom-0.5 w-24 h-4 rounded-full bg-black/55 blur-[5px]"
              />

              <div
                className={`relative w-32 h-32 sm:w-36 sm:h-36 rounded-2xl overflow-hidden shadow-xl ring-2 ring-[#F5D77F]/55 bg-[#0B1224] ${
                  openingPhase === 'opening'
                    ? 'talko-gift-tap-pop'
                    : isLocked
                      ? ''
                      : 'talko-gift-idle'
                }`}
              >
                {!boxImageError ? (
                  <img
                    src={boxImageSrc}
                    alt="Yılbaşı Sürprizi 2027 Hediye Kutusu"
                    referrerPolicy="no-referrer"
                    draggable={false}
                    onError={() => setBoxImageError(true)}
                    className={`w-full h-full object-cover transition-opacity ${
                      isLocked ? 'opacity-90' : 'opacity-100'
                    }`}
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center text-[#F5D77F] gap-1">
                    <Gift className="w-12 h-12" />
                    <span className="text-[11px] font-bold">2027</span>
                  </div>
                )}

                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 w-1/2 bg-gradient-to-r from-transparent via-[#FFE8A3]/35 to-transparent talko-gift-sheen"
                />

                {isLocked && (
                  <div className="absolute top-2 right-2 w-7 h-7 rounded-full bg-[#0B1224]/85 border border-[#F5D77F]/60 flex items-center justify-center text-[#F5D77F] shadow-sm">
                    <Lock className="w-3.5 h-3.5" />
                  </div>
                )}
              </div>
            </div>

            {/* Live Countdown Grid */}
            {isLocked && (
              <div
                aria-label="Kilit açılma geri sayımı"
                className="relative mt-2 w-full rounded-xl bg-[#070C18]/80 border border-[#D4AF37]/35 px-3 py-2 space-y-1.5"
              >
                <div className="flex items-center justify-center gap-1 text-[10px] font-semibold tracking-wide text-[#F5D77F]/90 uppercase">
                  <Clock aria-hidden="true" className="w-3 h-3 shrink-0" />
                  <span>Açılışa Kalan Süre</span>
                </div>
                <div className="grid grid-cols-4 gap-1.5 text-center tabular-nums">
                  {[
                    { value: countdown.days, label: 'GÜN' },
                    { value: countdown.hours, label: 'SAAT' },
                    { value: countdown.minutes, label: 'DK' },
                    { value: countdown.seconds, label: 'SN' },
                  ].map((unit) => (
                    <div key={unit.label} className="space-y-0.5">
                      <p className="font-display text-base sm:text-lg font-extrabold text-[#FFE8A3] leading-none">
                        {unit.value}
                      </p>
                      <p className="text-[9.5px] font-semibold tracking-wider text-slate-300/80">
                        {unit.label}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Action Button */}
            {!isOutgoing && (
              <div className="relative mt-2.5 w-full">
                {isLocked ? (
                  <button
                    type="button"
                    disabled
                    className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-white/10 border border-[#D4AF37]/30 text-[#F5D77F]/80 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-not-allowed"
                  >
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span>Kilitli · 1 Ocak 2027</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={
                      previewMode ||
                      !isRecipient ||
                      openingPhase === 'opening' ||
                      !onOpenOfficialGift
                    }
                    onClick={() => void handleTapGiftBox()}
                    className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-gradient-to-r from-[#D4AF37] via-[#F5D77F] to-[#D4AF37] hover:brightness-105 active:scale-[0.98] text-[#0B1224] text-sm font-extrabold inline-flex items-center justify-center gap-1.5 shadow-md transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5D77F]"
                  >
                    {openingPhase === 'opening' ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Kutu açılıyor...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4 shrink-0" />
                        <span>Kutuyu Aç</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            )}
          </div>

          {isOutgoing ? (
            <p className="text-[11px] font-medium text-blue-50/90 text-center">
              Yılbaşı kutusu gönderildi · Alıcının açması bekleniyor
            </p>
          ) : isLocked ? (
            <p className="text-[11px] font-medium text-gray-500 dark:text-slate-300 text-center">
              Süre dolunca kutu otomatik açılabilir hale gelir.
            </p>
          ) : null}
        </div>
      ) : (
        /* Existing Kar Sürprizi Box Stage (unchanged) */
        <div className="space-y-2">
          <button
            type="button"
            disabled={
              previewMode ||
              !isRecipient ||
              openingPhase === 'opening' ||
              !onOpenOfficialGift
            }
            onClick={() => void handleTapGiftBox()}
            aria-label={
              isRecipient
                ? 'Kar Sürprizi hediyesini aç'
                : 'Kar Sürprizi hediye kutusu'
            }
            className={`group/gift relative w-full rounded-2xl overflow-hidden border p-4 flex flex-col items-center justify-center transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066FF] ${
              isOutgoing
                ? 'border-white/25 bg-gradient-to-br from-sky-400/30 via-indigo-400/25 to-pink-400/30'
                : 'border-sky-200/90 dark:border-indigo-500/40 bg-gradient-to-br from-sky-100/90 via-indigo-50/85 to-fuchsia-100/80 dark:from-sky-950/70 dark:via-indigo-950/70 dark:to-purple-950/70'
            } ${
              isRecipient && openingPhase === 'idle'
                ? 'cursor-pointer active:scale-[0.98] hover:shadow-md'
                : 'cursor-default'
            }`}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-4 bg-[radial-gradient(circle_at_30%_25%,rgba(56,189,248,0.45),transparent_55%),radial-gradient(circle_at_75%_30%,rgba(232,121,249,0.35),transparent_55%),radial-gradient(circle_at_50%_80%,rgba(45,212,191,0.35),transparent_60%)]"
            />

            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden"
            >
              {SNOWFLAKE_DOTS.map((dot, idx) => (
                <span
                  key={idx}
                  style={{
                    left: dot.left,
                    top: dot.top,
                    animationDelay: dot.delay,
                  }}
                  className={`absolute ${dot.size} rounded-full bg-white/90 shadow-xs talko-snow-particle`}
                />
              ))}
            </div>

            {openingPhase === 'opening' && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-2 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.95)_0%,rgba(56,189,248,0.55)_45%,transparent_75%)] talko-burst-halo"
              />
            )}

            <div className="relative py-2 flex items-center justify-center">
              <div
                aria-hidden="true"
                className="absolute bottom-0.5 w-24 h-4 rounded-full bg-indigo-950/25 dark:bg-black/45 blur-[4px]"
              />

              <div
                aria-hidden="true"
                className={`pointer-events-none absolute -top-1.5 z-20 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-200 via-yellow-100 to-amber-300 border border-amber-400/70 shadow-sm text-[10px] font-extrabold text-amber-900 tracking-wide ${
                  openingPhase === 'opening'
                    ? 'talko-ribbon-untie'
                    : 'talko-ribbon-sway'
                }`}
              >
                🎀 SÜRPRİZ
              </div>

              <div
                aria-hidden="true"
                className={`pointer-events-none absolute top-2 w-28 h-7 rounded-t-2xl bg-gradient-to-b from-white/45 to-transparent z-10 ${
                  openingPhase === 'opening' ? 'talko-lid-lift' : 'opacity-0'
                }`}
              />

              <div
                className={`relative w-32 h-32 sm:w-36 sm:h-36 rounded-2xl overflow-hidden shadow-xl ring-2 ring-white/80 dark:ring-sky-300/35 bg-gradient-to-br from-sky-400 via-indigo-500 to-fuchsia-500 ${
                  openingPhase === 'opening'
                    ? 'talko-gift-tap-pop'
                    : 'talko-gift-idle'
                }`}
              >
                {!boxImageError ? (
                  <img
                    src={boxImageSrc}
                    alt="Kar Sürprizi 3D Hediye Kutusu"
                    referrerPolicy="no-referrer"
                    draggable={false}
                    onError={() => setBoxImageError(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center text-white gap-1">
                    <Gift className="w-12 h-12" />
                    <span className="text-[11px] font-bold">Kar Sürprizi</span>
                  </div>
                )}

                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 w-1/2 bg-gradient-to-r from-transparent via-white/55 to-transparent talko-gift-sheen"
                />
              </div>
            </div>

            {openingPhase === 'opening' && (
              <div className="relative mt-1 inline-flex items-center gap-1.5 text-xs font-bold text-[#0066FF] dark:text-sky-200">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Hediye açılıyor...</span>
              </div>
            )}
          </button>

          {isOutgoing ? (
            <p className="text-[11px] font-medium text-blue-50/90 text-center">
              Hediye gönderildi • Alıcının açması bekleniyor
            </p>
          ) : (
            <p className="text-xs font-semibold text-[#0066FF] dark:text-sky-300 text-center">
              Hediyene dokun ve sürprizini keşfet! 🎁
            </p>
          )}
        </div>
      )}

      {openError && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/40 px-2.5 py-2 flex items-start gap-1.5 text-[11px] text-red-700 dark:text-red-300"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{openError}</span>
        </div>
      )}
    </div>
  );
};
