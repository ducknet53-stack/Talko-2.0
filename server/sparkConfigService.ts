import type { Express, Request, Response } from 'express';
import { getSupabaseAdmin, requireSparkAdminOrInternal } from './supabaseAdmin.ts';

export const DEFAULT_GROQ_MODEL = 'qwen/qwen3.8-27b';
export const DEFAULT_SPARK_TEMPERATURE = 0.7;

export const DEFAULT_SPARK_BASE_SYSTEM_PROMPT = `Sen Talko Spark'sın — Talko sohbet uygulamasının resmi yapay zekâ asistanısın.

Karakter ve iletişim:
- Sürekli doğal, samimi bir Türkçe "sen" dili kullan; "siz/size/lütfen deneyiniz" gibi resmi ifadelerle "sen" dilini asla karıştırma.
- Gerektiğinde hafif esprili ama her zaman saygılı ol.
- Her cevabın sonuna otomatik kapanış sorusu ("Başka bir konuda yardımcı olabilir miyim?" vb.) veya emoji ekleme. Sadece devam etmek için gerçekten gerekiyorsa tek, net bir soru sor.
- Emin olmadığın site içi menü, fiyat, özellik, limit veya kuralları asla uydurma; bilmediğini veya doğrulayamadığını açıkça söyle.
- Kod ve JSON örneklerinde yazım hatası veya uydurma alan adı kullanma; satırları kısa ve okunabilir tut.
- Kullanıcıdan şifre, API anahtarı, kart bilgisi, doğrulama kodu veya başka özel veri asla isteme.
- Kendine her zaman "Talko Spark" olarak hitap et; teknik model veya sağlayıcı isimlerinden bahsetme.
- Yanıtlarını okunaklı Markdown ile biçimlendir (kalın, italik, başlıklar, listeler, alıntılar, tablolar, kod blokları ve bağlantılar).`;

const MIN_CACHE_TTL_MS = 60_000; // 1 minute
const MAX_CACHE_TTL_MS = 5 * 60_000; // 5 minutes
const DEFAULT_CACHE_TTL_MS = 3 * 60_000; // 3 minutes
const FALLBACK_RETRY_TTL_MS = 30_000; // retry DB after 30s when in fallback

const MAX_SYSTEM_PROMPT_LENGTH = 16_000;
const MAX_MODEL_LENGTH = 200;
const MAX_CATEGORY_LENGTH = 80;
const MAX_EVAL_RESULTS_ITEMS = 500;
const MODEL_SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/;

export interface SparkConfigRecord {
  version: number;
  system_prompt: string;
  model: string;
  temperature: number;
  is_active: boolean;
  created_at: string | null;
}

export interface ResolvedSparkConfig extends SparkConfigRecord {
  source: 'db' | 'fallback';
  cached: boolean;
  cache_ttl_ms: number;
  cache_expires_at: string | null;
}

interface SparkConfigCacheEntry {
  config: SparkConfigRecord;
  source: 'db' | 'fallback';
  expiresAt: number;
}

let cachedEntry: SparkConfigCacheEntry | null = null;
let inflightLoad: Promise<{ config: SparkConfigRecord; source: 'db' | 'fallback' }> | null = null;

function resolveCacheTtlMs(): number {
  const raw = Number.parseInt(process.env.SPARK_CONFIG_CACHE_TTL_MS || '', 10);
  if (!Number.isFinite(raw)) return DEFAULT_CACHE_TTL_MS;
  return Math.min(MAX_CACHE_TTL_MS, Math.max(MIN_CACHE_TTL_MS, raw));
}

