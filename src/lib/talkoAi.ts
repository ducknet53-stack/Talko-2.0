import type {
  TalkoAiActionPayload,
  TalkoAiConfig,
  TalkoAiDmMessage,
  TalkoAiMemoryItem,
  TalkoAiStatus,
} from '../types/talko';
import { supabase } from './supabase';

const TALKO_AI_MENTION_RE = /(^|\s)@(talkoai|talkospark)\b/i;

export function hasTalkoAiMention(text?: string | null): boolean {
  if (!text) return false;
  return TALKO_AI_MENTION_RE.test(text);
}

export function extractActionFromMetadata(
  metadata: Record<string, unknown> | null | undefined
): TalkoAiActionPayload | null {
  if (!metadata || typeof metadata !== 'object') return null;
  const raw = metadata.action;
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Record<string, unknown>;
  const type = candidate.type;
  if (
    type === 'bio_draft' &&
    typeof candidate.bio === 'string' &&
    candidate.bio.trim()
  ) {
    return {
      type,
      title: typeof candidate.title === 'string' ? candidate.title : undefined,
      bio: candidate.bio,
    };
  }
  if (
    type === 'message_draft' &&
    typeof candidate.text === 'string' &&
    candidate.text.trim()
  ) {
    return {
      type,
      title: typeof candidate.title === 'string' ? candidate.title : undefined,
      text: candidate.text,
    };
  }
  if (
    type === 'poll_draft' &&
    typeof candidate.question === 'string' &&
    candidate.question.trim() &&
    Array.isArray(candidate.options)
  ) {
    const options = candidate.options.filter(
      (o): o is string => typeof o === 'string' && Boolean(o.trim())
    );
    if (options.length >= 2) {
      return {
        type,
        question: candidate.question,
        options,
      };
    }
  }
  if (
    type === 'group_activity' &&
    typeof candidate.title === 'string' &&
    candidate.title.trim()
  ) {
    return {
      type,
      title: candidate.title,
      description:
        typeof candidate.description === 'string'
          ? candidate.description
          : undefined,
    };
  }
  return null;
}

export function extractPollIdFromMetadata(
  metadata: Record<string, unknown> | null | undefined
): string | null {
  if (!metadata || typeof metadata !== 'object') return null;
  const raw = metadata.pollId;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

async function getAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function fetchTalkoAiConfig(): Promise<TalkoAiConfig | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('talko_ai_config')
    .select('id, avatar_url, avatar_path, avatar_version, updated_by, updated_at')
    .eq('id', 1)
    .maybeSingle();
  if (error || !data) return null;
  return data as TalkoAiConfig;
}

export async function fetchIsTalkoAiFounderRpc(): Promise<boolean> {
  if (!supabase) return false;
  const { data, error } = await supabase.rpc('is_talko_ai_founder');
  if (error) return false;
  return data === true;
}

export async function fetchTalkoAiStatus(): Promise<TalkoAiStatus | null> {
  const token = await getAccessToken();
  if (!token) return null;
  try {
    const res = await fetch('/api/ai/status', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    return (await res.json()) as TalkoAiStatus;
  } catch {
    return null;
  }
}

export const TALKO_SPARK_DM_CHAT_ID = '__talko_spark_dm__';

export interface TalkoAiDmLatestSummary {
  role: 'user' | 'assistant';
  body: string;
  createdAt: string;
}

export async function fetchTalkoAiDmLatestSummary(
  userId: string
): Promise<TalkoAiDmLatestSummary | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('talko_ai_dm_messages')
    .select('role, body, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !data) return null;
  return {
    role: data.role === 'user' ? 'user' : 'assistant',
    body: String(data.body || ''),
    createdAt: String(data.created_at || ''),
  };
}

export async function fetchTalkoAiDmMessages(
  userId: string
): Promise<{ messages: TalkoAiDmMessage[]; error: string | null }> {
  if (!supabase) return { messages: [], error: 'Supabase bağlantısı hazır değil.' };
  const { data, error } = await supabase
    .from('talko_ai_dm_messages')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: true })
    .limit(120);

  if (error) {
    if (/does not exist|42P01|schema cache/i.test(error.message)) {
      return {
        messages: [],
        error:
          'Talko Spark veritabanı migration dosyası henüz uygulanmamış. Lütfen supabase/migrations/20261224_talko_ai_2_0.sql betiğini çalıştırın.',
      };
    }
    return { messages: [], error: 'Sohbet geçmişi yüklenemedi.' };
  }
  return { messages: (data ?? []) as TalkoAiDmMessage[], error: null };
}

