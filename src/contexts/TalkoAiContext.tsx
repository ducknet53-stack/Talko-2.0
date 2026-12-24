import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { supabase } from '../lib/supabase';
import {
  fetchIsTalkoAiFounderRpc,
  fetchTalkoAiConfig,
  fetchTalkoAiStatus,
} from '../lib/talkoAi';
import type { TalkoAiConfig, TalkoAiStatus } from '../types/talko';

const CONFIG_CACHE_KEY = 'talko:spark:config:v1';
const preloadedUrls = new Set<string>();

function readCachedConfig(): TalkoAiConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CONFIG_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TalkoAiConfig>;
    if (
      parsed &&
      parsed.id === 1 &&
      (parsed.avatar_url === null || typeof parsed.avatar_url === 'string')
    ) {
      return {
        id: 1,
        avatar_url: parsed.avatar_url ?? null,
        avatar_path: typeof parsed.avatar_path === 'string' ? parsed.avatar_path : null,
        avatar_version:
          typeof parsed.avatar_version === 'number' ? parsed.avatar_version : 1,
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeCachedConfig(cfg: TalkoAiConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      CONFIG_CACHE_KEY,
      JSON.stringify({
        id: 1,
        avatar_url: cfg.avatar_url ?? null,
        avatar_path: cfg.avatar_path ?? null,
        avatar_version: cfg.avatar_version ?? 1,
      })
    );
  } catch {
    // ignore storage errors
  }
}

export function preloadTalkoSparkImage(url: string | null | undefined): void {
  if (!url || typeof window === 'undefined' || preloadedUrls.has(url)) return;
  preloadedUrls.add(url);

  try {
    const existing = document.head.querySelector<HTMLLinkElement>(
      'link[data-talko-spark-preload="true"]'
    );
    if (existing) {
      existing.href = url;
    } else {
      const link = document.createElement('link');
      link.rel = 'preload';
      link.as = 'image';
      link.href = url;
      link.dataset.talkoSparkPreload = 'true';
      document.head.appendChild(link);
    }
  } catch {
    // ignore head manipulation errors
  }

  const img = new Image();
  img.decoding = 'async';
  img.referrerPolicy = 'no-referrer';
  img.src = url;
}

// Start fetching the cached photo before React even finishes mounting.
const initialCachedConfig = readCachedConfig();
if (initialCachedConfig?.avatar_url) {
  preloadTalkoSparkImage(initialCachedConfig.avatar_url);
}

interface TalkoAiContextValue {
  config: TalkoAiConfig | null;
  configLoaded: boolean;
  avatarUrl: string | null;
  avatarVersion: number;
  isFounder: boolean;
  status: TalkoAiStatus | null;
  refreshConfig: () => Promise<void>;
  applyConfigLocally: (next: TalkoAiConfig) => void;
}

const TalkoAiContext = createContext<TalkoAiContextValue>({
  config: null,
  configLoaded: false,
  avatarUrl: null,
  avatarVersion: 1,
  isFounder: false,
  status: null,
  refreshConfig: async () => {},
  applyConfigLocally: () => {},
});

interface TalkoAiProviderProps {
  userId: string | null;
  children: React.ReactNode;
}

export const TalkoAiProvider: React.FC<TalkoAiProviderProps> = ({
  userId,
  children,
}) => {
  const [config, setConfig] = useState<TalkoAiConfig | null>(() => readCachedConfig());
  const [configLoaded, setConfigLoaded] = useState<boolean>(() =>
    Boolean(readCachedConfig())
  );
  const [isFounder, setIsFounder] = useState(false);
  const [status, setStatus] = useState<TalkoAiStatus | null>(null);

  const commitConfig = useCallback((next: TalkoAiConfig) => {
    setConfig(next);
    setConfigLoaded(true);
    writeCachedConfig(next);
    if (next.avatar_url) {
      preloadTalkoSparkImage(next.avatar_url);
    }
  }, []);

  const refreshConfig = useCallback(async () => {
    const next = await fetchTalkoAiConfig();
    if (next) {
      commitConfig(next);
    } else {
      setConfigLoaded(true);
    }
  }, [commitConfig]);

  const applyConfigLocally = useCallback(
    (next: TalkoAiConfig) => {
      commitConfig(next);
    },
    [commitConfig]
  );

  useEffect(() => {
    if (!userId) {
      setIsFounder(false);
      setStatus(null);
      return;
    }

    let cancelled = false;

    // 1. Fetch avatar config immediately on its own — never blocked by /api/ai/status.
    void fetchTalkoAiConfig().then((cfg) => {
      if (cancelled) return;
      if (cfg) {
        commitConfig(cfg);
      } else {
        setConfigLoaded(true);
      }
    });

    // 2. Fetch founder flag independently.
    let rpcFounderVal = false;
    void fetchIsTalkoAiFounderRpc().then((val) => {
      if (cancelled) return;
      rpcFounderVal = val;
      if (val) setIsFounder(true);
    });

    // 3. Fetch status independently (can be slower due to backend checks).
    void fetchTalkoAiStatus().then((apiStatus) => {
      if (cancelled || !apiStatus) return;
      setStatus(apiStatus);
      setIsFounder(Boolean(rpcFounderVal || apiStatus.isFounder));
    });

    if (!supabase) return () => { cancelled = true; };

    const channel = supabase
      .channel('talko-ai-config-sync')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'talko_ai_config',
        },
        (payload) => {
          const next = payload.new as TalkoAiConfig | undefined;
          if (next && next.id === 1) {
            commitConfig(next);
          }
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      void supabase?.removeChannel(channel);
    };
  }, [commitConfig, userId]);

  const value = useMemo<TalkoAiContextValue>(
    () => ({
      config,
      configLoaded,
      avatarUrl: config?.avatar_url ?? null,
      avatarVersion: config?.avatar_version ?? 1,
      isFounder,
      status,
      refreshConfig,
      applyConfigLocally,
    }),
    [applyConfigLocally, config, configLoaded, isFounder, refreshConfig, status]
  );

  return (
    <TalkoAiContext.Provider value={value}>{children}</TalkoAiContext.Provider>
  );
};

export function useTalkoAi(): TalkoAiContextValue {
  return useContext(TalkoAiContext);
}
