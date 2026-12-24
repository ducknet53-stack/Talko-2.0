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

interface TalkoAiContextValue {
  config: TalkoAiConfig | null;
  avatarUrl: string | null;
  avatarVersion: number;
  isFounder: boolean;
  status: TalkoAiStatus | null;
  refreshConfig: () => Promise<void>;
  applyConfigLocally: (next: TalkoAiConfig) => void;
}

const TalkoAiContext = createContext<TalkoAiContextValue>({
  config: null,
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
  const [config, setConfig] = useState<TalkoAiConfig | null>(null);
  const [isFounder, setIsFounder] = useState(false);
  const [status, setStatus] = useState<TalkoAiStatus | null>(null);

  const refreshConfig = useCallback(async () => {
    const next = await fetchTalkoAiConfig();
    if (next) setConfig(next);
  }, []);

  const applyConfigLocally = useCallback((next: TalkoAiConfig) => {
    setConfig(next);
  }, []);

  useEffect(() => {
    if (!userId) {
      setIsFounder(false);
      setStatus(null);
      return;
    }

    let cancelled = false;
    void (async () => {
      const [cfg, rpcFounder, apiStatus] = await Promise.all([
        fetchTalkoAiConfig(),
        fetchIsTalkoAiFounderRpc(),
        fetchTalkoAiStatus(),
      ]);
      if (cancelled) return;
      if (cfg) setConfig(cfg);
      if (apiStatus) setStatus(apiStatus);
      setIsFounder(Boolean(rpcFounder || apiStatus?.isFounder));
    })();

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
            setConfig(next);
          }
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      void supabase?.removeChannel(channel);
    };
  }, [userId]);

  const value = useMemo<TalkoAiContextValue>(
    () => ({
      config,
      avatarUrl: config?.avatar_url ?? null,
      avatarVersion: config?.avatar_version ?? 1,
      isFounder,
      status,
      refreshConfig,
      applyConfigLocally,
    }),
    [applyConfigLocally, config, isFounder, refreshConfig, status]
  );

  return (
    <TalkoAiContext.Provider value={value}>{children}</TalkoAiContext.Provider>
  );
};

export function useTalkoAi(): TalkoAiContextValue {
  return useContext(TalkoAiContext);
}