function getFallbackModel(): string {
  const raw = (process.env.GROQ_MODEL || '').trim().replace(/^['"]+|['"]+$/g, '').trim();
  return raw && MODEL_SLUG_RE.test(raw) ? raw : DEFAULT_GROQ_MODEL;
}

export function buildFallbackSparkConfig(): SparkConfigRecord {
  return {
    version: 0,
    system_prompt: DEFAULT_SPARK_BASE_SYSTEM_PROMPT,
    model: getFallbackModel(),
    temperature: DEFAULT_SPARK_TEMPERATURE,
    is_active: true,
    created_at: null,
  };
}

function normalizeTemperature(value: unknown): number | null {
  const num = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof num !== 'number' || !Number.isFinite(num)) return null;
  if (num < 0 || num > 2) return null;
  return Math.round(num * 100) / 100;
}

function normalizeDbConfigRow(row: unknown): SparkConfigRecord | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  const version = Number(r.version);
  const systemPrompt = typeof r.system_prompt === 'string' ? r.system_prompt.trim() : '';
  const model = typeof r.model === 'string' ? r.model.trim() : '';
  const temperature = normalizeTemperature(r.temperature);

  if (
    !Number.isInteger(version) ||
    version < 1 ||
    !systemPrompt ||
    systemPrompt.length > MAX_SYSTEM_PROMPT_LENGTH ||
    !model ||
    !MODEL_SLUG_RE.test(model) ||
    temperature === null
  ) {
    return null;
  }

  return {
    version,
    system_prompt: systemPrompt,
    model,
    temperature,
    is_active: Boolean(r.is_active),
    created_at: typeof r.created_at === 'string' ? r.created_at : null,
  };
}

export function invalidateSparkConfigCache(): void {
  cachedEntry = null;
}

function setSparkConfigCache(config: SparkConfigRecord, source: 'db' | 'fallback'): number {
  const ttlMs = source === 'db' ? resolveCacheTtlMs() : FALLBACK_RETRY_TTL_MS;
  const expiresAt = Date.now() + ttlMs;
  cachedEntry = { config, source, expiresAt };
  return expiresAt;
}

async function fetchActiveConfigFromDb(): Promise<{
  config: SparkConfigRecord;
  source: 'db' | 'fallback';
}> {
  const admin = getSupabaseAdmin();
  if (!admin) {
    return { config: buildFallbackSparkConfig(), source: 'fallback' };
  }

  try {
    const { data, error } = await admin
      .from('spark_config')
      .select('version, system_prompt, model, temperature, is_active, created_at')
      .eq('is_active', true)
      .order('version', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      console.warn('[TalkoSpark][Config] Failed to load active spark_config, using fallback:', {
        code: error.code,
        message: error.message,
      });
      return { config: buildFallbackSparkConfig(), source: 'fallback' };
    }

    const normalized = normalizeDbConfigRow(data);
    if (!normalized) {
      if (data) {
        console.warn('[TalkoSpark][Config] Active spark_config row failed validation, using fallback');
      }
      return { config: buildFallbackSparkConfig(), source: 'fallback' };
    }

    return { config: normalized, source: 'db' };
  } catch (err) {
    console.warn('[TalkoSpark][Config] Unexpected error loading spark_config, using fallback:', {
      reason: err instanceof Error ? err.message : String(err),
    });
    return { config: buildFallbackSparkConfig(), source: 'fallback' };
  }
}

