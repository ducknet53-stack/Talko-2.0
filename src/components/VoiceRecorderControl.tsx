import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  Loader2,
  Mic,
  Pause,
  Play,
  RotateCcw,
  SendHorizontal,
  Square,
  Trash2,
} from 'lucide-react';
import { formatFileSize } from '../lib/media';
import {
  VOICE_MAX_DURATION_MS,
  VOICE_MIN_DURATION_MS,
  VOICE_TARGET_BITRATE_BPS,
  detectSupportedVoiceFormat,
  formatVoiceDuration,
  getFriendlyMicError,
  validateVoiceRecording,
} from '../lib/voiceMedia';
import {
  claimVoicePlayback,
  registerVoicePlayer,
} from '../lib/voicePlaybackBus';

export interface VoiceDraftClip {
  blob: Blob;
  durationMs: number;
  mimeType: string;
  previewUrl: string;
}

export type VoiceRecorderState =
  | { phase: 'idle' }
  | {
      phase: 'recording';
      mode: 'tap' | 'hold';
      elapsedMs: number;
      cancelArmed: boolean;
      level: number;
    }
  | {
      phase: 'preview';
      clip: VoiceDraftClip;
      sending: boolean;
      sendError: string | null;
    };

interface VoiceRecorderButtonProps {
  disabled?: boolean;
  onStartTap: () => void;
  onStartHold: (pointerId: number, startX: number) => void;
  onHoldMove: (pointerId: number, clientX: number) => void;
  onHoldEnd: (pointerId: number, clientX: number) => void;
  onHoldCancel: () => void;
}

const HOLD_THRESHOLD_MS = 240;
const SLIDE_CANCEL_DISTANCE_PX = 72;

/**
 * Dual-mode microphone trigger:
 * - Short tap (<240 ms) starts recording in locked/preview mode.
 * - Press & hold (>=240 ms) records immediately; release sends, slide left cancels.
 */
export const VoiceMicTriggerButton: React.FC<VoiceRecorderButtonProps> = ({
  disabled = false,
  onStartTap,
  onStartHold,
  onHoldMove,
  onHoldEnd,
  onHoldCancel,
}) => {
  const holdTimerRef = useRef<number | null>(null);
  const pointerStateRef = useRef<{
    pointerId: number;
    startX: number;
    isHoldMode: boolean;
  } | null>(null);

  const clearTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  useEffect(() => () => clearTimer(), []);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (disabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointerStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      isHoldMode: false,
    };

    clearTimer();
    holdTimerRef.current = window.setTimeout(() => {
      const current = pointerStateRef.current;
      if (!current || current.pointerId !== e.pointerId) return;
      current.isHoldMode = true;
      onStartHold(e.pointerId, current.startX);
    }, HOLD_THRESHOLD_MS);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const current = pointerStateRef.current;
    if (!current || current.pointerId !== e.pointerId) return;
    if (current.isHoldMode) {
      onHoldMove(e.pointerId, e.clientX);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const current = pointerStateRef.current;
    if (!current || current.pointerId !== e.pointerId) return;
    clearTimer();
    pointerStateRef.current = null;

    if (current.isHoldMode) {
      onHoldEnd(e.pointerId, e.clientX);
    } else {
      onStartTap();
    }
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    const current = pointerStateRef.current;
    if (!current || current.pointerId !== e.pointerId) return;
    clearTimer();
    pointerStateRef.current = null;
    if (current.isHoldMode) {
      onHoldCancel();
    }
  };

  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onContextMenu={(e) => e.preventDefault()}
      aria-label="Sesli mesaj kaydet (dokunarak başlat veya basılı tutarak gönder)"
      title="Dokun: kaydet & dinle • Basılı tut: hızlı gönder"
      className="min-w-[44px] min-h-[44px] p-3 bg-[#0066FF] hover:bg-[#0052CC] active:scale-95 text-white rounded-full transition-all shrink-0 disabled:opacity-50 disabled:bg-gray-300 dark:disabled:bg-gray-700 cursor-pointer disabled:cursor-not-allowed flex items-center justify-center touch-none select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066FF]"
    >
      <Mic className="w-5 h-5" />
    </button>
  );
};