export async function clearTalkoAiDmHistory(
  userId: string
): Promise<{ ok: boolean; error: string | null }> {
  if (!supabase) return { ok: false, error: 'Supabase bağlantısı hazır değil.' };
  const { error } = await supabase
    .from('talko_ai_dm_messages')
    .delete()
    .eq('user_id', userId);
  if (error) return { ok: false, error: 'Sohbet geçmişi temizlenemedi.' };
  return { ok: true, error: null };
}

export async function streamTalkoAiDmMessage(params: {
  idempotencyKey: string;
  message: string;
  imageBase64?: string | null;
  imageMime?: string | null;
  signal?: AbortSignal;
  onPreparing?: (info: {
    requestId: string;
    userMessage: TalkoAiDmMessage | null;
  }) => void;
  onDelta?: (delta: string, requestId: string) => void;
  onCompleted?: (info: {
    requestId: string;
    message: TalkoAiDmMessage;
    action: TalkoAiActionPayload | null;
  }) => void;
  onError?: (errorText: string) => void;
}): Promise<void> {
  const token = await getAccessToken();
  if (!token) {
    params.onError?.('Oturum doğrulanamadı. Lütfen yeniden giriş yapın.');
    return;
  }

  let response: Response;
  try {
    response = await fetch('/api/ai/dm/stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        idempotencyKey: params.idempotencyKey,
        message: params.message,
        imageBase64: params.imageBase64 ?? undefined,
        imageMime: params.imageMime ?? undefined,
      }),
      signal: params.signal,
    });
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') return;
    params.onError?.('Talko Spark sunucusuna ulaşılamadı. Bağlantınızı kontrol edin.');
    return;
  }

  if (!response.ok || !response.body) {
    let message = 'Talko Spark yanıt veremedi.';
    try {
      const json = (await response.json()) as { error?: string };
      if (json?.error) message = json.error;
    } catch {
      // keep fallback message
    }
    params.onError?.(message);
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let receivedTerminalEvent = false;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const chunks = buffer.split('\n\n');
      buffer = chunks.pop() ?? '';

      for (const chunk of chunks) {
        const lines = chunk.split('\n');
        let eventName = 'message';
        let dataLine = '';
        for (const line of lines) {
          if (line.startsWith('event:')) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            dataLine += line.slice(5).trim();
          }
        }
        if (!dataLine) continue;

        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(dataLine) as Record<string, unknown>;
        } catch {
          continue;
        }

        if (eventName === 'preparing') {
          params.onPreparing?.({
            requestId: String(parsed.requestId || ''),
            userMessage: (parsed.userMessage as TalkoAiDmMessage | null) ?? null,
          });
        } else if (eventName === 'delta') {
          const delta = typeof parsed.delta === 'string' ? parsed.delta : '';
          if (delta) {
            params.onDelta?.(delta, String(parsed.requestId || ''));
          }
        } else if (eventName === 'completed') {
          receivedTerminalEvent = true;
          params.onCompleted?.({
            requestId: String(parsed.requestId || ''),
            message: parsed.message as TalkoAiDmMessage,
            action: (parsed.action as TalkoAiActionPayload | null) ?? null,
          });
        } else if (eventName === 'error') {
          receivedTerminalEvent = true;
          params.onError?.(
            typeof parsed.error === 'string'
              ? parsed.error
              : 'Yanıt üretimi sırasında bir hata oluştu.'
          );
        }
      }
    }

    if (!receivedTerminalEvent) {
      params.onError?.('Bağlantı erken kesildi. Lütfen tekrar deneyin.');
    }
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') return;
    if (!receivedTerminalEvent) {
      params.onError?.('Yanıt akışı kesildi. Lütfen tekrar deneyin.');
    }
  }
}

export async function invokeGroupTalkoAi(params: {
  conversationId: string;
  triggerMessageId: string;
}): Promise<{ ok: boolean; error?: string }> {
  const token = await getAccessToken();
  if (!token) return { ok: false, error: 'Oturum doğrulanamadı.' };

  try {
    const res = await fetch('/api/ai/group/invoke', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(params),
    });
    if (!res.ok) {
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      return {
        ok: false,
        error: json.error || 'Talko Spark çağrısı başlatılamadı.',
      };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Talko Spark sunucusuna ulaşılamadı.' };
  }
}

