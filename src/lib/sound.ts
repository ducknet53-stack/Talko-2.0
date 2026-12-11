export type MessageSoundKind = 'sent' | 'received';

export interface SoundPreferences {
  sentEnabled: boolean;
  receivedEnabled: boolean;
}

const SOUND_PREF_KEYS = {
  sent: 'talko-sound-sent-enabled',
  received: 'talko-sound-received-enabled',
} as const;

const SOUND_ASSET_URLS: Record<MessageSoundKind, string> = {
  sent: '/assets/aistudio/message_sent_fb806d2d.wav',
  received: '/assets/aistudio/message_received_bba29933.wav',
};

const SOUND_VOLUMES: Record<MessageSoundKind, number> = {
  sent: 0.48,
  received: 0.62,
};

// Known WAV durations + subtle tail cushion so rapid sounds never clip or stack
const SOUND_PLAY_GUARD_MS: Record<MessageSoundKind, number> = {
  sent: 170,
  received: 430,
};

const SENT_COOLDOWN_MS = 180;
const RECEIVED_NORMAL_COOLDOWN_MS = 750;
const RECEIVED_BURST_COOLDOWN_MS = 2000;
const BURST_WINDOW_MS = 4000;
const BURST_TRIGGER_THRESHOLD = 4;
const STALE_PENDING_MAX_AGE_MS = 2200;
const MAX_SEEN_IDS = 1500;
const PRUNE_TARGET_IDS = 1000;

function readBooleanPreference(key: string, defaultValue: boolean): boolean {
  if (typeof window === 'undefined') return defaultValue;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return defaultValue;
    if (raw === 'false' || raw === '0') return false;
    if (raw === 'true' || raw === '1') return true;
    return defaultValue;
  } catch {
    return defaultValue;
  }
}

function writeBooleanPreference(key: string, value: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, value ? 'true' : 'false');
  } catch {
    // Ignore storage quota or private-mode access errors
  }
}

function trimBoundedSet(set: Set<string>): void {
  if (set.size <= MAX_SEEN_IDS) return;
  const excess = set.size - PRUNE_TARGET_IDS;
  let removed = 0;
  for (const id of set) {
    set.delete(id);
    removed += 1;
    if (removed >= excess) break;
  }
}

class MessageSoundEngine {
  private preferences: SoundPreferences = {
    sentEnabled: readBooleanPreference(SOUND_PREF_KEYS.sent, true),
    receivedEnabled: readBooleanPreference(SOUND_PREF_KEYS.received, true),
  };

  private processedSentIds = new Set<string>();
  private processedReceivedIds = new Set<string>();

  private audioCtx: AudioContext | null = null;
  private decodedBuffers: Partial<Record<MessageSoundKind, AudioBuffer>> = {};
  private rawBuffers: Partial<Record<MessageSoundKind, ArrayBuffer>> = {};
  private fetchPromises: Partial<
    Record<MessageSoundKind, Promise<ArrayBuffer | null>>
  > = {};
  private decodePromises: Partial<
    Record<MessageSoundKind, Promise<AudioBuffer | null>>
  > = {};

  private fallbackElements: Partial<Record<MessageSoundKind, HTMLAudioElement>> =
    {};
  private activeSource: AudioBufferSourceNode | null = null;
  private activeFallbackKind: MessageSoundKind | null = null;

  private hasUserInteracted = false;
  private listenersAttached = false;

  private activePlaybackEndsAt = 0;
  private lastPlayedAt: Record<MessageSoundKind, number> = {
    sent: 0,
    received: 0,
  };
  private recentReceivedTimestamps: number[] = [];

  private pendingRequest: {
    kind: MessageSoundKind;
    enqueuedAt: number;
  } | null = null;
  private flushTimer: number | null = null;

  getPreferences(): SoundPreferences {
    this.preferences = {
      sentEnabled: readBooleanPreference(SOUND_PREF_KEYS.sent, true),
      receivedEnabled: readBooleanPreference(SOUND_PREF_KEYS.received, true),
    };
    return { ...this.preferences };
  }

  setPreference(kind: MessageSoundKind, enabled: boolean): SoundPreferences {
    const key = kind === 'sent' ? SOUND_PREF_KEYS.sent : SOUND_PREF_KEYS.received;
    writeBooleanPreference(key, enabled);
    if (kind === 'sent') {
      this.preferences = { ...this.preferences, sentEnabled: enabled };
    } else {
      this.preferences = { ...this.preferences, receivedEnabled: enabled };
    }

    if (!enabled && this.pendingRequest?.kind === kind) {
      this.pendingRequest = null;
      this.clearFlushTimer();
    }

    if (enabled) {
      this.unlock();
    }

    return { ...this.preferences };
  }

