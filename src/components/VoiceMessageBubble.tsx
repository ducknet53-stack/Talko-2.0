import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Loader2, Pause, Play, RotateCcw } from 'lucide-react';
import { formatFileSize } from '../lib/media';
import type { ChatThemeOption } from '../lib/winterFestival';
import { getCachedVoiceBlob, putCachedVoiceBlob } from '../lib/voiceCache';
import {
  evictVoiceSignedUrlCache,
  formatVoiceDuration,
  resolveVoiceMessageSignedUrl,
} from '../lib/voiceMedia';
import {
  claimVoicePlayback,
  registerVoicePlayer,
} from '../lib/voicePlaybackBus';
import type { ChatMessageItem } from '../types/talko';

const SPEED_STEPS = [1, 1.5, 2] as const;

interface VoiceMessageBubbleProps {
  msg: ChatMessageItem;
  currentUserId?: string;
  isOutgoing: boolean;
  themeOption: ChatThemeOption;
}

/**
 * Lazy-loaded, theme-matched voice message player.
 * Does NOT request signed URLs or download audio when the chat opens;
 * audio is fetched strictly when the user presses Play and cached locally (30 MB LRU).
 */
export const VoiceMessageBubble: React.FC<VoiceMessageBubbleProps> = ({
  msg,
  currentUserId,
  isOutgoing,
  themeOption,
}) => {
  const playerId = useId();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  const [loading, setLoading] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [durationSec, setDurationSec] = useState(() =>
    msg.mediaDurationMs && msg.mediaDurationMs > 0
      ? msg.mediaDurationMs / 1000
      : 0
  );
  const [speedIndex, setSpeedIndex] = useState(0);

  const playbackRate = SPEED_STEPS[speedIndex];
  const resolvedDurationSec =
    durationSec > 0
      ? durationSec
      : msg.mediaDurationMs && msg.mediaDurationMs > 0
        ? msg.mediaDurationMs / 1000
        : 0;
  const progressPercent =
    resolvedDurationSec > 0
      ? Math.min(100, Math.max(0, (currentTimeSec / resolvedDurationSec) * 100))
      : 0;

  const stopPlayback = useCallback(() => {
    const el = audioRef.current;
    if (el && !el.paused) {
      el.pause();
    }
    setIsPlaying(false);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const unregister = registerVoicePlayer(playerId, stopPlayback);
    return () => {
      mountedRef.current = false;
      unregister();
      const el = audioRef.current;
      if (el) {
        el.pause();
        el.removeAttribute('src');
        el.load();
      }
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, [playerId, stopPlayback]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  useEffect(() => {
    if (msg.mediaDurationMs && msg.mediaDurationMs > 0 && durationSec <= 0) {
      setDurationSec(msg.mediaDurationMs / 1000);
    }
  }, [msg.mediaDurationMs, durationSec]);

  const loadAudioBlobUrl = useCallback(
    async (forceRefresh = false): Promise<string | null> => {
      const mediaPath = msg.mediaPath?.trim();
      if (!mediaPath) {
        setError('Ses dosyası bulunamadı.');
        return null;
      }

      if (!forceRefresh && objectUrlRef.current) {
        return objectUrlRef.current;
      }

      if (currentUserId && !forceRefresh) {
        const cachedBlob = await getCachedVoiceBlob(currentUserId, mediaPath);
        if (cachedBlob && mountedRef.current) {
          if (objectUrlRef.current) {
            URL.revokeObjectURL(objectUrlRef.current);
          }
          const url = URL.createObjectURL(cachedBlob);
          objectUrlRef.current = url;
          return url;
        }
      }

      if (forceRefresh) {
        evictVoiceSignedUrlCache(mediaPath);
      }

      const signed = await resolveVoiceMessageSignedUrl(mediaPath, {
        forceRefresh,
      });
      if (!signed.url) {
        if (mountedRef.current) {
          setError(signed.error || 'Ses dosyası yüklenemedi.');
        }
        return null;
      }

      const response = await fetch(signed.url);
      if (!response.ok) {
        if (mountedRef.current) {
          setError('Ses dosyası indirilemedi.');
        }
        return null;
      }

      const fetchedBlob = await response.blob();
      if (fetchedBlob.size <= 0) {
        if (mountedRef.current) {
          setError('Ses dosyası boş görünüyor.');
        }
        return null;
      }

      if (currentUserId) {
        void putCachedVoiceBlob({
          userId: currentUserId,
          mediaPath,
          blob: fetchedBlob,
          mimeType: msg.mediaMime || fetchedBlob.type,
        });
      }

      if (!mountedRef.current) return null;
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
      }
      const nextUrl = URL.createObjectURL(fetchedBlob);
      objectUrlRef.current = nextUrl;
      return nextUrl;
    },
    [currentUserId, msg.mediaMime, msg.mediaPath]
  );

  const handleTogglePlay = useCallback(
    async (forceRefresh = false) => {
      const el = audioRef.current;
      if (!el || loading) return;

      if (isPlaying && !forceRefresh) {
        el.pause();
        setIsPlaying(false);
        return;
      }

      setError(null);
      claimVoicePlayback(playerId);

      try {
        if (forceRefresh || !objectUrlRef.current || !el.src) {
          setLoading(true);
          const blobUrl = await loadAudioBlobUrl(forceRefresh);
          if (!mountedRef.current) return;
          setLoading(false);
          if (!blobUrl) return;
          if (el.src !== blobUrl) {
            el.src = blobUrl;
          }
        }

        el.playbackRate = playbackRate;
        await el.play();
        if (mountedRef.current) {
          setIsPlaying(true);
        }
      } catch {
        if (mountedRef.current) {
          setLoading(false);
          setIsPlaying(false);
          setError('Ses oynatılamadı. Tekrar deneyin.');
        }
      }
    },
    [isPlaying, loadAudioBlobUrl, loading, playbackRate, playerId]
  );

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextTime = Number(e.target.value);
    if (!Number.isFinite(nextTime)) return;
    setCurrentTimeSec(nextTime);
    if (audioRef.current && Number.isFinite(audioRef.current.duration)) {
      audioRef.current.currentTime = nextTime;
    }
  };

  const handleCycleSpeed = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setSpeedIndex((prev) => (prev + 1) % SPEED_STEPS.length);
  };

  const timeDisplay =
    isPlaying || currentTimeSec > 0
      ? `${formatVoiceDuration(currentTimeSec * 1000)} / ${formatVoiceDuration(resolvedDurationSec * 1000)}`
      : formatVoiceDuration(resolvedDurationSec * 1000);

  return (
    <div
      className="w-[228px] sm:w-[258px] max-w-full py-0.5 select-none"
      onClick={(e) => e.stopPropagation()}
    >
      <audio
        ref={audioRef}
        preload="none"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) {
            setDurationSec(d);
          }
        }}
        onTimeUpdate={(e) => {
          setCurrentTimeSec(e.currentTarget.currentTime);
        }}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTimeSec(0);
          if (audioRef.current) {
            audioRef.current.currentTime = 0;
          }
        }}
        onPause={() => {
          setIsPlaying(false);
        }}
        onPlay={() => {
          setIsPlaying(true);
        }}
      />

      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={() => void handleTogglePlay(false)}
          disabled={loading}
          aria-label={
            loading
              ? 'Ses yükleniyor'
              : isPlaying
                ? 'Sesli mesajı duraklat'
                : 'Sesli mesajı oynat'
          }
          className={`w-11 h-11 min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-95 cursor-pointer disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current ${
            isOutgoing
              ? 'bg-white/22 hover:bg-white/30 text-white'
              : 'bg-blue-500/12 hover:bg-blue-500/20 dark:bg-sky-400/18 dark:hover:bg-sky-400/28 text-[#0066FF] dark:text-sky-300'
          }`}
        >
          {loading ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : isPlaying ? (
            <Pause className="w-5 h-5 fill-current" />
          ) : (
            <Play className="w-5 h-5 fill-current translate-x-[1px]" />
          )}
        </button>

        <div className="flex-1 min-w-0 space-y-1.5">
          {/* Interactive Seekable Progress Track */}
          <div className="relative h-5 flex items-center">
            <div
              aria-hidden="true"
              className={`w-full h-1.5 rounded-full overflow-hidden ${
                isOutgoing
                  ? 'bg-white/28'
                  : 'bg-slate-200 dark:bg-slate-700'
              }`}
            >
              <div
                className={`h-full rounded-full transition-[width] duration-75 ${
                  isOutgoing
                    ? 'bg-white'
                    : 'bg-[#0066FF] dark:bg-sky-400'
                }`}
                style={{ width: `${progressPercent}%` }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={resolvedDurationSec > 0 ? resolvedDurationSec : 1}
              step={0.1}
              value={Math.min(
                currentTimeSec,
                resolvedDurationSec > 0 ? resolvedDurationSec : 1
              )}
              disabled={!objectUrlRef.current}
              onChange={handleSeek}
              aria-label="Ses ilerleme çubuğu"
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-default"
            />
          </div>

          {/* Unboxed Metadata & Playback Speed Control */}
          <div
            className={`flex items-center justify-between gap-2 text-[11px] leading-none tabular-nums ${
              isOutgoing
                ? themeOption.outgoingMetaClass
                : themeOption.incomingMetaClass
            }`}
          >
            <div className="flex items-center gap-1.5 min-w-0 truncate">
              <span>{timeDisplay}</span>
              {msg.mediaSize ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{formatFileSize(msg.mediaSize)}</span>
                </>
              ) : null}
            </div>

            <button
              type="button"
              onClick={handleCycleSpeed}
              aria-label={`Oynatma hızı: ${playbackRate}x. Değiştirmek için dokunun`}
              className={`px-1.5 py-0.5 rounded-md font-semibold text-[11px] transition-colors cursor-pointer shrink-0 ${
                isOutgoing
                  ? 'hover:bg-white/20 text-white'
                  : 'hover:bg-slate-100 dark:hover:bg-slate-700/70 text-gray-700 dark:text-slate-200'
              }`}
            >
              {playbackRate}x
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className={`mt-2 flex items-center justify-between gap-2 text-[11px] leading-snug ${
            isOutgoing ? 'text-white/95' : 'text-red-600 dark:text-red-400'
          }`}
        >
          <span className="min-w-0 break-words">{error}</span>
          <button
            type="button"
            onClick={() => void handleTogglePlay(true)}
            className={`inline-flex items-center gap-1 font-semibold underline underline-offset-2 shrink-0 cursor-pointer ${
              isOutgoing ? 'text-white' : 'text-[#0066FF] dark:text-sky-300'
            }`}
          >
            <RotateCcw className="w-3 h-3" />
            <span>Tekrar</span>
          </button>
        </div>
      )}
    </div>
  );
};