export async function uploadFounderTalkoAiAvatar(
  file: File
): Promise<{ config: TalkoAiConfig | null; error: string | null }> {
  const allowed = new Set(['image/png', 'image/jpeg', 'image/webp']);
  if (!allowed.has(file.type)) {
    return { config: null, error: 'Yalnızca PNG, JPG veya WebP yükleyebilirsiniz.' };
  }
  if (file.size > 2 * 1024 * 1024) {
    return { config: null, error: 'Profil fotoğrafı en fazla 2 MB olabilir.' };
  }

  const token = await getAccessToken();
  if (!token) return { config: null, error: 'Oturum doğrulanamadı.' };

  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Dosya okunamadı.'));
    reader.readAsDataURL(file);
  });

  try {
    const res = await fetch('/api/ai/founder/avatar', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ imageBase64: base64 }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      config?: TalkoAiConfig;
      error?: string;
    };
    if (!res.ok || !json.config) {
      return {
        config: null,
        error: json.error || 'Fotoğraf kaydedilemedi. Mevcut görsel korundu.',
      };
    }
    return { config: json.config, error: null };
  } catch {
    return {
      config: null,
      error: 'Sunucuya ulaşılamadı. Mevcut görsel korundu.',
    };
  }
}

export async function resetFounderTalkoAiAvatar(): Promise<{
  config: TalkoAiConfig | null;
  error: string | null;
}> {
  const token = await getAccessToken();
  if (!token) return { config: null, error: 'Oturum doğrulanamadı.' };

  try {
    const res = await fetch('/api/ai/founder/avatar', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = (await res.json().catch(() => ({}))) as {
      config?: TalkoAiConfig;
      error?: string;
    };
    if (!res.ok || !json.config) {
      return { config: null, error: json.error || 'Varsayılana dönülemedi.' };
    }
    return { config: json.config, error: null };
  } catch {
    return { config: null, error: 'Sunucuya ulaşılamadı.' };
  }
}

// --- Memory & Settings ---
export async function fetchPersonalAiMemoryState(userId: string): Promise<{
  enabled: boolean;
  memories: TalkoAiMemoryItem[];
  error: string | null;
}> {
  if (!supabase) return { enabled: false, memories: [], error: 'Supabase bağlantısı yok.' };
  const [settingsRes, memRes] = await Promise.all([
    supabase
      .from('talko_ai_user_settings')
      .select('memory_enabled')
      .eq('user_id', userId)
      .maybeSingle(),
    supabase
      .from('talko_ai_memories')
      .select('*')
      .eq('scope', 'personal')
      .eq('user_id', userId)
      .order('created_at', { ascending: false }),
  ]);

  if (memRes.error) {
    return {
      enabled: false,
      memories: [],
      error: 'Hafıza ayarları yüklenemedi (migration uygulanmış mı kontrol edin).',
    };
  }

  return {
    enabled: Boolean(settingsRes.data?.memory_enabled),
    memories: (memRes.data ?? []) as TalkoAiMemoryItem[],
    error: null,
  };
}

export async function setPersonalAiMemoryEnabled(
  userId: string,
  enabled: boolean
): Promise<string | null> {
  if (!supabase) return 'Supabase bağlantısı yok.';
  const { error } = await supabase.from('talko_ai_user_settings').upsert(
    {
      user_id: userId,
      memory_enabled: enabled,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' }
  );
  return error ? 'Hafıza ayarı kaydedilemedi.' : null;
}

export async function addPersonalAiMemory(
  userId: string,
  content: string
): Promise<{ item: TalkoAiMemoryItem | null; error: string | null }> {
  if (!supabase) return { item: null, error: 'Supabase bağlantısı yok.' };
  const trimmed = content.trim();
  if (!trimmed || trimmed.length > 400) {
    return { item: null, error: 'Hafıza notu 1–400 karakter olmalıdır.' };
  }
  const { data, error } = await supabase
    .from('talko_ai_memories')
    .insert({
      scope: 'personal',
      user_id: userId,
      conversation_id: null,
      content: trimmed,
      created_by: userId,
    })
    .select('*')
    .single();
  if (error || !data) {
    return { item: null, error: 'Hafıza notu kaydedilemedi.' };
  }
  return { item: data as TalkoAiMemoryItem, error: null };
}

export async function deleteAiMemory(memoryId: string): Promise<string | null> {
  if (!supabase) return 'Supabase bağlantısı yok.';
  const { error } = await supabase
    .from('talko_ai_memories')
    .delete()
    .eq('id', memoryId);
  return error ? 'Hafıza notu silinemedi.' : null;
}

export async function fetchGroupAiMemoryState(conversationId: string): Promise<{
  enabled: boolean;
  aiEnabled: boolean;
  memories: TalkoAiMemoryItem[];
  error: string | null;
}> {
  if (!supabase) {
    return { enabled: false, aiEnabled: true, memories: [], error: 'Supabase bağlantısı yok.' };
  }
  const [settingsRes, memRes] = await Promise.all([
    supabase
      .from('talko_ai_group_settings')
      .select('group_memory_enabled, ai_enabled')
      .eq('conversation_id', conversationId)
      .maybeSingle(),
    supabase
      .from('talko_ai_memories')
      .select('*')
      .eq('scope', 'group')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false }),
  ]);

  if (memRes.error) {
    return {
      enabled: false,
      aiEnabled: true,
      memories: [],
      error: 'Grup hafıza ayarları yüklenemedi.',
    };
  }

  return {
    enabled: Boolean(settingsRes.data?.group_memory_enabled),
    aiEnabled: settingsRes.data?.ai_enabled !== false,
    memories: (memRes.data ?? []) as TalkoAiMemoryItem[],
    error: null,
  };
}