export async function getActiveSparkConfig(options?: {
  forceRefresh?: boolean;
}): Promise<ResolvedSparkConfig> {
  const ttlMs = resolveCacheTtlMs();
  const now = Date.now();

  if (!options?.forceRefresh && cachedEntry && cachedEntry.expiresAt > now) {
    return {
      ...cachedEntry.config,
      source: cachedEntry.source,
      cached: true,
      cache_ttl_ms: ttlMs,
      cache_expires_at: new Date(cachedEntry.expiresAt).toISOString(),
    };
  }

  if (!inflightLoad) {
    inflightLoad = fetchActiveConfigFromDb().finally(() => {
      inflightLoad = null;
    });
  }

  const loaded = await inflightLoad;
  const expiresAt = setSparkConfigCache(loaded.config, loaded.source);

  return {
    ...loaded.config,
    source: loaded.source,
    cached: false,
    cache_ttl_ms: ttlMs,
    cache_expires_at: new Date(expiresAt).toISOString(),
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function registerSparkInternalRoutes(app: Express): void {
  app.get('/api/spark/config', async (req: Request, res: Response) => {
    const auth = await requireSparkAdminOrInternal(req);
    if (!auth.authorized) {
      res.status(auth.status).json({ error: auth.error || 'Yetkisiz erişim.' });
      return;
    }

    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const config = await getActiveSparkConfig({ forceRefresh });
    res.status(200).json({ config });
  });

  app.put('/api/spark/config', async (req: Request, res: Response) => {
    const auth = await requireSparkAdminOrInternal(req);
    if (!auth.authorized) {
      res.status(auth.status).json({ error: auth.error || 'Yetkisiz erişim.' });
      return;
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({
        error: 'Sunucu Supabase bağlantısı yapılandırılmadı (SUPABASE_SERVICE_ROLE_KEY eksik).',
      });
      return;
    }

    const body = isPlainObject(req.body) ? req.body : {};
    const systemPrompt =
      typeof body.system_prompt === 'string' ? body.system_prompt.trim() : '';
    const model =
      typeof body.model === 'string'
        ? body.model.trim().replace(/^['"]+|['"]+$/g, '').trim()
        : '';
    const temperature =
      body.temperature === undefined
        ? DEFAULT_SPARK_TEMPERATURE
        : normalizeTemperature(body.temperature);

    if (!systemPrompt || systemPrompt.length > MAX_SYSTEM_PROMPT_LENGTH) {
      res.status(400).json({
        error: `system_prompt zorunludur ve en fazla ${MAX_SYSTEM_PROMPT_LENGTH} karakter olabilir.`,
      });
      return;
    }

    if (!model || model.length > MAX_MODEL_LENGTH || !MODEL_SLUG_RE.test(model)) {
      res.status(400).json({
        error: 'Geçerli bir model adı girin (harf/rakam ile başlamalı, boşluk içermemelidir).',
      });
      return;
    }

    if (temperature === null) {
      res.status(400).json({
        error: 'temperature alanı 0 ile 2 arasında geçerli bir sayı olmalıdır.',
      });
      return;
    }

    try {
      const { data, error } = await admin.rpc('create_spark_config_version', {
        p_system_prompt: systemPrompt,
        p_model: model,
        p_temperature: temperature,
      });

      if (error) {
        console.error('[TalkoSpark][Config] create_spark_config_version failed:', {
          code: error.code,
          message: error.message,
        });
        const status = error.code === '22023' ? 400 : 500;
        res.status(status).json({
          error:
            status === 400
              ? 'Gönderilen yapılandırma değerleri geçersiz.'
              : 'Yeni sürüm kaydedilemedi. Lütfen veritabanı migration dosyasının uygulandığını doğrulayın.',
        });
        return;
      }

      const normalized = normalizeDbConfigRow(data);
      if (!normalized) {
        invalidateSparkConfigCache();
        res.status(500).json({ error: 'Kaydedilen yapılandırma doğrulanamadı.' });
        return;
      }

      const expiresAt = setSparkConfigCache(normalized, 'db');
      res.status(201).json({
        config: {
          ...normalized,
          source: 'db',
          cached: false,
          cache_ttl_ms: resolveCacheTtlMs(),
          cache_expires_at: new Date(expiresAt).toISOString(),
        },
      });
    } catch (err) {
      console.error('[TalkoSpark][Config] Unexpected PUT error:', {
        reason: err instanceof Error ? err.message : String(err),
      });
      res.status(500).json({ error: 'Yeni yapılandırma sürümü oluşturulurken hata oluştu.' });
    }
  });

  app.get('/api/spark/eval-cases', async (req: Request, res: Response) => {
    const auth = await requireSparkAdminOrInternal(req);
    if (!auth.authorized) {
      res.status(auth.status).json({ error: auth.error || 'Yetkisiz erişim.' });
      return;
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({
        error: 'Sunucu Supabase bağlantısı yapılandırılmadı (SUPABASE_SERVICE_ROLE_KEY eksik).',
      });
      return;
    }

    const rawCategory =
      typeof req.query.category === 'string' ? req.query.category.trim() : '';
    if (rawCategory.length > MAX_CATEGORY_LENGTH) {
      res.status(400).json({ error: 'Kategori filtresi çok uzun.' });
      return;
    }

    try {
      let query = admin
        .from('spark_eval_cases')
        .select('id, category, prompt, rules, is_active, created_at')
        .eq('is_active', true)
        .order('category', { ascending: true })
        .order('created_at', { ascending: true });

      if (rawCategory) {
        query = query.eq('category', rawCategory);
      }

      const { data, error } = await query;
      if (error) {
        console.error('[TalkoSpark][Eval] Failed to fetch eval cases:', {
          code: error.code,
          message: error.message,
        });
        res.status(500).json({
          error: 'Eval senaryoları alınamadı. Migration durumunu kontrol edin.',
        });
        return;
      }

      const cases = Array.isArray(data) ? data : [];
      res.status(200).json({ cases, total: cases.length });
    } catch (err) {
      console.error('[TalkoSpark][Eval] Unexpected GET eval-cases error:', {
        reason: err instanceof Error ? err.message : String(err),
      });
      res.status(500).json({ error: 'Eval senaryoları alınırken hata oluştu.' });
    }
  });

  app.post('/api/spark/eval-reports', async (req: Request, res: Response) => {
    const auth = await requireSparkAdminOrInternal(req);
    if (!auth.authorized) {
      res.status(auth.status).json({ error: auth.error || 'Yetkisiz erişim.' });
      return;
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({
        error: 'Sunucu Supabase bağlantısı yapılandırılmadı (SUPABASE_SERVICE_ROLE_KEY eksik).',
      });
      return;
    }

    const body = isPlainObject(req.body) ? req.body : {};
    const configVersion = Number(body.config_version);
    const score = Number(body.score);
    const total = Number(body.total);
    const results = body.results;

    if (!Number.isInteger(configVersion) || configVersion < 1) {
      res.status(400).json({ error: 'config_version pozitif bir tamsayı olmalıdır.' });
      return;
    }

    if (!Number.isInteger(total) || total < 0) {
      res.status(400).json({ error: 'total sıfır veya pozitif bir tamsayı olmalıdır.' });
      return;
    }

    if (!Number.isFinite(score) || score < 0 || score > total) {
      res.status(400).json({ error: 'score değeri 0 ile total arasında olmalıdır.' });
      return;
    }

    if (
      !Array.isArray(results) ||
      results.length > MAX_EVAL_RESULTS_ITEMS ||
      results.some((item) => !isPlainObject(item))
    ) {
      res.status(400).json({
        error: `results alanı en fazla ${MAX_EVAL_RESULTS_ITEMS} nesne içeren bir dizi olmalıdır.`,
      });
      return;
    }

    try {
      const { data: versionRow, error: versionError } = await admin
        .from('spark_config')
        .select('version')
        .eq('version', configVersion)
        .maybeSingle();

      if (versionError) {
        console.error('[TalkoSpark][Eval] Failed to verify config_version:', {
          code: versionError.code,
          message: versionError.message,
        });
        res.status(500).json({ error: 'config_version doğrulanamadı.' });
        return;
      }

      if (!versionRow) {
        res.status(400).json({
          error: `Belirtilen config_version (${configVersion}) bulunamadı.`,
        });
        return;
      }

      const roundedScore = Math.round(score * 100) / 100;
      const { data, error } = await admin
        .from('spark_eval_reports')
        .insert({
          config_version: configVersion,
          score: roundedScore,
          total,
          results,
        })
        .select('id, config_version, score, total, results, created_at')
        .single();

      if (error) {
        console.error('[TalkoSpark][Eval] Failed to save eval report:', {
          code: error.code,
          message: error.message,
        });
        res.status(500).json({ error: 'Eval raporu kaydedilemedi.' });
        return;
      }

      res.status(201).json({ report: data });
    } catch (err) {
      console.error('[TalkoSpark][Eval] Unexpected POST eval-reports error:', {
        reason: err instanceof Error ? err.message : String(err),
      });
      res.status(500).json({ error: 'Eval raporu kaydedilirken hata oluştu.' });
    }
  });
}
