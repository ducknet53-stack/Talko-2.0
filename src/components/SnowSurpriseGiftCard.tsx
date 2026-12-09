import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Gift, Loader2, Sparkles } from 'lucide-react';
import {
  getRewardCatalogEntry,
  SNOW_SURPRISE_BOX_IMAGE_URL,
} from '../lib/gifts';
import type { ChatMessageItem } from '../types/talko';

interface SnowSurpriseGiftCardProps {
  msg?: ChatMessageItem;
  currentUserId?: string;
  otherDisplayName?: string;
  previewMode?: boolean;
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

export const SnowSurpriseGiftCard: React.FC<SnowSurpriseGiftCardProps> = ({
  msg,
  currentUserId,
  otherDisplayName,
  previewMode = false,
  previewCustomMessage = '',
  onOpenOfficialGift,
}) => {
  const [boxImageError, setBoxImageError] = useState(false);
  const [rewardImageError, setRewardImageError] = useState(false);
  const [openingPhase, setOpeningPhase] = useState<'idle' | 'opening'>('idle');
  const [openError, setOpenError] = useState<string | null>(null);
  const openTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (openTimerRef.current !== null) {
        window.clearTimeout(openTimerRef.current);
      }
    };
  }, []);

  const delivery = msg?.giftDelivery ?? null;
  const share = msg?.rewardShare ?? null;

  useEffect(() => {
    setRewardImageError(false);
  }, [delivery?.rewardCode, share?.rewardCode]);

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
          {/* Subtle winter particles */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            {SNOWFLAKE_DOTS.map((dot, idx) => (
              <span
                key={idx}
                style={{ left: dot.left, top: dot.top, animationDelay: dot.delay }}
                className={`absolute ${dot.size} rounded-full bg-white/80 talko-snow-particle`}
              />
            ))}
          </div>

          <div className="relative flex flex-col items-center text-center gap-2.5">
            <div
              className={`relative w-28 h-28 sm:w-32 sm:h-32 rounded-2xl overflow-hidden shadow-lg ring-2 ring-white/70 dark:ring-white/25 bg-slate-950/30 ${
                catalog?.animationClass ?? 'talko-reward-crystal'
              }`}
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
                <div className="w-full h-full flex items-center justify-center text-4xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white">
                  {catalog?.emoji ?? '🎁'}
                </div>
              )}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 w-1/2 bg-gradient-to-r from-transparent via-white/40 to-transparent talko-gift-sheen"
              />
            </div>

            <div className="space-y-1">
              <p
                className={`font-display text-sm sm:text-base font-bold leading-tight ${
                  isOutgoing
                    ? 'text-white'
                    : 'text-gray-900 dark:text-white'
                }`}
              >
                {catalog?.emoji ?? '🎁'} {share.rewardName}
              </p>
              <div className="inline-flex items-center justify-center">
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-bold tracking-wide ${
                    isOutgoing
                      ? 'bg-white/20 text-white border border-white/30'
                      : (catalog?.rarityPillClass ??
                        'bg-blue-50 text-[#0066FF] border border-blue-200')
                  }`}
                >
                  <Sparkles className="w-3 h-3" />
                  Nadirlik: {share.rewardRarity}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 2. Official @talko Snow Surprise Gift Card
  if (!previewMode && msg?.giftDeliveryId && !delivery) {
    return (
      <div className="w-[244px] sm:w-[280px] rounded-xl bg-slate-100/80 dark:bg-gray-900/60 p-4 flex items-center justify-center gap-2 text-xs text-gray-500 dark:text-gray-400">
        <Loader2 className="w-4 h-4 animate-spin text-[#0066FF]" />
        <span>❄️ Kar Sürprizi yükleniyor...</span>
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
  const isOpened = !previewMode && Boolean(delivery?.isOpened);
  const rewardEntry = isOpened
    ? getRewardCatalogEntry(delivery?.rewardCode)
    : null;

  const handleTapGiftBox = async () => {
    if (
      previewMode ||
      !isRecipient ||
      !delivery?.id ||
      isOpened ||
      openingPhase === 'opening' ||
      !onOpenOfficialGift
    ) {
      return;
    }

    setOpenError(null);
    setOpeningPhase('opening');

    // Run opening box reaction, ribbon untie & lid lift choreography while querying server RPC
    const minAnimationPromise = new Promise<void>((resolve) => {
      openTimerRef.current = window.setTimeout(resolve, 680);
    });

    const [openRes] = await Promise.all([
      onOpenOfficialGift(delivery.id),
      minAnimationPromise,
    ]);

    setOpeningPhase('idle');

    if (!openRes.ok && openRes.error) {
      setOpenError(openRes.error);
    }
  };

  return (
    <div className="w-[246px] sm:w-[292px] space-y-2.5 text-left">
      {/* Required Exact Header Copy */}
      <div className="space-y-1">
        <p
          className={`font-display text-sm sm:text-base font-extrabold tracking-tight ${
            isOutgoing ? 'text-white' : 'text-gray-900 dark:text-white'
          }`}
        >
          ❄️ Kar Sürprizi
        </p>
        <p
          className={`text-xs sm:text-[13px] font-medium leading-snug ${
            isOutgoing ? 'text-blue-50' : 'text-gray-700 dark:text-gray-200'
          }`}
        >
          Seni bekleyen bir hediye var!
        </p>
        {customMessageText && (
          <p
            dir="auto"
            className={`mt-1.5 rounded-xl px-2.5 py-2 text-xs leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${
              isOutgoing
                ? 'bg-white/15 text-white border border-white/20'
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
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            {SNOWFLAKE_DOTS.map((dot, idx) => (
              <span
                key={idx}
                style={{ left: dot.left, top: dot.top, animationDelay: dot.delay }}
                className={`absolute ${dot.size} rounded-full bg-white/85 talko-snow-particle`}
              />
            ))}
          </div>

          <div className="relative flex flex-col items-center text-center gap-2.5">
            <div
              className={`relative w-32 h-32 sm:w-36 sm:h-36 rounded-2xl overflow-hidden shadow-xl ring-2 ring-white/80 dark:ring-white/25 bg-slate-950/30 ${rewardEntry.animationClass}`}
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
                <div className="w-full h-full flex items-center justify-center text-4xl bg-gradient-to-br from-cyan-500 to-indigo-600 text-white">
                  {rewardEntry.emoji}
                </div>
              )}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 w-1/2 bg-gradient-to-r from-transparent via-white/40 to-transparent talko-gift-sheen"
              />
            </div>

            <div className="space-y-1">
              <p
                className={`font-display text-sm sm:text-base font-bold ${
                  isOutgoing ? 'text-white' : 'text-gray-900 dark:text-white'
                }`}
              >
                {rewardEntry.emoji} {delivery?.rewardName || rewardEntry.name}
              </p>
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-bold ${
                  isOutgoing
                    ? 'bg-white/20 text-white border border-white/30'
                    : rewardEntry.rarityPillClass
                }`}
              >
                <Sparkles className="w-3 h-3" />
                Nadirlik: {delivery?.rewardRarity || rewardEntry.rarity}
              </span>
            </div>

            {!isOutgoing && (
              <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>Envanterine eklendi</span>
              </p>
            )}
          </div>
        </div>
      ) : (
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
            {/* Ambient multi-color radial halo */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-4 bg-[radial-gradient(circle_at_30%_25%,rgba(56,189,248,0.45),transparent_55%),radial-gradient(circle_at_75%_30%,rgba(232,121,249,0.35),transparent_55%),radial-gradient(circle_at_50%_80%,rgba(45,212,191,0.35),transparent_60%)]"
            />

            {/* Falling winter snow particles */}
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

            {/* Opening light burst overlay */}
            {openingPhase === 'opening' && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-2 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.95)_0%,rgba(56,189,248,0.55)_45%,transparent_75%)] talko-burst-halo"
              />
            )}

            {/* 3D Glossy Gift Box Stage */}
            <div className="relative py-2 flex items-center justify-center">
              {/* Ground soft drop shadow */}
              <div
                aria-hidden="true"
                className="absolute bottom-0.5 w-24 h-4 rounded-full bg-indigo-950/25 dark:bg-black/45 blur-[4px]"
              />

              {/* Champagne Gold Ribbon Detach Accent */}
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

              {/* Lid Gloss Highlight Overlay during Lift */}
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute top-2 w-28 h-7 rounded-t-2xl bg-gradient-to-b from-white/45 to-transparent z-10 ${
                  openingPhase === 'opening' ? 'talko-lid-lift' : 'opacity-0'
                }`}
              />

              {/* 3D Gift Box Frame */}
              <div
                className={`relative w-32 h-32 sm:w-36 sm:h-36 rounded-2xl overflow-hidden shadow-xl ring-2 ring-white/80 dark:ring-sky-300/35 bg-gradient-to-br from-sky-400 via-indigo-500 to-fuchsia-500 ${
                  openingPhase === 'opening'
                    ? 'talko-gift-tap-pop'
                    : 'talko-gift-idle'
                }`}
              >
                {!boxImageError ? (
                  <img
                    src={SNOW_SURPRISE_BOX_IMAGE_URL}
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

                {/* Periodic glossy specular sheen sweep */}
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

          {/* Bottom Required Copy / Sender Status */}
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
