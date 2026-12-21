const VOICE_CACHE_DB_NAME = 'talko_voice_cache_v1';
const VOICE_CACHE_STORE = 'entries';
const VOICE_CACHE_MAX_BYTES = 30 * 1024 * 1024; // 30 MB cihaz önbelleği üst sınırı

interface CachedVoiceEntry {
  key: string; // `${userId}::${mediaPath}`
  userId: string;
  mediaPath: string;
  mimeType: string;
  size: number;
  blob: Blob;
  lastAccessedAt: number;
}

const memoryFallback = new Map<string, CachedVoiceEntry>();
let activeCacheUserId: string | null = null;
let dbPromise: Promise<IDBDatabase | null> | null = null;

function buildCacheKey(userId: string, mediaPath: string): string {
  return `${userId}::${mediaPath}`;
}

function openVoiceCacheDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(VOICE_CACHE_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(VOICE_CACHE_STORE)) {
          const store = db.createObjectStore(VOICE_CACHE_STORE, {
            keyPath: 'key',
          });
          store.createIndex('userId', 'userId', { unique: false });
          store.createIndex('lastAccessedAt', 'lastAccessedAt', {
            unique: false,
          });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

function trimMemoryFallback(maxBytes: number): void {
  let total = 0;
  for (const entry of memoryFallback.values()) {
    total += entry.size;
  }
  if (total <= maxBytes) return;

  const sorted = Array.from(memoryFallback.values()).sort(
    (a, b) => a.lastAccessedAt - b.lastAccessedAt
  );
  for (const entry of sorted) {
    if (total <= maxBytes) break;
    memoryFallback.delete(entry.key);
    total -= entry.size;
  }
}

async function enforceLruCap(db: IDBDatabase): Promise<void> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(VOICE_CACHE_STORE, 'readwrite');
      const store = tx.objectStore(VOICE_CACHE_STORE);
      const getAllReq = store.getAll();

      getAllReq.onsuccess = () => {
        const items = (getAllReq.result ?? []) as CachedVoiceEntry[];
        let total = items.reduce((sum, item) => sum + (item.size || 0), 0);
        if (total <= VOICE_CACHE_MAX_BYTES) return;

        items.sort((a, b) => a.lastAccessedAt - b.lastAccessedAt);
        for (const item of items) {
          if (total <= VOICE_CACHE_MAX_BYTES) break;
          store.delete(item.key);
          total -= item.size || 0;
        }
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Ensures the active session user owns the local voice cache; clears any
 * previous account's private cached voice clips immediately on account switch.
 */
export async function syncVoiceCacheSessionUser(
  userId: string | null
): Promise<void> {
  if (activeCacheUserId && activeCacheUserId !== userId) {
    await clearAllVoiceCache();
  }
  activeCacheUserId = userId;
}

export async function getCachedVoiceBlob(
  userId: string,
  mediaPath: string
): Promise<Blob | null> {
  if (!userId || !mediaPath) return null;
  const key = buildCacheKey(userId, mediaPath);
  const now = Date.now();

  const db = await openVoiceCacheDb();
  if (!db) {
    const mem = memoryFallback.get(key);
    if (!mem || mem.userId !== userId) return null;
    mem.lastAccessedAt = now;
    return mem.blob;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(VOICE_CACHE_STORE, 'readwrite');
      const store = tx.objectStore(VOICE_CACHE_STORE);
      const req = store.get(key);
      let found: Blob | null = null;

      req.onsuccess = () => {
        const entry = req.result as CachedVoiceEntry | undefined;
        if (!entry || entry.userId !== userId || !(entry.blob instanceof Blob)) {
          return;
        }
        found = entry.blob;
        entry.lastAccessedAt = now;
        store.put(entry);
      };

      tx.oncomplete = () => resolve(found);
      tx.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function putCachedVoiceBlob(params: {
  userId: string;
  mediaPath: string;
  blob: Blob;
  mimeType?: string | null;
}): Promise<void> {
  const { userId, mediaPath, blob } = params;
  if (!userId || !mediaPath || blob.size <= 0 || blob.size > VOICE_CACHE_MAX_BYTES) {
    return;
  }

  const key = buildCacheKey(userId, mediaPath);
  const entry: CachedVoiceEntry = {
    key,
    userId,
    mediaPath,
    mimeType: params.mimeType || blob.type || 'audio/webm',
    size: blob.size,
    blob,
    lastAccessedAt: Date.now(),
  };

  const db = await openVoiceCacheDb();
  if (!db) {
    memoryFallback.set(key, entry);
    trimMemoryFallback(VOICE_CACHE_MAX_BYTES);
    return;
  }

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(VOICE_CACHE_STORE, 'readwrite');
      tx.objectStore(VOICE_CACHE_STORE).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });

  await enforceLruCap(db);
}

export async function removeCachedVoiceBlob(
  mediaPath?: string | null,
  userId?: string | null
): Promise<void> {
  const trimmedPath = mediaPath?.trim();
  if (!trimmedPath) return;

  for (const [key, entry] of memoryFallback.entries()) {
    if (
      entry.mediaPath === trimmedPath &&
      (!userId || entry.userId === userId)
    ) {
      memoryFallback.delete(key);
    }
  }

  const db = await openVoiceCacheDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(VOICE_CACHE_STORE, 'readwrite');
      const store = tx.objectStore(VOICE_CACHE_STORE);
      if (userId) {
        store.delete(buildCacheKey(userId, trimmedPath));
      } else {
        const req = store.getAll();
        req.onsuccess = () => {
          const items = (req.result ?? []) as CachedVoiceEntry[];
          for (const item of items) {
            if (item.mediaPath === trimmedPath) {
              store.delete(item.key);
            }
          }
        };
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Clears all locally cached voice clips (never touches server Storage).
 * Called on sign-out and account switch so no account can access another's clips.
 */
export async function clearAllVoiceCache(): Promise<void> {
  memoryFallback.clear();
  const db = await openVoiceCacheDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(VOICE_CACHE_STORE, 'readwrite');
      tx.objectStore(VOICE_CACHE_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}