interface VoiceRecorderBarProps {
  state: Exclude<VoiceRecorderState, { phase: 'idle' }>;
  onCancel: () => void;
  onStopToPreview: () => void;
  onSendPreview: () => void;
}

/**
 * Replaces the composer bar during active recording or pre-send preview.
 * Pre-send preview lets the user listen, seek, discard, or retry failed uploads.
 */
export const VoiceRecorderBar: React.FC<VoiceRecorderBarProps> = ({
  state,
  onCancel,
  onStopToPreview,
  onSendPreview,
}) => {
  const previewPlayerId = useId();
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [previewTimeSec, setPreviewTimeSec] = useState(0);

  const stopPreview = useCallback(() => {
    const el = previewAudioRef.current;
    if (el && !el.paused) el.pause();
    setPreviewPlaying(false);
  }, []);

  useEffect(() => {
    const unregister = registerVoicePlayer(previewPlayerId, stopPreview);
    return () => {
      unregister();
      stopPreview();
    };
  }, [previewPlayerId, stopPreview]);

  if (state.phase === 'recording') {
    const barHeightScale = Math.min(1, Math.max(0.18, state.level));
    return (
      <div
        role="status"
        aria-live="polite"
        className={`w-full max-w-3xl mx-auto flex items-center gap-2 min-h-[44px] px-2.5 py-1.5 rounded-2xl border transition-colors ${
          state.cancelArmed
            ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900/60'
            : 'bg-gray-100 dark:bg-gray-800 border-gray-200/80 dark:border-gray-700/80'
        }`}
      >
        <button
          type="button"
          onClick={onCancel}
          aria-label="Kaydı iptal et"
          className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-950/60 transition-colors shrink-0 cursor-pointer"
        >
          <Trash2 className="w-5 h-5" />
        </button>

        <div className="flex-1 min-w-0 flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="w-2.5 h-2.5 rounded-full bg-red-500 shrink-0"
          />
          <span className="text-sm font-semibold tabular-nums text-gray-900 dark:text-white shrink-0">
            {formatVoiceDuration(state.elapsedMs)}
          </span>
          <span className="text-xs text-gray-500 dark:text-gray-400 tabular-nums shrink-0">
            / {formatVoiceDuration(VOICE_MAX_DURATION_MS)}
          </span>

          {/* Subtle Audio Activity Bar */}
          <div
            aria-hidden="true"
            className="flex-1 h-6 hidden min-[380px]:flex items-center gap-1 overflow-hidden px-1"
          >
            {[0.45, 0.72, 1, 0.65, 0.88, 0.55, 0.92, 0.5, 0.78, 0.6].map(
              (weight, idx) => (
                <span
                  key={idx}
                  className={`flex-1 max-w-[4px] h-5 rounded-full origin-center transition-transform duration-100 ${
                    state.cancelArmed
                      ? 'bg-red-400/70'
                      : 'bg-[#0066FF] dark:bg-sky-400'
                  }`}
                  style={{
                    transform: `scaleY(${Math.max(0.18, barHeightScale * weight)})`,
                  }}
                />
              )
            )}
          </div>

          {state.mode === 'hold' && (
            <span className="text-xs font-medium text-gray-500 dark:text-gray-400 truncate">
              {state.cancelArmed
                ? 'İptal için bırakın'
                : '← İptal · Bırak: gönder'}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onStopToPreview}
          aria-label="Kaydı durdur ve dinle"
          title="Durdur ve göndermeden önce dinle"
          className="min-w-[44px] min-h-[44px] rounded-full bg-[#0066FF] hover:bg-[#0052CC] text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
        >
          <Square className="w-4 h-4 fill-current" />
        </button>
      </div>
    );
  }

  // Preview phase (supports listening, seeking, discarding, sending & retry on failure)
  const { clip, sending, sendError } = state;
  const totalSec = Math.max(0.5, clip.durationMs / 1000);
  const pct = Math.min(100, Math.max(0, (previewTimeSec / totalSec) * 100));

  const togglePreviewPlay = async () => {
    const el = previewAudioRef.current;
    if (!el) return;
    if (previewPlaying) {
      el.pause();
      setPreviewPlaying(false);
      return;
    }
    claimVoicePlayback(previewPlayerId);
    try {
      await el.play();
      setPreviewPlaying(true);
    } catch {
      setPreviewPlaying(false);
    }
  };

  return (
    <div className="w-full max-w-3xl mx-auto space-y-1.5">
      <audio
        ref={previewAudioRef}
        src={clip.previewUrl}
        preload="metadata"
        onTimeUpdate={(e) => setPreviewTimeSec(e.currentTarget.currentTime)}
        onEnded={() => {
          setPreviewPlaying(false);
          setPreviewTimeSec(0);
          if (previewAudioRef.current) {
            previewAudioRef.current.currentTime = 0;
          }
        }}
        onPause={() => setPreviewPlaying(false)}
      />

      <div className="flex items-center gap-2 min-h-[44px] px-2 py-1.5 rounded-2xl bg-blue-50/75 dark:bg-blue-950/35 border border-blue-200/80 dark:border-blue-900/60">
        <button
          type="button"
          disabled={sending}
          onClick={onCancel}
          aria-label="Ses kaydını sil"
          className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-red-600 dark:text-red-400 hover:bg-red-100/80 dark:hover:bg-red-950/50 transition-colors shrink-0 cursor-pointer disabled:opacity-50"
        >
          <Trash2 className="w-5 h-5" />
        </button>

        <button
          type="button"
          disabled={sending}
          onClick={() => void togglePreviewPlay()}
          aria-label={previewPlaying ? 'Önizlemeyi duraklat' : 'Kaydı dinle'}
          className="min-w-[44px] min-h-[44px] rounded-full bg-white dark:bg-gray-800 text-[#0066FF] dark:text-sky-300 shadow-2xs flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
        >
          {previewPlaying ? (
            <Pause className="w-5 h-5 fill-current" />
          ) : (
            <Play className="w-5 h-5 fill-current translate-x-[1px]" />
          )}
        </button>

        <div className="flex-1 min-w-0 space-y-1">
          <div className="relative h-4 flex items-center">
            <div
              aria-hidden="true"
              className="w-full h-1.5 rounded-full bg-blue-200/70 dark:bg-slate-700 overflow-hidden"
            >
              <div
                className="h-full rounded-full bg-[#0066FF] dark:bg-sky-400"
                style={{ width: `${pct}%` }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={totalSec}
              step={0.1}
              value={Math.min(previewTimeSec, totalSec)}
              onChange={(e) => {
                const next = Number(e.target.value);
                setPreviewTimeSec(next);
                if (previewAudioRef.current) {
                  previewAudioRef.current.currentTime = next;
                }
              }}
              aria-label="Ses önizleme konumu"
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
          </div>

          <div className="flex items-center gap-1.5 text-[11px] leading-none tabular-nums text-gray-600 dark:text-gray-300">
            <span>
              {previewPlaying || previewTimeSec > 0
                ? `${formatVoiceDuration(previewTimeSec * 1000)} / ${formatVoiceDuration(clip.durationMs)}`
                : formatVoiceDuration(clip.durationMs)}
            </span>
            <span aria-hidden="true">·</span>
            <span>{formatFileSize(clip.blob.size)}</span>
          </div>
        </div>

        <button
          type="button"
          disabled={sending}
          onClick={onSendPreview}
          aria-label={sendError ? 'Sesli mesajı tekrar gönder' : 'Sesli mesajı gönder'}
          className="min-w-[44px] min-h-[44px] px-3 bg-[#0066FF] hover:bg-[#0052CC] text-white rounded-full transition-colors shrink-0 disabled:opacity-60 cursor-pointer inline-flex items-center justify-center gap-1.5"
        >
          {sending ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : sendError ? (
            <RotateCcw className="w-4 h-4" />
          ) : (
            <SendHorizontal className="w-5 h-5" />
          )}
        </button>
      </div>

      {sendError && (
        <p
          role="alert"
          className="text-xs text-red-600 dark:text-red-400 px-2"
        >
          {sendError} Tekrar göndermek için sağdaki düğmeye dokunun.
        </p>
      )}
    </div>
  );
};

interface UseVoiceRecorderControllerParams {
  onSendVoice: (clip: VoiceDraftClip) => Promise<{ ok: boolean; error: string | null }>;
  onError: (message: string) => void;
  onBeforeRecord?: () => void;
}

/**
 * Manages MediaRecorder lifecycle, lazy mic permissions, 2-min auto-stop,
 * slide-to-cancel, audio level meter, and preview/retry state.
 */
export function useVoiceRecorderController({
  onSendVoice,
  onError,
  onBeforeRecord,
}: UseVoiceRecorderControllerParams) {
  const [state, setState] = useState<VoiceRecorderState>({ phase: 'idle' });
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef<number>(0);
  const finalizeActionRef = useRef<'preview' | 'send' | 'cancel'>('preview');
  const formatRef = useRef<ReturnType<typeof detectSupportedVoiceFormat>>(null);
  const holdStartXRef = useRef<number>(0);
  const cancelArmedRef = useRef<boolean>(false);
  const activeModeRef = useRef<'tap' | 'hold'>('tap');
  const startingRef = useRef(false);
  const previewUrlRef = useRef<string | null>(null);

  const releaseMediaResources = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    mediaRecorderRef.current = null;
  }, []);

  const revokePreviewUrl = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
  }, []);

  const cancelAll = useCallback(() => {
    finalizeActionRef.current = 'cancel';
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        releaseMediaResources();
      }
    } else {
      releaseMediaResources();
    }
    revokePreviewUrl();
    chunksRef.current = [];
    setState({ phase: 'idle' });
  }, [releaseMediaResources, revokePreviewUrl]);

  useEffect(() => {
    return () => {
      finalizeActionRef.current = 'cancel';
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // noop
        }
      }
      releaseMediaResources();
      revokePreviewUrl();
    };
  }, [releaseMediaResources, revokePreviewUrl]);

  const sendClip = useCallback(
    async (clip: VoiceDraftClip) => {
      setState({ phase: 'preview', clip, sending: true, sendError: null });
      const res = await onSendVoice(clip);
      if (res.ok) {
        revokePreviewUrl();
        setState({ phase: 'idle' });
      } else {
        setState({
          phase: 'preview',
          clip,
          sending: false,
          sendError: res.error || 'Sesli mesaj gönderilemedi.',
        });
      }
    },
    [onSendVoice, revokePreviewUrl]
  );

  const finishRecording = useCallback(
    (action: 'preview' | 'send' | 'cancel') => {
      finalizeActionRef.current = action;
      const recorder = mediaRecorderRef.current;
      if (!recorder || recorder.state === 'inactive') {
        if (action === 'cancel') {
          releaseMediaResources();
          setState({ phase: 'idle' });
        }
        return;
      }
      try {
        recorder.stop();
      } catch {
        releaseMediaResources();
        setState({ phase: 'idle' });
      }
    },
    [releaseMediaResources]
  );

  const startRecording = useCallback(
    async (mode: 'tap' | 'hold', startX = 0) => {
      if (startingRef.current || mediaRecorderRef.current) return;
      const selectedFormat = detectSupportedVoiceFormat();
      if (!selectedFormat) {
        onError(
          'Tarayıcınız sesli mesaj kaydını desteklemiyor (destekli biçim bulunamadı).'
        );
        return;
      }

      startingRef.current = true;
      onBeforeRecord?.();
      claimVoicePlayback('voice-recorder-active');
      activeModeRef.current = mode;
      holdStartXRef.current = startX;
      cancelArmedRef.current = false;
      formatRef.current = selectedFormat;
      chunksRef.current = [];
      finalizeActionRef.current = mode === 'hold' ? 'send' : 'preview';

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } catch (err) {
        startingRef.current = false;
        onError(getFriendlyMicError(err));
        return;
      }

      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, {
          mimeType: selectedFormat.recorderMimeType,
          audioBitsPerSecond: VOICE_TARGET_BITRATE_BPS,
        });
      } catch {
        for (const track of stream.getTracks()) track.stop();
        startingRef.current = false;
        onError('Ses kaydedici desteklenen biçimde başlatılamadı.');
        return;
      }

      streamRef.current = stream;
      mediaRecorderRef.current = recorder;
      startedAtRef.current = Date.now();
      startingRef.current = false;

      // Optional live level meter using Web Audio AnalyserNode
      let currentLevel = 0.2;
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          audioCtxRef.current = ctx;
          const samples = new Uint8Array(analyser.frequencyBinCount);
          const tickLevel = () => {
            if (!mediaRecorderRef.current) return;
            analyser.getByteTimeDomainData(samples);
            let sum = 0;
            for (let i = 0; i < samples.length; i += 1) {
              const v = (samples[i] - 128) / 128;
              sum += v * v;
            }
            const rms = Math.sqrt(sum / samples.length);
            currentLevel = Math.min(1, rms * 4.5);
            rafRef.current = window.requestAnimationFrame(tickLevel);
          };
          rafRef.current = window.requestAnimationFrame(tickLevel);
        }
      } catch {
        // Level meter is decorative enhancement; recording proceeds cleanly without it
      }

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const elapsedMs = Math.min(
          VOICE_MAX_DURATION_MS,
          Math.max(0, Date.now() - startedAtRef.current)
        );
        const action = finalizeActionRef.current;
        const mimeType =
          formatRef.current?.baseMimeType ??
          recorder.mimeType ??
          'audio/webm';
        const recordedBlob = new Blob(chunksRef.current, { type: mimeType });
        chunksRef.current = [];
        releaseMediaResources();

        if (action === 'cancel') {
          setState({ phase: 'idle' });
          return;
        }

        if (elapsedMs < VOICE_MIN_DURATION_MS || recordedBlob.size <= 0) {
          onError('Ses kaydı çok kısa. Lütfen biraz daha uzun konuşun.');
          setState({ phase: 'idle' });
          return;
        }

        const check = validateVoiceRecording({
          blob: recordedBlob,
          durationMs: elapsedMs,
          mimeType,
        });
        if (!check.valid || !check.baseMimeType) {
          onError(check.error || 'Ses kaydı doğrulanamadı.');
          setState({ phase: 'idle' });
          return;
        }

        revokePreviewUrl();
        const previewUrl = URL.createObjectURL(recordedBlob);
        previewUrlRef.current = previewUrl;
        const clip: VoiceDraftClip = {
          blob: recordedBlob,
          durationMs: elapsedMs,
          mimeType: check.baseMimeType,
          previewUrl,
        };

        if (action === 'send') {
          void sendClip(clip);
        } else {
          setState({ phase: 'preview', clip, sending: false, sendError: null });
        }
      };

      recorder.start(250);
      setState({
        phase: 'recording',
        mode,
        elapsedMs: 0,
        cancelArmed: false,
        level: currentLevel,
      });

      timerRef.current = window.setInterval(() => {
        const elapsed = Date.now() - startedAtRef.current;
        if (elapsed >= VOICE_MAX_DURATION_MS) {
          finishRecording('preview');
          return;
        }
        setState((prev) =>
          prev.phase === 'recording'
            ? {
                ...prev,
                elapsedMs: elapsed,
                cancelArmed: cancelArmedRef.current,
                level: currentLevel,
              }
            : prev
        );
      }, 120);
    },
    [
      finishRecording,
      onBeforeRecord,
      onError,
      releaseMediaResources,
      revokePreviewUrl,
      sendClip,
    ]
  );

  const handleHoldMove = useCallback((_pointerId: number, clientX: number) => {
    const deltaX = holdStartXRef.current - clientX;
    const shouldCancel = deltaX >= SLIDE_CANCEL_DISTANCE_PX;
    if (shouldCancel !== cancelArmedRef.current) {
      cancelArmedRef.current = shouldCancel;
      setState((prev) =>
        prev.phase === 'recording'
          ? { ...prev, cancelArmed: shouldCancel }
          : prev
      );
    }
  }, []);

  const handleHoldEnd = useCallback(
    (_pointerId: number, clientX: number) => {
      const shouldCancel =
        cancelArmedRef.current ||
        holdStartXRef.current - clientX >= SLIDE_CANCEL_DISTANCE_PX;
      finishRecording(shouldCancel ? 'cancel' : 'send');
    },
    [finishRecording]
  );

  const handleSendPreview = useCallback(() => {
    if (state.phase === 'preview' && !state.sending) {
      void sendClip(state.clip);
    }
  }, [sendClip, state]);

  return {
    state,
    startTapRecording: () => void startRecording('tap', 0),
    startHoldRecording: (_id: number, startX: number) =>
      void startRecording('hold', startX),
    handleHoldMove,
    handleHoldEnd,
    handleHoldCancel: cancelAll,
    stopToPreview: () => finishRecording('preview'),
    cancelAll,
    sendPreview: handleSendPreview,
  };
}
