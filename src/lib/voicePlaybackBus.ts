type StopListener = () => void;

const listeners = new Map<string, StopListener>();

/**
 * Ensures only one voice clip plays at a time across chat bubbles and the
 * pre-send recorder preview bar.
 */
export function registerVoicePlayer(id: string, stopFn: StopListener): () => void {
  listeners.set(id, stopFn);
  return () => {
    if (listeners.get(id) === stopFn) {
      listeners.delete(id);
    }
  };
}

export function claimVoicePlayback(activeId: string): void {
  for (const [id, stopFn] of listeners.entries()) {
    if (id !== activeId) {
      stopFn();
    }
  }
}

export function stopAllVoicePlayback(): void {
  for (const stopFn of listeners.values()) {
    stopFn();
  }
}
