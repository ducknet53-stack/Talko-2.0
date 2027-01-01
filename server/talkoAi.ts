import type { SupabaseClient } from '@supabase/supabase-js';
import type { Express, Request, Response } from 'express';
import crypto from 'node:crypto';
import { getImageGenerationProvider } from './aiImageProvider.ts';
import {
  DEFAULT_GROQ_MODEL,
  DEFAULT_SPARK_BASE_SYSTEM_PROMPT,
  getActiveSparkConfig,
} from './sparkConfigService.ts';
import {
  getSupabaseAdmin,
  isConversationMember,
  isFounderUser,
  requireAuthenticatedUser,
} from './supabaseAdmin.ts';

const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';

const NVIDIA_BASE_URL = 'https://integrate.api.nvidia.com/v1';
const DEFAULT_NVIDIA_MODEL = 'nvidia/nemotron-3.5-super-vl-120b-a12b';

const OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';
const DEFAULT_OPENROUTER_MODEL = 'nvidia/nemotron-3.5-super-vl:free';

const OPENROUTER_MAX_MODELS_PER_REQUEST = 3;
const OPENROUTER_MAX_TOTAL_CANDIDATES = 6;

function sanitizeModelSlug(raw: string): string {
  return raw.trim().replace(/^['"]+|['"]+$/g, '').trim();
}

function getGroqApiKey(): string {
  return (process.env.GROQ_API_KEY || '').trim();
}

function getGroqModel(): string {
  const cleaned = sanitizeModelSlug(process.env.GROQ_MODEL || '');
  return cleaned || DEFAULT_GROQ_MODEL;
}

function getNvidiaApiKey(): string {
  return (process.env.NVIDIA_API_KEY || '').trim();
}

function getNvidiaBaseUrl(): string {
  const raw = (process.env.NVIDIA_BASE_URL || '').trim().replace(/\/+$/, '');
  return raw || NVIDIA_BASE_URL;
}

function getNvidiaModel(): string {
  const cleaned = sanitizeModelSlug(process.env.NVIDIA_MODEL || '');
  return cleaned || DEFAULT_NVIDIA_MODEL;
}

function getOpenRouterApiKey(): string {
  return (process.env.OPENROUTER_API_KEY || '').trim();
}

function getOpenRouterModel(): string {
  const cleaned = sanitizeModelSlug(process.env.OPENROUTER_MODEL || '');
  return cleaned || DEFAULT_OPENROUTER_MODEL;
}

function getActivePrimaryModel(groqModelOverride?: string): string {
  if (getGroqApiKey()) {
    const cleanedOverride = groqModelOverride ? sanitizeModelSlug(groqModelOverride) : '';
    return cleanedOverride || getGroqModel();
  }
  if (getNvidiaApiKey()) return getNvidiaModel();
  return getOpenRouterModel();
}

function isAnyAiProviderConfigured(): boolean {
  return Boolean(getGroqApiKey() || getNvidiaApiKey() || getOpenRouterApiKey());
}

function getOpenRouterFallbackModels(primary: string): string[] {
  const raw = (process.env.OPENROUTER_FALLBACK_MODELS || '').trim();
  if (!raw) return [];
  const seen = new Set<string>([primary]);
  const result: string[] = [];
  for (const part of raw.split(',')) {
    const slug = sanitizeModelSlug(part);
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    result.push(slug);
    if (result.length >= OPENROUTER_MAX_TOTAL_CANDIDATES - 1) break;
  }
  return result;
}

/**
 * Splits [primary, ...fallbacks] into request-safe batches of at most 3 items
 * because OpenRouter rejects requests where `models` has more than 3 entries.
 */
function buildOpenRouterModelBatches(primary: string, fallbacks: string[]): string[][] {
  const all = [primary, ...fallbacks].slice(0, OPENROUTER_MAX_TOTAL_CANDIDATES);
  const batches: string[][] = [];
  for (let i = 0; i < all.length; i += OPENROUTER_MAX_MODELS_PER_REQUEST) {
    batches.push(all.slice(i, i + OPENROUTER_MAX_MODELS_PER_REQUEST));
  }
  return batches;
}

const DAILY_QUOTA = Math.max(
  10,
  Number.parseInt(process.env.TALKO_AI_DAILY_LIMIT || '100', 10) || 100
);
const MINUTE_RATE_LIMIT = 12;
const MAX_VISION_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const AI_ASSETS_BUCKET = 'talko-ai-assets';
const CHAT_MEDIA_BUCKET = 'chat-media';
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MENTION_RE = /(^|\s)@(talkoai|talkospark)\b/i;

const KNOWN_VISION_MODEL_PATTERNS = [
  'nvidia/nemotron-3.5-super-vl',
  'nvidia/nemotron-3-nano-omni',
  'openai/gpt-4o',
  'openai/gpt-4.1',
  'openai/gpt-5',
  'anthropic/claude-3',
  'anthropic/claude-4',
  'anthropic/claude-sonnet',
  'anthropic/claude-opus',
  'qwen/qwen2.5-vl',
  'qwen/qwen-2.5-vl',
  'qwen/qwen3-vl',
  'qwen/qwen3.8',
  'meta-llama/llama-3.2-11b-vision',
  'meta-llama/llama-3.2-90b-vision',
  'meta-llama/llama-4-',
  'mistralai/pixtral',
  'x-ai/grok-2-vision',
  'x-ai/grok-4',
];

const ALLOWED_VISION_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const ALLOWED_AVATAR_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
]);

const rateWindowByUser = new Map<string, number[]>();
const groupQueueByConv = new Map<string, Promise<void>>();
const visionCacheByModel = new Map<string, { supported: boolean; expiresAt: number }>();

function isKnownVisionSlug(modelName: string): boolean {
  const lower = modelName.trim().toLowerCase();
  return KNOWN_VISION_MODEL_PATTERNS.some((prefix) => lower.startsWith(prefix));
}

/**
 * Checks whether the configured OpenRouter model accepts image inputs using
 * OpenRouter's public /models catalog (cached 1h), with pattern fallback.
 */
async function checkOpenRouterModelSupportsVision(modelName: string): Promise<boolean> {
  const key = modelName.trim().toLowerCase();
  const cached = visionCacheByModel.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.supported;
  }

  try {
    const resp = await fetch(`${OPENROUTER_BASE_URL}/models`, {
      method: 'GET',
      signal: AbortSignal.timeout(5000),
    });
    if (resp.ok) {
      const json = (await resp.json()) as {
        data?: Array<{
          id?: string;
          architecture?: { input_modalities?: string[]; modality?: string };
        }>;
      };
      const match = (json.data || []).find(
        (m) => (m.id || '').trim().toLowerCase() === key
      );
      if (match) {
        const inputModalities = match.architecture?.input_modalities || [];
        const modalityStr = (match.architecture?.modality || '').toLowerCase();
        const supported =
          inputModalities.some((mod) => mod.toLowerCase() === 'image') ||
          modalityStr.includes('image');
        visionCacheByModel.set(key, {
          supported,
          expiresAt: Date.now() + 60 * 60 * 1000,
        });
        return supported;
      }
    }
  } catch {
    // Fallback below if OpenRouter metadata endpoint is temporarily unreachable
  }

  const fallbackSupported = isKnownVisionSlug(key);
  visionCacheByModel.set(key, {
    supported: fallbackSupported,
    expiresAt: Date.now() + 5 * 60 * 1000,
  });
  return fallbackSupported;
}

type ChatContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

interface ChatCompletionMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | ChatContentPart[];
}

async function isVisionSupported(): Promise<boolean> {
  if (getGroqApiKey() || getNvidiaApiKey()) return true;
  return checkOpenRouterModelSupportsVision(getOpenRouterModel());
}

type AiProvider = 'groq' | 'nvidia' | 'openrouter';

class OpenRouterApiError extends Error {
  status: number;
  rawBody: string;
  provider: AiProvider;

  constructor(
    status: number,
    rawBody: string,
    message: string,
    provider: AiProvider = 'openrouter'
  ) {
    super(message);
    this.name = 'OpenRouterApiError';
    this.status = status;
    this.rawBody = rawBody;
    this.provider = provider;
  }
}

async function* parseOpenAiCompatibleSse(params: {
  response: globalThis.Response;
  provider: AiProvider;
  model: string;
}): AsyncGenerator<string, void, void> {
  if (!params.response.body) {
    throw new OpenRouterApiError(
      502,
      'empty_body',
      `${params.provider} empty response body`,
      params.provider
    );
  }

  const reader = params.response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      while (true) {
        const newlineIdx = buffer.indexOf('\n');
        if (newlineIdx === -1) break;
        const rawLine = buffer.slice(0, newlineIdx);
        buffer = buffer.slice(newlineIdx + 1);

        const line = rawLine.trim();
        if (!line || line.startsWith(':')) continue;
        if (!line.startsWith('data:')) continue;

        const dataStr = line.slice(5).trim();
        if (!dataStr) continue;
        if (dataStr === '[DONE]') return;

        let parsed: {
          error?: { message?: string; code?: number | string };
          choices?: Array<{
            delta?: { content?: string | Array<{ type?: string; text?: string }> };
            finish_reason?: string | null;
          }>;
        };
        try {
          parsed = JSON.parse(dataStr);
        } catch {
          continue;
        }

        if (parsed.error) {
          const parsedCode =
            typeof parsed.error.code === 'number'
              ? parsed.error.code
              : Number.parseInt(String(parsed.error.code ?? ''), 10);
          const errorStatus =
            Number.isFinite(parsedCode) && parsedCode >= 400 && parsedCode < 600
              ? parsedCode
              : 502;
          const tag =
            params.provider === 'groq'
              ? 'Groq'
              : params.provider === 'nvidia'
                ? 'NVIDIA'
                : 'OpenRouter';
          console.error(`[TalkoSpark][${tag}] Stream error payload`, {
            model: params.model,
            errorStatus,
            error: parsed.error,
          });
          throw new OpenRouterApiError(
            errorStatus,
            JSON.stringify(parsed.error),
            parsed.error.message || `${tag} stream error`,
            params.provider
          );
        }

        const content = parsed.choices?.[0]?.delta?.content;
        if (typeof content === 'string' && content.length > 0) {
          yield content;
        } else if (Array.isArray(content)) {
          for (const part of content) {
            if (part?.type === 'text' && typeof part.text === 'string' && part.text) {
              yield part.text;
            }
          }
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

async function* streamGroqChat(params: {
  model: string;
  messages: ChatCompletionMessage[];
  temperature?: number;
  signal?: AbortSignal;
}): AsyncGenerator<string, void, void> {
  const apiKey = getGroqApiKey();
  if (!apiKey) {
    throw new OpenRouterApiError(
      503,
      'missing_key',
      'GROQ_API_KEY is not configured',
      'groq'
    );
  }

  const groqPayload: Record<string, unknown> = {
    model: params.model,
    messages: params.messages,
    stream: true,
    reasoning_effort: 'low',
    reasoning_format: 'hidden',
    max_completion_tokens: 4096,
  };
  if (
    typeof params.temperature === 'number' &&
    Number.isFinite(params.temperature) &&
    params.temperature >= 0 &&
    params.temperature <= 2
  ) {
    groqPayload.temperature = params.temperature;
  }

  const resp = await fetch(`${GROQ_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(groqPayload),
    signal: params.signal,
  });

  if (!resp.ok || !resp.body) {
    const rawBody = await resp.text().catch(() => '');
    console.error('[TalkoSpark][Groq] HTTP error', {
      status: resp.status,
      model: params.model,
      retryAfter: resp.headers.get('retry-after'),
      body: rawBody.slice(0, 1200),
    });
    throw new OpenRouterApiError(
      resp.status,
      rawBody,
      `Groq HTTP ${resp.status}`,
      'groq'
    );
  }

  yield* parseOpenAiCompatibleSse({
    response: resp,
    provider: 'groq',
    model: params.model,
  });
}

async function* streamNvidiaChat(params: {
  model: string;
  messages: ChatCompletionMessage[];
  temperature?: number;
  signal?: AbortSignal;
}): AsyncGenerator<string, void, void> {
  const apiKey = getNvidiaApiKey();
  if (!apiKey) {
    throw new OpenRouterApiError(
      503,
      'missing_key',
      'NVIDIA_API_KEY is not configured',
      'nvidia'
    );
  }

  const nvidiaPayload: Record<string, unknown> = {
    model: params.model,
    messages: params.messages,
    stream: true,
    max_tokens: 4096,
  };
  if (
    typeof params.temperature === 'number' &&
    Number.isFinite(params.temperature) &&
    params.temperature >= 0 &&
    params.temperature <= 2
  ) {
    nvidiaPayload.temperature = params.temperature;
  }

  const resp = await fetch(`${getNvidiaBaseUrl()}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify(nvidiaPayload),
    signal: params.signal,
  });

  if (!resp.ok || !resp.body) {
    const rawBody = await resp.text().catch(() => '');
    console.error('[TalkoSpark][NVIDIA] HTTP error', {
      status: resp.status,
      model: params.model,
      retryAfter: resp.headers.get('retry-after'),
      body: rawBody.slice(0, 1200),
    });
    throw new OpenRouterApiError(
      resp.status,
      rawBody,
      `NVIDIA HTTP ${resp.status}`,
      'nvidia'
    );
  }

  yield* parseOpenAiCompatibleSse({
    response: resp,
    provider: 'nvidia',
    model: params.model,
  });
}

async function* streamOpenRouterChat(params: {
  model: string;
  messages: ChatCompletionMessage[];
  temperature?: number;
  signal?: AbortSignal;
}): AsyncGenerator<string, void, void> {
  const apiKey = getOpenRouterApiKey();
  if (!apiKey) {
    throw new OpenRouterApiError(
      503,
      'missing_key',
      'OPENROUTER_API_KEY is not configured',
      'openrouter'
    );
  }

  const referer = (process.env.OPENROUTER_SITE_URL || process.env.APP_URL || '').trim();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    'X-Title': 'Talko Spark',
  };
  if (referer && /^https?:\/\//i.test(referer)) {
    headers['HTTP-Referer'] = referer;
  }

  const fallbacks = getOpenRouterFallbackModels(params.model);
  const modelBatches = buildOpenRouterModelBatches(params.model, fallbacks);
  // If only 1 batch is configured, allow one brief retry on transient errors.
  const attemptBatches =
    modelBatches.length === 1 ? [modelBatches[0], modelBatches[0]] : modelBatches;

  let resp: globalThis.Response | null = null;
  let lastStatus = 502;
  let lastRawBody = '';

  for (let i = 0; i < attemptBatches.length; i++) {
    const batch = attemptBatches[i];
    const hasNextBatch = i < attemptBatches.length - 1;
    const isSameBatchRetry = i > 0 && batch === attemptBatches[i - 1];

    // Strict guarantee: `models` array sent to OpenRouter ALWAYS has <= 3 items.
    const payload: Record<string, unknown> =
      batch.length > 1
        ? {
            model: batch[0],
            models: batch.slice(0, OPENROUTER_MAX_MODELS_PER_REQUEST),
            messages: params.messages,
            stream: true,
          }
        : {
            model: batch[0],
            messages: params.messages,
            stream: true,
          };
    if (
      typeof params.temperature === 'number' &&
      Number.isFinite(params.temperature) &&
      params.temperature >= 0 &&
      params.temperature <= 2
    ) {
      payload.temperature = params.temperature;
    }

    resp = await fetch(`${OPENROUTER_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: params.signal,
    });

    if (resp.ok && resp.body) {
      break;
    }

    lastStatus = resp.status;
    lastRawBody = await resp.text().catch(() => '');
    const lowerBody = lastRawBody.toLowerCase();
    const isAccountExhausted =
      lowerBody.includes('free-models-per-day') ||
      lowerBody.includes('insufficient') ||
      lowerBody.includes('quota exceeded') ||
      lowerBody.includes('credits');
    const isRetryableStatus =
      (resp.status === 429 && !isAccountExhausted) ||
      resp.status === 502 ||
      resp.status === 503 ||
      (!isSameBatchRetry && resp.status === 404);

    console.error('[TalkoSpark][OpenRouter] HTTP error', {
      status: resp.status,
      attempt: i + 1,
      totalAttempts: attemptBatches.length,
      modelsAttempted: batch,
      retryAfter: resp.headers.get('retry-after'),
      body: lastRawBody.slice(0, 1200),
    });

    if (!isRetryableStatus || !hasNextBatch || params.signal?.aborted) {
      throw new OpenRouterApiError(
        resp.status,
        lastRawBody,
        `OpenRouter HTTP ${resp.status}`,
        'openrouter'
      );
    }

    const retryAfterSec = Number.parseFloat(resp.headers.get('retry-after') || '');
    const delayMs = isSameBatchRetry || attemptBatches[i + 1] === batch
      ? Number.isFinite(retryAfterSec) && retryAfterSec > 0
        ? Math.min(2500, Math.round(retryAfterSec * 1000))
        : 1200
      : 300;

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        params.signal?.removeEventListener('abort', onAbort);
        resolve();
      }, delayMs);
      const onAbort = () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      };
      params.signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  if (!resp || !resp.ok || !resp.body) {
    throw new OpenRouterApiError(
      lastStatus,
      lastRawBody,
      `OpenRouter HTTP ${lastStatus}`,
      'openrouter'
    );
  }

  yield* parseOpenAiCompatibleSse({
    response: resp,
    provider: 'openrouter',
    model: params.model,
  });
}

/**
 * Streams chat completions in priority order:
 *   1. Groq (primary, when GROQ_API_KEY is configured)
 *   2. NVIDIA NIM (second fallback, when NVIDIA_API_KEY is configured)
 *   3. OpenRouter (third fallback, when OPENROUTER_API_KEY is configured)
 * Falls back to the next provider ONLY if the current one fails before
 * yielding any content chunk. Once streaming has started, errors propagate
 * without restarting the reply.
 */
async function* streamTalkoSparkChat(params: {
  messages: ChatCompletionMessage[];
  groqModelOverride?: string;
  temperature?: number;
  signal?: AbortSignal;
  onModelSelected?: (model: string) => void;
}): AsyncGenerator<string, void, void> {
  const groqKey = getGroqApiKey();
  const nvidiaKey = getNvidiaApiKey();
  const openRouterKey = getOpenRouterApiKey();
  const cleanedGroqOverride = params.groqModelOverride
    ? sanitizeModelSlug(params.groqModelOverride)
    : '';
  const groqModel = cleanedGroqOverride || getGroqModel();
  const nvidiaModel = getNvidiaModel();
  const openRouterModel = getOpenRouterModel();

  let lastError: unknown = null;

  if (groqKey) {
    let emittedAny = false;
    params.onModelSelected?.(groqModel);
    try {
      for await (const chunk of streamGroqChat({
        model: groqModel,
        messages: params.messages,
        temperature: params.temperature,
        signal: params.signal,
      })) {
        emittedAny = true;
        yield chunk;
      }
      return;
    } catch (err) {
      if (params.signal?.aborted || emittedAny) {
        throw err;
      }
      lastError = err;
      if (nvidiaKey || openRouterKey) {
        console.warn('[TalkoSpark] Groq failed before first chunk, falling back', {
          groqModel,
          nextProvider: nvidiaKey ? 'nvidia' : 'openrouter',
          reason: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  if (nvidiaKey) {
    let emittedAny = false;
    params.onModelSelected?.(nvidiaModel);
    try {
      for await (const chunk of streamNvidiaChat({
        model: nvidiaModel,
        messages: params.messages,
        temperature: params.temperature,
        signal: params.signal,
      })) {
        emittedAny = true;
        yield chunk;
      }
      return;
    } catch (err) {
      if (params.signal?.aborted || emittedAny) {
        throw err;
      }
      lastError = err;
      if (openRouterKey) {
        console.warn('[TalkoSpark] NVIDIA failed before first chunk, falling back to OpenRouter', {
          nvidiaModel,
          openRouterModel,
          reason: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  if (openRouterKey) {
    params.onModelSelected?.(openRouterModel);
    yield* streamOpenRouterChat({
      model: openRouterModel,
      messages: params.messages,
      temperature: params.temperature,
      signal: params.signal,
    });
    return;
  }

  if (lastError) {
    throw lastError;
  }

  throw new OpenRouterApiError(
    503,
    'missing_key',
    'No AI provider API key is configured',
    'openrouter'
  );
}

function checkSlidingRateLimit(userId: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - 60_000;
  const list = (rateWindowByUser.get(userId) || []).filter((ts) => ts > cutoff);
  if (list.length >= MINUTE_RATE_LIMIT) {
    const oldest = list[0] || now;
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((oldest + 60_000 - now) / 1000)),
    };
  }
  list.push(now);
  rateWindowByUser.set(userId, list);
  return { allowed: true, retryAfterSec: 0 };
}

async function checkDailyQuota(
  admin: SupabaseClient,
  userId: string
): Promise<{ allowed: boolean; used: number; remaining: number }> {
  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);

  const { count } = await admin
    .from('talko_ai_requests')
    .select('id', { count: 'exact', head: true })
    .eq('requester_id', userId)
    .gte('created_at', startOfDay.toISOString());

  const used = count ?? 0;
  return {
    allowed: used < DAILY_QUOTA,
    used,
    remaining: Math.max(0, DAILY_QUOTA - used),
  };
}

function buildSystemInstruction(params: {
  scope: 'dm' | 'group';
  userName: string;
  memories: string[];
  groupTitle?: string | null;
  basePrompt?: string;
}): string {
  const memoryBlock =
    params.memories.length > 0
      ? `\n\nİzinli hafıza notları (yalnızca ilgiliyse doğal kullan, uydurma ekleme):\n${params.memories.map((m) => `- ${m}`).join('\n')}`
      : '';

  const scopeNote =
    params.scope === 'group'
      ? `Şu an "${params.groupTitle || 'Grup Sohbeti'}" adlı grup sohbetinde etiketlenerek çağrıldın. Yanıtını tüm grup üyelerinin göreceği şekilde kısa, net, yardımsever ve saygılı tut. Kişisel veya özel bilgi varsayma.`
      : `Şu an ${params.userName || 'kullanıcı'} ile birebir özel Talko Spark sohbetindesin.`;

  const baseInstruction =
    (params.basePrompt && params.basePrompt.trim()) || DEFAULT_SPARK_BASE_SYSTEM_PROMPT;

  return `${baseInstruction}

Yetki sınırları:
- Kullanıcının açık onayı olmadan asla mesaj gönderme veya profil/ayar değiştirme.
- Eğer kullanıcı profil biyografisi, mesaj taslağı, anket veya grup etkinliği fikirleri isterse hem doğal yanıt ver hem de yanıtın en sonuna aşağıdaki biçimde tek bir geçerli JSON aksiyon bloğu ekleyebilirsin (aksi halde ekleme):

Profil biyografisi taslağı:
[[TALKO_ACTION]]{"type":"bio_draft","title":"Profil Biyografisi Önerisi","bio":"..."}[[/TALKO_ACTION]]

Mesaj taslağı:
[[TALKO_ACTION]]{"type":"message_draft","title":"Mesaj Taslağı","text":"..."}[[/TALKO_ACTION]]

Anket önerisi:
[[TALKO_ACTION]]{"type":"poll_draft","question":"...","options":["Seçenek 1","Seçenek 2","Seçenek 3"]}[[/TALKO_ACTION]]

Grup etkinliği fikri:
[[TALKO_ACTION]]{"type":"group_activity","title":"...","description":"..."}[[/TALKO_ACTION]]

${scopeNote}${memoryBlock}`;
}

export interface ParsedAiAction {
  type: 'bio_draft' | 'message_draft' | 'poll_draft' | 'group_activity';
  title?: string;
  bio?: string;
  text?: string;
  question?: string;
  options?: string[];
  description?: string;
}

function extractActionBlock(rawText: string): {
  cleanText: string;
  action: ParsedAiAction | null;
} {
  const startMarker = '[[TALKO_ACTION]]';
  const endMarker = '[[/TALKO_ACTION]]';
  const startIdx = rawText.indexOf(startMarker);
  if (startIdx === -1) return { cleanText: rawText.trim(), action: null };

  const endIdx = rawText.indexOf(endMarker, startIdx + startMarker.length);
  if (endIdx === -1) {
    return {
      cleanText: rawText.slice(0, startIdx).trim(),
      action: null,
    };
  }

  const jsonRaw = rawText.slice(startIdx + startMarker.length, endIdx).trim();
  const cleanText = (
    rawText.slice(0, startIdx) + rawText.slice(endIdx + endMarker.length)
  ).trim();

  try {
    const parsed = JSON.parse(jsonRaw) as Record<string, unknown>;
    const type = parsed.type;
    if (type === 'bio_draft' && typeof parsed.bio === 'string' && parsed.bio.trim()) {
      return {
        cleanText,
        action: {
          type,
          title: typeof parsed.title === 'string' ? parsed.title.slice(0, 120) : 'Profil Biyografisi Önerisi',
          bio: parsed.bio.trim().slice(0, 300),
        },
      };
    }
    if (type === 'message_draft' && typeof parsed.text === 'string' && parsed.text.trim()) {
      return {
        cleanText,
        action: {
          type,
          title: typeof parsed.title === 'string' ? parsed.title.slice(0, 120) : 'Mesaj Taslağı',
          text: parsed.text.trim().slice(0, 2000),
        },
      };
    }
    if (
      type === 'poll_draft' &&
      typeof parsed.question === 'string' &&
      parsed.question.trim() &&
      Array.isArray(parsed.options)
    ) {
      const options = parsed.options
        .filter((o): o is string => typeof o === 'string' && Boolean(o.trim()))
        .map((o) => o.trim().slice(0, 100))
        .slice(0, 8);
      if (options.length >= 2) {
        return {
          cleanText,
          action: {
            type,
            question: parsed.question.trim().slice(0, 240),
            options,
          },
        };
      }
    }
    if (
      type === 'group_activity' &&
      typeof parsed.title === 'string' &&
      parsed.title.trim()
    ) {
      return {
        cleanText,
        action: {
          type,
          title: parsed.title.trim().slice(0, 140),
          description:
            typeof parsed.description === 'string'
              ? parsed.description.trim().slice(0, 600)
              : '',
        },
      };
    }
  } catch {
    // Ignore malformed action block cleanly while keeping clean text
  }

  return { cleanText, action: null };
}

function detectImageMagicMime(buffer: Buffer): string | null {
  if (buffer.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  // GIF: GIF8
  if (buffer.subarray(0, 4).toString('ascii') === 'GIF8') {
    return 'image/gif';
  }
  return null;
}

function mapAiErrorMessage(err: unknown): string {
  if (err instanceof OpenRouterApiError) {
    if (err.status === 429) {
      const lowerBody = err.rawBody.toLowerCase();
      if (lowerBody.includes('per-day') || lowerBody.includes('daily')) {
        return 'Talko Spark günlük kullanım kotasına ulaşıldı. Daha sonra tekrar deneyin veya yönetici ayarlarını kontrol edin.';
      }
      return 'Talko Spark şu an çok yoğun. Lütfen birkaç saniye sonra tekrar deneyin.';
    }
    if (err.status === 401 || err.status === 403) {
      return 'Talko Spark bağlantı ayarları doğrulanamadı. Lütfen yönetici yapılandırmasını kontrol edin.';
    }
    if (err.status === 402) {
      return 'Talko Spark servis kotası geçici olarak tükendi. Lütfen yönetici ile iletişime geçin.';
    }
    if (err.status === 404) {
      return 'Talko Spark servisi şu anda kullanılamıyor. Lütfen yönetici yapılandırmasını kontrol edin.';
    }
    if (err.status === 400 && err.rawBody.toLowerCase().includes('image')) {
      return 'Talko Spark bu görseli işleyemedi. Lütfen farklı bir görselle tekrar deneyin.';
    }
    return 'Talko Spark yanıt üretirken geçici bir hata oluştu. Lütfen tekrar deneyin.';
  }

  console.error('[TalkoSpark] Unexpected error:', err);
  const msg = err instanceof Error ? err.message : String(err || '');
  const lower = msg.toLowerCase();
  if (lower.includes('görsel') || lower.includes('analiz') || lower.includes('erişim')) {
    return msg;
  }
  return 'Talko Spark yanıt üretirken geçici bir hata oluştu. Lütfen tekrar deneyin.';
}

async function fetchAuthorizedChatImageAsBase64(params: {
  admin: SupabaseClient;
  userId: string;
  conversationId: string;
  mediaPath: string;
}): Promise<{ base64: string; mimeType: string } | { error: string }> {
  const trimmedPath = params.mediaPath.trim();
  if (!trimmedPath || trimmedPath.includes('..') || !trimmedPath.startsWith(`${params.conversationId}/`)) {
    return { error: 'Görsel yoluna erişim izni doğrulanamadı.' };
  }

  const memberOk = await isConversationMember(
    params.admin,
    params.conversationId,
    params.userId
  );
  if (!memberOk) {
    return { error: 'Bu sohbetteki görsele erişim yetkiniz yok.' };
  }

  const { data, error } = await params.admin.storage
    .from(CHAT_MEDIA_BUCKET)
    .download(trimmedPath);
  if (error || !data) {
    return { error: 'Görsel sunucudan okunamadı.' };
  }

  const arrayBuffer = await data.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  if (buffer.length === 0 || buffer.length > MAX_VISION_IMAGE_BYTES) {
    return { error: 'Görsel boyutu analiz sınırını (5 MB) aşıyor.' };
  }

  const detectedMime = detectImageMagicMime(buffer);
  const declaredMime = (data.type || '').toLowerCase();
  const finalMime =
    detectedMime && ALLOWED_VISION_MIMES.has(detectedMime)
      ? detectedMime
      : ALLOWED_VISION_MIMES.has(declaredMime)
        ? declaredMime
        : null;

  if (!finalMime) {
    return { error: 'Bu görsel biçimi analiz için desteklenmiyor.' };
  }

  return {
    base64: buffer.toString('base64'),
    mimeType: finalMime,
  };
}

function enqueueConversationTask(
  conversationId: string,
  task: () => Promise<void>
): void {
  const prev = groupQueueByConv.get(conversationId) || Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(task)
    .finally(() => {
      if (groupQueueByConv.get(conversationId) === next) {
        groupQueueByConv.delete(conversationId);
      }
    });
  groupQueueByConv.set(conversationId, next);
}

function sendSseEvent(
  res: Response,
  event: string,
  payload: Record<string, unknown>
): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
}

function stripActionMarkerForStream(rawSoFar: string): string {
  const idx = rawSoFar.indexOf('[[TALKO_ACTION]]');
  if (idx !== -1) {
    return rawSoFar.slice(0, idx).trimEnd();
  }
  // Hide partial marker prefix at the very tail so users never see raw tags
  const partialMatch = rawSoFar.match(/\[\[?[A-Z_]*$/);
  if (partialMatch && '[[TALKO_ACTION]]'.startsWith(partialMatch[0])) {
    return rawSoFar.slice(0, rawSoFar.length - partialMatch[0].length);
  }
  return rawSoFar;
}

export function registerTalkoAiRoutes(app: Express): void {
  // 1. AI Durum & Yetki Özeti
  app.get('/api/ai/status', async (req: Request, res: Response) => {
    const auth = await requireAuthenticatedUser(req);
    if (!auth.user) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }

    const admin = getSupabaseAdmin()!;
    const quota = await checkDailyQuota(admin, auth.user.id);
    const imageProvider = getImageGenerationProvider();

    const visionSupported = await isVisionSupported();

    res.json({
      configured: isAnyAiProviderConfigured(),
      visionSupported,
      imageGenerationAvailable: imageProvider.isConfigured,
      dailyQuotaLimit: DAILY_QUOTA,
      dailyQuotaUsed: quota.used,
      dailyQuotaRemaining: quota.remaining,
      isFounder: isFounderUser(auth.user),
    });
  });

  // 2. Özel Talko Spark DM (Gerçek SSE Streaming)
  app.post('/api/ai/dm/stream', async (req: Request, res: Response) => {
    const auth = await requireAuthenticatedUser(req);
    if (!auth.user) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }

    if (!isAnyAiProviderConfigured()) {
      res.status(503).json({
        error: 'Talko Spark servisi şu anda yapılandırılmadı.',
      });
      return;
    }

    const sparkConfig = await getActiveSparkConfig();
    const activeModel = getActivePrimaryModel(sparkConfig.model);

    const rate = checkSlidingRateLimit(auth.user.id);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Çok hızlı istek gönderdiniz. Lütfen ${rate.retryAfterSec} saniye bekleyin.`,
      });
      return;
    }

    const admin = getSupabaseAdmin()!;
    const quota = await checkDailyQuota(admin, auth.user.id);
    if (!quota.allowed) {
      res.status(429).json({
        error: `Günlük Talko Spark kullanım sınırınıza (${DAILY_QUOTA}) ulaştınız.`,
      });
      return;
    }

    const body = (req.body || {}) as {
      idempotencyKey?: string;
      message?: string;
      imageBase64?: string;
      imageMime?: string;
    };

    const userText = typeof body.message === 'string' ? body.message.trim() : '';
    const rawImageBase64 =
      typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
    const rawImageMime =
      typeof body.imageMime === 'string' ? body.imageMime.trim().toLowerCase() : '';
    const idempotencyKey =
      typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim().length >= 8
        ? `dm:${auth.user.id}:${body.idempotencyKey.trim().slice(0, 100)}`
        : `dm:${auth.user.id}:${crypto.randomUUID()}`;

    if (!userText && !rawImageBase64) {
      res.status(400).json({ error: 'Mesaj veya görsel boş olamaz.' });
      return;
    }
    if (userText.length > 4000) {
      res.status(400).json({ error: 'Mesaj en fazla 4000 karakter olabilir.' });
      return;
    }

    let visionPayload: { base64: string; mimeType: string } | null = null;
    if (rawImageBase64) {
      const supportsVision = await isVisionSupported();
      if (!supportsVision) {
        res.status(400).json({
          error: 'Talko Spark şu an görsel analizini desteklemiyor.',
        });
        return;
      }
      const cleaned = rawImageBase64.includes(',')
        ? rawImageBase64.split(',').pop() || ''
        : rawImageBase64;
      const buf = Buffer.from(cleaned, 'base64');
      if (buf.length === 0 || buf.length > MAX_VISION_IMAGE_BYTES) {
        res.status(400).json({
          error: 'Görsel boyutu en fazla 5 MB olabilir.',
        });
        return;
      }
      const magic = detectImageMagicMime(buf);
      const mime =
        magic && ALLOWED_VISION_MIMES.has(magic)
          ? magic
          : ALLOWED_VISION_MIMES.has(rawImageMime)
            ? rawImageMime
            : null;
      if (!mime) {
        res.status(400).json({
          error: 'Yalnızca PNG, JPG, WebP veya GIF görselleri desteklenir.',
        });
        return;
      }
      visionPayload = { base64: buf.toString('base64'), mimeType: mime };
    }

    // Create idempotent request record
    const { data: reqRow, error: reqInsertErr } = await admin
      .from('talko_ai_requests')
      .insert({
        idempotency_key: idempotencyKey,
        scope: 'dm',
        requester_id: auth.user.id,
        model: activeModel,
        status: 'preparing',
      })
      .select('id')
      .single();

    if (reqInsertErr || !reqRow) {
      res.status(409).json({
        error: 'Bu istek zaten işleniyor veya kaydedilemedi.',
      });
      return;
    }

    const requestId = reqRow.id as string;

    // Persist user message immediately (NO Base64 image data in DB)
    const { data: userMsgRow } = await admin
      .from('talko_ai_dm_messages')
      .insert({
        user_id: auth.user.id,
        role: 'user',
        body: userText || 'Bu görseli inceleyebilir misin?',
        media_mime: visionPayload?.mimeType ?? null,
        ai_request_id: requestId,
      })
      .select('*')
      .single();

    // Load user profile display name, personal history, and OPT-IN personal memory
    const [{ data: profile }, { data: settings }, { data: recentRows }] =
      await Promise.all([
        admin
          .from('profiles')
          .select('display_name')
          .eq('id', auth.user.id)
          .maybeSingle(),
        admin
          .from('talko_ai_user_settings')
          .select('memory_enabled')
          .eq('user_id', auth.user.id)
          .maybeSingle(),
        admin
          .from('talko_ai_dm_messages')
          .select('role, body')
          .eq('user_id', auth.user.id)
          .order('created_at', { ascending: false })
          .limit(12),
      ]);

    let memories: string[] = [];
    if (settings?.memory_enabled === true) {
      const { data: memRows } = await admin
        .from('talko_ai_memories')
        .select('content')
        .eq('scope', 'personal')
        .eq('user_id', auth.user.id)
        .order('created_at', { ascending: false })
        .limit(20);
      memories = (memRows || []).map((r) => String(r.content)).filter(Boolean);
    }

    const historyMessages: ChatCompletionMessage[] = (recentRows || [])
      .slice()
      .reverse()
      .slice(0, -1)
      .map((r) => ({
        role: r.role === 'assistant' ? 'assistant' : 'user',
        content: String(r.body || '').slice(0, 2000),
      }));

    const userPromptText =
      userText || 'Bu görseli inceleyip Türkçe açıklar mısın?';

    const userContent: string | ChatContentPart[] = visionPayload
      ? [
          { type: 'text', text: userPromptText },
          {
            type: 'image_url',
            image_url: {
              url: `data:${visionPayload.mimeType};base64,${visionPayload.base64}`,
            },
          },
        ]
      : userPromptText;

    const dmMessages: ChatCompletionMessage[] = [
      {
        role: 'system',
        content: buildSystemInstruction({
          scope: 'dm',
          userName: profile?.display_name || 'Kullanıcı',
          memories,
          basePrompt: sparkConfig.system_prompt,
        }),
      },
      ...historyMessages,
      { role: 'user', content: userContent },
    ];

    // Begin real SSE streaming
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    sendSseEvent(res, 'preparing', {
      requestId,
      userMessage: userMsgRow ?? null,
    });

    let clientClosed = false;
    const heartbeat = setInterval(() => {
      if (!clientClosed && !res.writableEnded) {
        try {
          res.write(': keepalive\n\n');
        } catch {
          clientClosed = true;
          clearInterval(heartbeat);
        }
      }
    }, 15_000);
    heartbeat.unref?.();

    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
        abortController.abort();
      }
      clearInterval(heartbeat);
    });

    let rawAccumulated = '';
    let sentVisibleLength = 0;
    let seq = 0;

    let resolvedDmModel = activeModel;

    try {
      await admin
        .from('talko_ai_requests')
        .update({ status: 'streaming' })
        .eq('id', requestId);

      for await (const deltaText of streamTalkoSparkChat({
        messages: dmMessages,
        groqModelOverride: sparkConfig.model,
        temperature: sparkConfig.temperature,
        signal: abortController.signal,
        onModelSelected: (m) => {
          resolvedDmModel = m;
        },
      })) {
        rawAccumulated += deltaText;
        const visible = stripActionMarkerForStream(rawAccumulated);
        if (visible.length > sentVisibleLength && !clientClosed) {
          const delta = visible.slice(sentVisibleLength);
          sentVisibleLength = visible.length;
          seq += 1;
          sendSseEvent(res, 'delta', { requestId, seq, delta });
        }
      }

      const { cleanText, action } = extractActionBlock(rawAccumulated);
      const finalBody =
        cleanText.slice(0, 12000) ||
        'Şu anda yanıt üretemedim. Lütfen sorunu biraz farklı ifade ederek tekrar dene.';

      const { data: savedAiMsg, error: saveErr } = await admin
        .from('talko_ai_dm_messages')
        .insert({
          user_id: auth.user.id,
          role: 'assistant',
          body: finalBody,
          ai_request_id: requestId,
          ai_model: resolvedDmModel,
          ai_metadata: action ? { action } : null,
        })
        .select('*')
        .single();

      if (saveErr) {
        throw saveErr;
      }

      await admin
        .from('talko_ai_requests')
        .update({
          status: 'completed',
          response_message_id: savedAiMsg.id,
          completed_at: new Date().toISOString(),
        })
        .eq('id', requestId);

      if (!clientClosed) {
        sendSseEvent(res, 'completed', {
          requestId,
          message: savedAiMsg,
          action,
        });
        res.end();
      }
    } catch (err) {
      if (clientClosed) return;
      const friendly = mapAiErrorMessage(err);
      await admin
        .from('talko_ai_requests')
        .update({
          status: 'failed',
          error_message: friendly,
          completed_at: new Date().toISOString(),
        })
        .eq('id', requestId);

      if (!clientClosed) {
        sendSseEvent(res, 'error', { requestId, error: friendly });
        res.end();
      }
    } finally {
      clearInterval(heartbeat);
    }
  });

  // 3. Grup @TalkoAI / @TalkoSpark (Tekil Üretim + Supabase Realtime Broadcast Streaming)
  app.post('/api/ai/group/invoke', async (req: Request, res: Response) => {
    const auth = await requireAuthenticatedUser(req);
    if (!auth.user) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }

    if (!isAnyAiProviderConfigured()) {
      res.status(503).json({
        error: 'Talko Spark servisi şu anda yapılandırılmadı.',
      });
      return;
    }

    const sparkConfig = await getActiveSparkConfig();
    const activeModel = getActivePrimaryModel(sparkConfig.model);

    const body = (req.body || {}) as {
      conversationId?: string;
      triggerMessageId?: string;
    };
    const conversationId =
      typeof body.conversationId === 'string' ? body.conversationId.trim() : '';
    const triggerMessageId =
      typeof body.triggerMessageId === 'string' ? body.triggerMessageId.trim() : '';

    if (!UUID_RE.test(conversationId) || !UUID_RE.test(triggerMessageId)) {
      res.status(400).json({ error: 'Geçersiz sohbet veya mesaj kimliği.' });
      return;
    }

    const admin = getSupabaseAdmin()!;
    const memberOk = await isConversationMember(admin, conversationId, auth.user.id);
    if (!memberOk) {
      res.status(403).json({ error: 'Bu grup sohbetine erişim yetkiniz yok.' });
      return;
    }

    // Verify conversation is a group & fetch trigger message
    const [{ data: conv }, { data: triggerMsg }, { data: groupSettings }] =
      await Promise.all([
        admin
          .from('conversations')
          .select('id, is_group, title')
          .eq('id', conversationId)
          .maybeSingle(),
        admin
          .from('messages')
          .select('id, conversation_id, sender_id, body, message_type, media_path, is_ai_message, deleted_at')
          .eq('id', triggerMessageId)
          .eq('conversation_id', conversationId)
          .maybeSingle(),
        admin
          .from('talko_ai_group_settings')
          .select('group_memory_enabled, ai_enabled')
          .eq('conversation_id', conversationId)
          .maybeSingle(),
      ]);

    if (!conv?.is_group) {
      res.status(400).json({ error: '@TalkoSpark yalnızca grup sohbetlerinde kullanılabilir.' });
      return;
    }
    if (groupSettings?.ai_enabled === false) {
      res.status(403).json({ error: 'Bu grupta Talko Spark devre dışı bırakılmış.' });
      return;
    }
    if (!triggerMsg || triggerMsg.deleted_at || triggerMsg.is_ai_message) {
      res.status(404).json({ error: 'Çağrı mesajı bulunamadı.' });
      return;
    }
    if (triggerMsg.sender_id !== auth.user.id) {
      res.status(403).json({ error: 'Yalnızca kendi gönderdiğiniz çağrıyı tetikleyebilirsiniz.' });
      return;
    }
    if (!MENTION_RE.test(triggerMsg.body || '')) {
      res.status(400).json({ error: 'Mesajda @TalkoAI veya @TalkoSpark çağrısı bulunmuyor.' });
      return;
    }

    const rate = checkSlidingRateLimit(auth.user.id);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Çok hızlı istek gönderdiniz. Lütfen ${rate.retryAfterSec} saniye bekleyin.`,
      });
      return;
    }

    const quota = await checkDailyQuota(admin, auth.user.id);
    if (!quota.allowed) {
      res.status(429).json({
        error: `Günlük Talko Spark kullanım sınırınıza (${DAILY_QUOTA}) ulaştınız.`,
      });
      return;
    }

    // Strict idempotency lock: one trigger message -> EXACTLY one generation
    const idempotencyKey = `group:${conversationId}:${triggerMessageId}`;
    const { data: reqRow, error: lockErr } = await admin
      .from('talko_ai_requests')
      .insert({
        idempotency_key: idempotencyKey,
        scope: 'group',
        conversation_id: conversationId,
        requester_id: auth.user.id,
        trigger_message_id: triggerMessageId,
        model: activeModel,
        status: 'preparing',
      })
      .select('id')
      .single();

    if (lockErr || !reqRow) {
      const { data: existing } = await admin
        .from('talko_ai_requests')
        .select('id, status, response_message_id')
        .eq('idempotency_key', idempotencyKey)
        .maybeSingle();
      res.status(200).json({
        accepted: false,
        duplicate: true,
        requestId: existing?.id ?? null,
        status: existing?.status ?? 'already_started',
      });
      return;
    }

    const requestId = reqRow.id as string;

    // Return immediately so caller UI stays snappy; broadcast drives live streaming
    res.status(202).json({
      accepted: true,
      requestId,
    });

    // Serialize overlapping @TalkoAI calls inside the same group
    const callerId = auth.user.id;
    enqueueConversationTask(conversationId, async () => {
      const channel = admin.channel(`talko-ai-stream:${conversationId}`, {
        config: { broadcast: { ack: false } },
      });

      const sendBroadcast = async (
        eventName: string,
        payload: Record<string, unknown>
      ) => {
        try {
          await channel.send({
            type: 'broadcast',
            event: eventName,
            payload,
          });
        } catch {
          // Non-fatal: final message is always saved in DB
        }
      };

      await new Promise<void>((resolve) => {
        const timeout = setTimeout(resolve, 2500);
        channel.subscribe((status) => {
          if (status === 'SUBSCRIBED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            clearTimeout(timeout);
            resolve();
          }
        });
      });

      try {
        await sendBroadcast('ai_stream', {
          phase: 'preparing',
          conversationId,
          requestId,
          triggerMessageId,
        });

        // Securely read attached image ONLY after membership verification
        let visionPayload: { base64: string; mimeType: string } | null = null;
        if (triggerMsg.message_type === 'image' && triggerMsg.media_path) {
          const supportsVision = await isVisionSupported();
          if (!supportsVision) {
            throw new Error(
              'Talko Spark şu an görsel analizini desteklemiyor.'
            );
          }
          const imgRes = await fetchAuthorizedChatImageAsBase64({
            admin,
            userId: callerId,
            conversationId,
            mediaPath: triggerMsg.media_path,
          });
          if ('error' in imgRes) {
            throw new Error(imgRes.error);
          }
          visionPayload = imgRes;
        }

        // Gather recent group context (never personal memories!)
        const { data: recentMsgs } = await admin
          .from('messages')
          .select('id, sender_id, body, message_type, is_ai_message, deleted_at, created_at')
          .eq('conversation_id', conversationId)
          .order('created_at', { ascending: false })
          .limit(16);

        const senderIds = Array.from(
          new Set(
            (recentMsgs || [])
              .filter((m) => !m.is_ai_message && m.sender_id)
              .map((m) => m.sender_id as string)
          )
        );
        const nameById = new Map<string, string>();
        if (senderIds.length > 0) {
          const { data: profiles } = await admin
            .from('profiles')
            .select('id, display_name, username')
            .in('id', senderIds);
          for (const p of profiles || []) {
            nameById.set(p.id, p.display_name || p.username || 'Üye');
          }
        }

        // Load GROUP memory ONLY if group_memory_enabled is explicitly true
        let groupMemories: string[] = [];
        if (groupSettings?.group_memory_enabled === true) {
          const { data: gmRows } = await admin
            .from('talko_ai_memories')
            .select('content')
            .eq('scope', 'group')
            .eq('conversation_id', conversationId)
            .order('created_at', { ascending: false })
            .limit(15);
          groupMemories = (gmRows || []).map((r) => String(r.content)).filter(Boolean);
        }

        const contextLines = (recentMsgs || [])
          .slice()
          .reverse()
          .filter(
            (m) =>
              !m.deleted_at &&
              m.id !== triggerMessageId &&
              m.message_type !== 'system'
          )
          .map((m) => {
            const label = m.is_ai_message
              ? 'Talko Spark'
              : nameById.get(m.sender_id) || 'Üye';
            const snippet =
              m.message_type === 'image'
                ? `[Fotoğraf] ${String(m.body || '').slice(0, 300)}`
                : m.message_type === 'voice'
                  ? '[Sesli mesaj]'
                  : String(m.body || '').slice(0, 500);
            return `${label}: ${snippet}`;
          });

        const callerName = nameById.get(callerId) || 'Üye';
        const promptText = [
          contextLines.length > 0
            ? `Son grup mesajları:\n${contextLines.join('\n')}`
            : '',
          `Çağrıyı yapan (${callerName}): ${triggerMsg.body}`,
        ]
          .filter(Boolean)
          .join('\n\n');

        const userContent: string | ChatContentPart[] = visionPayload
          ? [
              { type: 'text', text: promptText },
              {
                type: 'image_url',
                image_url: {
                  url: `data:${visionPayload.mimeType};base64,${visionPayload.base64}`,
                },
              },
            ]
          : promptText;

        const groupMessages: ChatCompletionMessage[] = [
          {
            role: 'system',
            content: buildSystemInstruction({
              scope: 'group',
              userName: callerName,
              groupTitle: conv.title,
              memories: groupMemories,
              basePrompt: sparkConfig.system_prompt,
            }),
          },
          { role: 'user', content: userContent },
        ];

        await admin
          .from('talko_ai_requests')
          .update({ status: 'streaming' })
          .eq('id', requestId);

        let rawAccumulated = '';
        let sentVisibleLength = 0;
        let pendingDelta = '';
        let seq = 0;
        let lastFlushAt = 0;
        let resolvedGroupModel = activeModel;

        for await (const deltaText of streamTalkoSparkChat({
          messages: groupMessages,
          groqModelOverride: sparkConfig.model,
          temperature: sparkConfig.temperature,
          onModelSelected: (m) => {
            resolvedGroupModel = m;
          },
        })) {
          rawAccumulated += deltaText;
          const visible = stripActionMarkerForStream(rawAccumulated);
          if (visible.length > sentVisibleLength) {
            pendingDelta += visible.slice(sentVisibleLength);
            sentVisibleLength = visible.length;
            const now = Date.now();
            if (now - lastFlushAt >= 90 || pendingDelta.length >= 48) {
              seq += 1;
              await sendBroadcast('ai_stream', {
                phase: 'delta',
                conversationId,
                requestId,
                seq,
                delta: pendingDelta,
              });
              pendingDelta = '';
              lastFlushAt = now;
            }
          }
        }

        if (pendingDelta.length > 0) {
          seq += 1;
          await sendBroadcast('ai_stream', {
            phase: 'delta',
            conversationId,
            requestId,
            seq,
            delta: pendingDelta,
          });
        }

        const { cleanText, action } = extractActionBlock(rawAccumulated);
        const finalBody =
          cleanText.slice(0, 12000) ||
          'Bu mesajı şu anda yanıtlayamadım. Lütfen tekrar dener misiniz?';

        // Persist final AI reply EXACTLY ONCE to public.messages
        const { data: savedMsg, error: msgInsertErr } = await admin
          .from('messages')
          .insert({
            conversation_id: conversationId,
            sender_id: callerId,
            body: finalBody,
            message_type: 'text',
            is_ai_message: true,
            ai_request_id: requestId,
            ai_model: resolvedGroupModel,
            ai_metadata: action ? { action, triggerMessageId } : { triggerMessageId },
          })
          .select('*')
          .single();

        if (msgInsertErr || !savedMsg) {
          throw msgInsertErr || new Error('Yanıt veritabanına kaydedilemedi.');
        }

        await admin
          .from('talko_ai_requests')
          .update({
            status: 'completed',
            response_message_id: savedMsg.id,
            completed_at: new Date().toISOString(),
          })
          .eq('id', requestId);

        await sendBroadcast('ai_stream', {
          phase: 'completed',
          conversationId,
          requestId,
          seq: seq + 1,
          message: savedMsg,
        });
      } catch (err) {
        const friendly = mapAiErrorMessage(err);
        await admin
          .from('talko_ai_requests')
          .update({
            status: 'failed',
            error_message: friendly,
            completed_at: new Date().toISOString(),
          })
          .eq('id', requestId);

        await sendBroadcast('ai_stream', {
          phase: 'error',
          conversationId,
          requestId,
          error: friendly,
        });
      } finally {
        try {
          await admin.removeChannel(channel);
        } catch {
          // ignore cleanup errors
        }
      }
    });
  });

  // 4. Extensible Image Generation Endpoint (honest 501 when unconfigured)
  app.post('/api/ai/image-gen', async (req: Request, res: Response) => {
    const auth = await requireAuthenticatedUser(req);
    if (!auth.user) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }

    const provider = getImageGenerationProvider();
    const prompt =
      typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const result = await provider.generate({
      prompt,
      requesterId: auth.user.id,
    });

    if (!result.configured) {
      res.status(501).json({
        configured: false,
        error: result.error,
      });
      return;
    }

    res.json(result);
  });

  // 5. Kurucu Paneli — Talko AI Avatar Yükleme / Değiştirme
  app.post('/api/ai/founder/avatar', async (req: Request, res: Response) => {
    const auth = await requireAuthenticatedUser(req);
    if (!auth.user) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    if (!isFounderUser(auth.user)) {
      res.status(403).json({
        error: 'Talko Spark profil fotoğrafını yalnızca yetkili kurucu değiştirebilir.',
      });
      return;
    }

    const admin = getSupabaseAdmin()!;
    const rawBase64 =
      typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64.trim() : '';
    if (!rawBase64) {
      res.status(400).json({ error: 'Görsel verisi gönderilmedi.' });
      return;
    }

    const cleaned = rawBase64.includes(',')
      ? rawBase64.split(',').pop() || ''
      : rawBase64;
    const buffer = Buffer.from(cleaned, 'base64');
    if (buffer.length === 0 || buffer.length > MAX_AVATAR_BYTES) {
      res.status(400).json({
        error: 'Profil fotoğrafı en fazla 2 MB olabilir.',
      });
      return;
    }

    const detectedMime = detectImageMagicMime(buffer);
    if (!detectedMime || !ALLOWED_AVATAR_MIMES.has(detectedMime)) {
      res.status(400).json({
        error: 'Yalnızca PNG, JPG veya WebP görselleri kabul edilir.',
      });
      return;
    }

    const ext =
      detectedMime === 'image/png'
        ? 'png'
        : detectedMime === 'image/webp'
          ? 'webp'
          : 'jpg';
    const newPath = `avatar/talko-ai-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;

    const { data: currentCfg } = await admin
      .from('talko_ai_config')
      .select('avatar_path, avatar_version')
      .eq('id', 1)
      .maybeSingle();

    const { error: uploadErr } = await admin.storage
      .from(AI_ASSETS_BUCKET)
      .upload(newPath, buffer, {
        contentType: detectedMime,
        upsert: false,
        cacheControl: '31536000',
      });

    if (uploadErr) {
      res.status(500).json({
        error: 'Görsel Storage üzerine yüklenemedi. Mevcut fotoğraf korundu.',
      });
      return;
    }

    const { data: pubData } = admin.storage
      .from(AI_ASSETS_BUCKET)
      .getPublicUrl(newPath);
    const nextVersion = (currentCfg?.avatar_version ?? 0) + 1;
    const versionedUrl = `${pubData.publicUrl}?v=${nextVersion}`;

    const { data: updatedCfg, error: updateErr } = await admin
      .from('talko_ai_config')
      .upsert(
        {
          id: 1,
          avatar_url: versionedUrl,
          avatar_path: newPath,
          avatar_version: nextVersion,
          updated_by: auth.user.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      )
      .select('*')
      .single();

    if (updateErr || !updatedCfg) {
      // Roll back newly uploaded object so we leave zero orphans
      await admin.storage.from(AI_ASSETS_BUCKET).remove([newPath]);
      res.status(500).json({
        error: 'Yapılandırma kaydedilemedi. Mevcut fotoğraf korundu.',
      });
      return;
    }

    if (currentCfg?.avatar_path && currentCfg.avatar_path !== newPath) {
      await admin.storage.from(AI_ASSETS_BUCKET).remove([currentCfg.avatar_path]);
    }

    res.json({ config: updatedCfg });
  });

  // 6. Kurucu Paneli — Varsayılan Avatara Dön
  app.delete('/api/ai/founder/avatar', async (req: Request, res: Response) => {
    const auth = await requireAuthenticatedUser(req);
    if (!auth.user) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    if (!isFounderUser(auth.user)) {
      res.status(403).json({
        error: 'Talko Spark profil fotoğrafını yalnızca yetkili kurucu sıfırlayabilir.',
      });
      return;
    }

    const admin = getSupabaseAdmin()!;
    const { data: currentCfg } = await admin
      .from('talko_ai_config')
      .select('avatar_path, avatar_version')
      .eq('id', 1)
      .maybeSingle();

    const nextVersion = (currentCfg?.avatar_version ?? 0) + 1;
    const { data: updatedCfg, error: updateErr } = await admin
      .from('talko_ai_config')
      .upsert(
        {
          id: 1,
          avatar_url: null,
          avatar_path: null,
          avatar_version: nextVersion,
          updated_by: auth.user.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      )
      .select('*')
      .single();

    if (updateErr || !updatedCfg) {
      res.status(500).json({ error: 'Varsayılan avatara dönülemedi.' });
      return;
    }

    if (currentCfg?.avatar_path) {
      await admin.storage.from(AI_ASSETS_BUCKET).remove([currentCfg.avatar_path]);
    }

    res.json({ config: updatedCfg });
  });
}