  initListeners(): () => void {
    if (typeof window === 'undefined') return () => {};
    if (this.listenersAttached) return () => {};

    this.listenersAttached = true;

    const handleGestureUnlock = () => {
      this.hasUserInteracted = true;
      this.unlock();
    };

    const handleVisibilityChange = () => {
      if (typeof document === 'undefined') return;
      if (document.visibilityState === 'hidden') {
        // Never hold stale queued audio across background tab pauses
        this.pendingRequest = null;
        this.clearFlushTimer();
        return;
      }

      if (this.hasUserInteracted && this.audioCtx?.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {});
      }
    };

    const gestureEvents: Array<keyof WindowEventMap> = [
      'pointerdown',
      'touchstart',
      'keydown',
      'click',
    ];

    for (const evt of gestureEvents) {
      window.addEventListener(evt, handleGestureUnlock, {
        capture: true,
        passive: true,
      });
    }
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Preload small local WAV bytes once browser is idle (does not trigger AudioContext)
    void this.preloadRawAssets();

    return () => {
      this.listenersAttached = false;
      for (const evt of gestureEvents) {
        window.removeEventListener(evt, handleGestureUnlock, true);
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      this.clearFlushTimer();
    };
  }

  unlock(): void {
    if (typeof window === 'undefined') return;
    this.hasUserInteracted = true;

    const ctx = this.ensureAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          void this.ensureDecodedBuffer('sent');
          void this.ensureDecodedBuffer('received');
        })
        .catch(() => {});
    } else if (ctx) {
      void this.ensureDecodedBuffer('sent');
      void this.ensureDecodedBuffer('received');
    } else {
      this.ensureFallbackElement('sent');
      this.ensureFallbackElement('received');
    }
  }

  markMessageIdsSeen(messageIds: string[]): void {
    if (messageIds.length === 0) return;
    for (const rawId of messageIds) {
      const id = rawId?.trim();
      if (id) {
        this.processedReceivedIds.add(id);
      }
    }
    trimBoundedSet(this.processedReceivedIds);
  }

  resetSessionState(): void {
    this.processedSentIds.clear();
    this.processedReceivedIds.clear();
    this.recentReceivedTimestamps = [];
    this.pendingRequest = null;
    this.clearFlushTimer();
  }

  notifySent(messageId: string | null | undefined): void {
    const id = messageId?.trim();
    if (!id) return;
    if (this.processedSentIds.has(id)) return;
    this.processedSentIds.add(id);
    trimBoundedSet(this.processedSentIds);

    if (!this.preferences.sentEnabled) return;
    this.enqueue('sent');
  }

  notifyReceived(params: {
    messageId: string | null | undefined;
    senderId: string | null | undefined;
    currentUserId: string | null | undefined;
    isDeleted?: boolean;
  }): void {
    const id = params.messageId?.trim();
    const senderId = params.senderId?.trim();
    const currentUserId = params.currentUserId?.trim();
    if (!id || !senderId || !currentUserId) return;
    if (params.isDeleted) return;
    if (senderId === currentUserId) return;
    if (this.processedReceivedIds.has(id)) return;

    this.processedReceivedIds.add(id);
    trimBoundedSet(this.processedReceivedIds);

    if (!this.preferences.receivedEnabled) return;

    const now = Date.now();
    this.recentReceivedTimestamps = this.recentReceivedTimestamps.filter(
      (ts) => now - ts <= BURST_WINDOW_MS
    );
    this.recentReceivedTimestamps.push(now);

    this.enqueue('received');
  }

  private getCooldownMs(kind: MessageSoundKind, now: number): number {
    if (kind === 'sent') return SENT_COOLDOWN_MS;
    this.recentReceivedTimestamps = this.recentReceivedTimestamps.filter(
      (ts) => now - ts <= BURST_WINDOW_MS
    );
    return this.recentReceivedTimestamps.length >= BURST_TRIGGER_THRESHOLD
      ? RECEIVED_BURST_COOLDOWN_MS
      : RECEIVED_NORMAL_COOLDOWN_MS;
  }

  private isHiddenTabBlocked(): boolean {
    if (typeof document === 'undefined') return false;
    if (document.visibilityState !== 'hidden') return false;
    // On mobile/suspended browsers, avoid playing or queuing into a suspended mixer
    return !(this.audioCtx && this.audioCtx.state === 'running');
  }

  private enqueue(kind: MessageSoundKind): void {
    if (typeof window === 'undefined') return;
    if (!this.hasUserInteracted) return;
    if (this.isHiddenTabBlocked()) return;

    const now = Date.now();
    const waitForPlaybackMs = Math.max(0, this.activePlaybackEndsAt - now);
    const waitForCooldownMs = Math.max(
      0,
      this.lastPlayedAt[kind] + this.getCooldownMs(kind, now) - now
    );
    const totalWaitMs = Math.max(waitForPlaybackMs, waitForCooldownMs);

    if (totalWaitMs > 0) {
      // Do not queue stale sounds while tab is backgrounded
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden'
      ) {
        return;
      }

      // Single coalesced pending slot: received keeps priority over sent during bursts
      if (!this.pendingRequest || this.pendingRequest.kind !== 'received' || kind === 'received') {
        this.pendingRequest = { kind, enqueuedAt: now };
      }

      if (this.flushTimer === null) {
        this.flushTimer = window.setTimeout(() => {
          this.flushTimer = null;
          this.flushPending();
        }, totalWaitMs + 15);
      }
      return;
    }

    this.playNow(kind);
  }

  private flushPending(): void {
    const req = this.pendingRequest;
    this.pendingRequest = null;
    if (!req) return;

    const now = Date.now();
    if (now - req.enqueuedAt > STALE_PENDING_MAX_AGE_MS) {
      return;
    }

    if (
      req.kind === 'sent'
        ? !this.preferences.sentEnabled
        : !this.preferences.receivedEnabled
    ) {
      return;
    }

    if (this.isHiddenTabBlocked()) return;

    const waitForPlaybackMs = Math.max(0, this.activePlaybackEndsAt - now);
    const waitForCooldownMs = Math.max(
      0,
      this.lastPlayedAt[req.kind] + this.getCooldownMs(req.kind, now) - now
    );
    const remainingMs = Math.max(waitForPlaybackMs, waitForCooldownMs);

    if (remainingMs > 0) {
      this.pendingRequest = req;
      this.flushTimer = window.setTimeout(() => {
        this.flushTimer = null;
        this.flushPending();
      }, remainingMs + 15);
      return;
    }

    this.playNow(req.kind);
  }

  private clearFlushTimer(): void {
    if (this.flushTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
  }

  private playNow(kind: MessageSoundKind): void {
    const now = Date.now();
    this.lastPlayedAt[kind] = now;
    this.activePlaybackEndsAt = now + SOUND_PLAY_GUARD_MS[kind];

    const ctx = this.ensureAudioContext();
    if (ctx) {
      if (ctx.state === 'suspended') {
        void ctx
          .resume()
          .then(() => {
            void this.playWithWebAudio(ctx, kind);
          })
          .catch(() => {
            this.playWithFallbackAudio(kind);
          });
        return;
      }

      void this.playWithWebAudio(ctx, kind);
      return;
    }

    this.playWithFallbackAudio(kind);
  }

  private async playWithWebAudio(
    ctx: AudioContext,
    kind: MessageSoundKind
  ): Promise<void> {
    try {
      const buffer = await this.ensureDecodedBuffer(kind);
      if (!buffer) {
        this.playWithFallbackAudio(kind);
        return;
      }

      // Guard against hidden-tab race while buffer was decoding
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden' &&
        ctx.state !== 'running'
      ) {
        return;
      }

      if (this.activeSource) {
        try {
          this.activeSource.stop();
          this.activeSource.disconnect();
        } catch {
          // Source already stopped
        }
        this.activeSource = null;
      }

      const source = ctx.createBufferSource();
      const gainNode = ctx.createGain();
      source.buffer = buffer;
      gainNode.gain.value = SOUND_VOLUMES[kind];

      source.connect(gainNode);
      gainNode.connect(ctx.destination);

      this.activeSource = source;
      this.activePlaybackEndsAt =
        Date.now() + Math.max(SOUND_PLAY_GUARD_MS[kind], Math.round(buffer.duration * 1000));

      source.onended = () => {
        if (this.activeSource === source) {
          this.activeSource = null;
        }
        try {
          source.disconnect();
          gainNode.disconnect();
        } catch {
          // Ignore disconnect errors
        }
      };

      source.start(0);
    } catch {
      this.playWithFallbackAudio(kind);
    }
  }

  private ensureAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.audioCtx) return this.audioCtx;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;

    if (!AudioCtx) return null;

    try {
      this.audioCtx = new AudioCtx();
      return this.audioCtx;
    } catch {
      return null;
    }
  }

  private async preloadRawAssets(): Promise<void> {
    await Promise.all([
      this.fetchRawAsset('sent'),
      this.fetchRawAsset('received'),
    ]);
  }

  private fetchRawAsset(kind: MessageSoundKind): Promise<ArrayBuffer | null> {
    const cached = this.rawBuffers[kind];
    if (cached) return Promise.resolve(cached);

    const pending = this.fetchPromises[kind];
    if (pending) return pending;

    if (typeof fetch !== 'function') return Promise.resolve(null);

    const request = fetch(SOUND_ASSET_URLS[kind], { cache: 'force-cache' })
      .then((res) => {
        if (!res.ok) return null;
        return res.arrayBuffer();
      })
      .then((buf) => {
        if (buf) {
          this.rawBuffers[kind] = buf;
        }
        return buf;
      })
      .catch(() => null)
      .finally(() => {
        delete this.fetchPromises[kind];
      });

    this.fetchPromises[kind] = request;
    return request;
  }

  private ensureDecodedBuffer(
    kind: MessageSoundKind
  ): Promise<AudioBuffer | null> {
    const existing = this.decodedBuffers[kind];
    if (existing) return Promise.resolve(existing);

    const pending = this.decodePromises[kind];
    if (pending) return pending;

    const ctx = this.audioCtx;
    if (!ctx) return Promise.resolve(null);

    const promise = this.fetchRawAsset(kind)
      .then(async (raw) => {
        if (!raw || !this.audioCtx) return null;
        // Clone ArrayBuffer because decodeAudioData detaches its input buffer
        const decoded = await this.audioCtx.decodeAudioData(raw.slice(0));
        this.decodedBuffers[kind] = decoded;
        return decoded;
      })
      .catch(() => null)
      .finally(() => {
        delete this.decodePromises[kind];
      });

    this.decodePromises[kind] = promise;
    return promise;
  }

  private ensureFallbackElement(kind: MessageSoundKind): HTMLAudioElement | null {
    if (typeof Audio === 'undefined') return null;
    const existing = this.fallbackElements[kind];
    if (existing) return existing;

    try {
      const audio = new Audio(SOUND_ASSET_URLS[kind]);
      audio.preload = 'auto';
      audio.volume = SOUND_VOLUMES[kind];
      this.fallbackElements[kind] = audio;
      return audio;
    } catch {
      return null;
    }
  }

  private playWithFallbackAudio(kind: MessageSoundKind): void {
    try {
      if (this.activeFallbackKind) {
        const prev = this.fallbackElements[this.activeFallbackKind];
        if (prev && !prev.paused) {
          prev.pause();
          prev.currentTime = 0;
        }
      }

      const audio = this.ensureFallbackElement(kind);
      if (!audio) return;

      audio.volume = SOUND_VOLUMES[kind];
      audio.currentTime = 0;
      this.activeFallbackKind = kind;

      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        void playPromise.catch(() => {});
      }
    } catch {
      // Audio playback must never disrupt messaging
    }
  }
}

const soundEngine = new MessageSoundEngine();

export function getSoundPreferences(): SoundPreferences {
  return soundEngine.getPreferences();
}

export function setSoundPreference(
  kind: MessageSoundKind,
  enabled: boolean
): SoundPreferences {
  return soundEngine.setPreference(kind, enabled);
}

export function initMessageSoundSystem(): () => void {
  return soundEngine.initListeners();
}

export function unlockMessageAudio(): void {
  soundEngine.unlock();
}

export function markMessageIdsSeenForSound(messageIds: string[]): void {
  soundEngine.markMessageIdsSeen(messageIds);
}

export function notifyMessageSentSound(
  messageId: string | null | undefined
): void {
  soundEngine.notifySent(messageId);
}

export function notifyMessageReceivedSound(params: {
  messageId: string | null | undefined;
  senderId: string | null | undefined;
  currentUserId: string | null | undefined;
  isDeleted?: boolean;
}): void {
  soundEngine.notifyReceived(params);
}

export function resetMessageSoundSessionState(): void {
  soundEngine.resetSessionState();
}