export async function setGroupAiMemoryEnabled(params: {
  conversationId: string;
  userId: string;
  enabled: boolean;
}): Promise<string | null> {
  if (!supabase) return 'Supabase bağlantısı yok.';
  const { error } = await supabase.from('talko_ai_group_settings').upsert(
    {
      conversation_id: params.conversationId,
      group_memory_enabled: params.enabled,
      updated_by: params.userId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'conversation_id' }
  );
  return error ? 'Grup hafıza ayarı güncellenemedi.' : null;
}

export async function addGroupAiMemory(params: {
  conversationId: string;
  userId: string;
  content: string;
}): Promise<{ item: TalkoAiMemoryItem | null; error: string | null }> {
  if (!supabase) return { item: null, error: 'Supabase bağlantısı yok.' };
  const trimmed = params.content.trim();
  if (!trimmed || trimmed.length > 400) {
    return { item: null, error: 'Grup hafıza notu 1–400 karakter olmalıdır.' };
  }
  const { data, error } = await supabase
    .from('talko_ai_memories')
    .insert({
      scope: 'group',
      user_id: null,
      conversation_id: params.conversationId,
      content: trimmed,
      created_by: params.userId,
    })
    .select('*')
    .single();
  if (error || !data) {
    return {
      item: null,
      error: 'Önce grup hafızasını açmalısınız.',
    };
  }
  return { item: data as TalkoAiMemoryItem, error: null };
}

// --- Real Interactive Polls ---
export async function createPollInConversation(params: {
  conversationId: string;
  userId: string;
  question: string;
  options: string[];
}): Promise<{ ok: boolean; error: string | null }> {
  if (!supabase) return { ok: false, error: 'Supabase bağlantısı yok.' };
  const question = params.question.trim();
  const cleanOptions = params.options.map((o) => o.trim()).filter(Boolean).slice(0, 8);
  if (!question || cleanOptions.length < 2) {
    return { ok: false, error: 'Anket için soru ve en az 2 seçenek gerekir.' };
  }

  const { data: poll, error: pollErr } = await supabase
    .from('talko_ai_polls')
    .insert({
      conversation_id: params.conversationId,
      created_by: params.userId,
      question,
      options: cleanOptions,
    })
    .select('id')
    .single();

  if (pollErr || !poll) {
    return { ok: false, error: 'Anket oluşturulamadı.' };
  }

  const { error: msgErr } = await supabase.from('messages').insert({
    conversation_id: params.conversationId,
    sender_id: params.userId,
    body: `📊 Anket: ${question}`,
    message_type: 'text',
    ai_metadata: { pollId: poll.id },
  });

  if (msgErr) {
    return { ok: false, error: 'Anket sohbete gönderilemedi.' };
  }
  return { ok: true, error: null };
}

export async function fileToBase64DataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Görsel okunamadı.'));
    reader.readAsDataURL(file);
  });
}
