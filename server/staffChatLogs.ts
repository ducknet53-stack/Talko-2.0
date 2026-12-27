import type { Express, Request, Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdmin, requireStaffUser } from './supabaseAdmin.ts';

const SPARK_DM_LOG_PREFIX = 'spark_dm:';
const SPARK_BOT_ID = 'talko_spark';
const SPARK_BOT_NAME = 'Talko Spark';
const SPARK_BOT_USERNAME = 'talkospark';
const DEFAULT_SPARK_AVATAR_URL = '/assets/talko-spark.png';
const CHAT_MEDIA_BUCKET = 'chat-media';
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface SafeProfileRow {
  id: string;
  display_name: string;
  username: string;
  avatar_url: string | null;
  is_verified: boolean;
}

interface SparkDmMessageRow {
  id: string;
  user_id: string;
  role: 'user' | 'assistant';
  body: string;
  media_path: string | null;
  media_mime: string | null;
  created_at: string;
}

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = error.code || '';
  const msg = error.message || '';
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    /does not exist|schema cache/i.test(msg)
  );
}

function parseClampedLimit(
  raw: unknown,
  fallback: number,
  max: number
): number {
  const num = typeof raw === 'string' ? Number.parseInt(raw, 10) : NaN;
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.min(num, max);
}

function sanitizeAvatarUrl(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_SPARK_AVATAR_URL;
  const trimmed = raw.trim();
  if (!trimmed) return DEFAULT_SPARK_AVATAR_URL;
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // ignore invalid URL
  }
  return DEFAULT_SPARK_AVATAR_URL;
}

async function resolveSparkAvatarUrl(admin: SupabaseClient): Promise<string> {
  try {
    const { data } = await admin
      .from('talko_ai_config')
      .select('avatar_url')
      .eq('id', 1)
      .maybeSingle();
    return sanitizeAvatarUrl(data?.avatar_url);
  } catch {
    return DEFAULT_SPARK_AVATAR_URL;
  }
}

async function fetchSafeProfilesMap(
  admin: SupabaseClient,
  userIds: string[]
): Promise<Map<string, SafeProfileRow>> {
  const map = new Map<string, SafeProfileRow>();
  const uniqueIds = Array.from(new Set(userIds.filter((id) => UUID_RE.test(id))));
  if (uniqueIds.length === 0) return map;

  const chunkSize = 150;
  for (let i = 0; i < uniqueIds.length; i += chunkSize) {
    const chunk = uniqueIds.slice(i, i + chunkSize);
    const { data, error } = await admin
      .from('profiles')
      .select('id, display_name, username, avatar_url, is_verified')
      .in('id', chunk);
    if (error || !data) continue;
    for (const row of data) {
      map.set(String(row.id), {
        id: String(row.id),
        display_name:
          typeof row.display_name === 'string' && row.display_name.trim()
            ? row.display_name
            : 'Kullanıcı',
        username: typeof row.username === 'string' ? row.username : '',
        avatar_url: typeof row.avatar_url === 'string' ? row.avatar_url : null,
        is_verified: Boolean(row.is_verified),
      });
    }
  }

  return map;
}

function formatMessagePreview(row: SparkDmMessageRow): string {
  const trimmed = (row.body || '').trim();
  if (trimmed) return trimmed;
  if (row.media_path || row.media_mime) return '📷 Fotoğraf';
  return '';
}

export function registerStaffChatLogRoutes(app: Express): void {
  // List Talko Spark 1-on-1 DM conversations for moderator/admin chat logs
  app.get(
    '/api/staff/chat-logs/spark-dm',
    async (req: Request, res: Response) => {
      const auth = await requireStaffUser(req);
      if (!auth.user || !auth.role) {
        res.status(auth.status).json({ error: auth.error });
        return;
      }

      const admin = getSupabaseAdmin();
      if (!admin) {
        res.status(503).json({ error: 'Sunucu veritabanı bağlantısı hazır değil.' });
        return;
      }

      const rawSearch =
        typeof req.query.search === 'string' ? req.query.search.trim() : '';
      const searchLower = rawSearch.slice(0, 120).toLowerCase();
      const limit = parseClampedLimit(req.query.limit, 150, 300);

      try {
        const [{ data: rows, error }, sparkAvatarUrl] = await Promise.all([
          admin
            .from('talko_ai_dm_messages')
            .select('id, user_id, role, body, media_path, media_mime, created_at')
            .order('created_at', { ascending: false })
            .limit(3000),
          resolveSparkAvatarUrl(admin),
        ]);

        if (error) {
          if (isMissingTableError(error)) {
            res.json({ conversations: [] });
            return;
          }
          console.error('[staffChatLogs] list error:', error.message);
          res.status(500).json({ error: 'Talko Spark konuşma logları yüklenemedi.' });
          return;
        }

        const dmRows = (rows ?? []) as SparkDmMessageRow[];
        if (dmRows.length === 0) {
          res.json({ conversations: [] });
          return;
        }

        interface GroupedSparkDm {
          userId: string;
          latestRow: SparkDmMessageRow;
          earliestCreatedAt: string;
          messageCount: number;
          bodyMatchesSearch: boolean;
        }

        const grouped = new Map<string, GroupedSparkDm>();
        for (const row of dmRows) {
          if (!row.user_id) continue;
          const bodyMatches =
            Boolean(searchLower) &&
            (row.body || '').toLowerCase().includes(searchLower);

          const existing = grouped.get(row.user_id);
          if (!existing) {
            grouped.set(row.user_id, {
              userId: row.user_id,
              latestRow: row,
              earliestCreatedAt: row.created_at,
              messageCount: 1,
              bodyMatchesSearch: bodyMatches,
            });
          } else {
            existing.messageCount += 1;
            if (row.created_at < existing.earliestCreatedAt) {
              existing.earliestCreatedAt = row.created_at;
            }
            if (bodyMatches) {
              existing.bodyMatchesSearch = true;
            }
          }
        }

        const profilesMap = await fetchSafeProfilesMap(
          admin,
          Array.from(grouped.keys())
        );

        const sparkParticipant = {
          id: SPARK_BOT_ID,
          display_name: SPARK_BOT_NAME,
          username: SPARK_BOT_USERNAME,
          avatar_url: sparkAvatarUrl,
          is_verified: true,
          is_group_admin: false,
        };

        const sparkKeywordsMatch =
          Boolean(searchLower) &&
          ('talko spark'.includes(searchLower) ||
            'talko ai'.includes(searchLower) ||
            'talkospark'.includes(searchLower) ||
            'spark'.includes(searchLower));

        const conversations = Array.from(grouped.values())
          .map((group) => {
            const profile = profilesMap.get(group.userId);
            const displayName = profile?.display_name ?? 'Kullanıcı';
            const username = profile?.username ?? '';

            if (searchLower) {
              const nameMatch = displayName.toLowerCase().includes(searchLower);
              const usernameMatch = username.toLowerCase().includes(searchLower);
              if (
                !nameMatch &&
                !usernameMatch &&
                !sparkKeywordsMatch &&
                !group.bodyMatchesSearch
              ) {
                return null;
              }
            }

            return {
              conversation_id: `${SPARK_DM_LOG_PREFIX}${group.userId}`,
              is_group: false,
              title: null,
              avatar_url: null,
              created_by: group.userId,
              created_at: group.earliestCreatedAt,
              updated_at: group.latestRow.created_at,
              last_message_text: formatMessagePreview(group.latestRow) || null,
              last_message_at: group.latestRow.created_at,
              last_message_sender_name:
                group.latestRow.role === 'assistant'
                  ? SPARK_BOT_NAME
                  : displayName,
              message_count: group.messageCount,
              member_count: 2,
              participants: [
                {
                  id: group.userId,
                  display_name: displayName,
                  username,
                  avatar_url: profile?.avatar_url ?? null,
                  is_verified: profile?.is_verified ?? false,
                  is_group_admin: false,
                },
                sparkParticipant,
              ],
            };
          })
          .filter((item): item is NonNullable<typeof item> => item !== null)
          .sort((a, b) => {
            const msA = Date.parse(a.last_message_at || a.created_at || '');
            const msB = Date.parse(b.last_message_at || b.created_at || '');
            return (Number.isFinite(msB) ? msB : 0) - (Number.isFinite(msA) ? msA : 0);
          })
          .slice(0, limit);

        res.json({ conversations });
      } catch (err) {
        console.error('[staffChatLogs] list exception:', (err as Error)?.message);
        res.status(500).json({ error: 'Talko Spark konuşma logları alınamadı.' });
      }
    }
  );

  // List chronological messages for a specific user's Talko Spark 1-on-1 DM
  app.get(
    '/api/staff/chat-logs/spark-dm/:userId/messages',
    async (req: Request, res: Response) => {
      const auth = await requireStaffUser(req);
      if (!auth.user || !auth.role) {
        res.status(auth.status).json({ error: auth.error });
        return;
      }

      const targetUserId =
        typeof req.params.userId === 'string' ? req.params.userId.trim() : '';
      if (!UUID_RE.test(targetUserId)) {
        res.status(400).json({ error: 'Geçersiz kullanıcı kimliği.' });
        return;
      }

      const admin = getSupabaseAdmin();
      if (!admin) {
        res.status(503).json({ error: 'Sunucu veritabanı bağlantısı hazır değil.' });
        return;
      }

      const limit = parseClampedLimit(req.query.limit, 500, 500);

      try {
        const [{ data: rows, error }, profilesMap, sparkAvatarUrl] =
          await Promise.all([
            admin
              .from('talko_ai_dm_messages')
              .select('id, user_id, role, body, media_path, media_mime, created_at')
              .eq('user_id', targetUserId)
              .order('created_at', { ascending: true })
              .limit(limit),
            fetchSafeProfilesMap(admin, [targetUserId]),
            resolveSparkAvatarUrl(admin),
          ]);

        if (error) {
          if (isMissingTableError(error)) {
            res.json({ messages: [] });
            return;
          }
          console.error('[staffChatLogs] messages error:', error.message);
          res.status(500).json({ error: 'Talko Spark mesaj geçmişi yüklenemedi.' });
          return;
        }

        const dmRows = (rows ?? []) as SparkDmMessageRow[];
        const userProfile = profilesMap.get(targetUserId);
        const userDisplayName = userProfile?.display_name ?? 'Kullanıcı';
        const userUsername = userProfile?.username ?? '';
        const userAvatarUrl = userProfile?.avatar_url ?? null;
        const userIsVerified = userProfile?.is_verified ?? false;

        // Resolve signed URLs if any media_path values exist in storage
        const signedUrlMap = new Map<string, string>();
        const uniquePaths = Array.from(
          new Set(
            dmRows
              .map((row) => (row.media_path || '').trim())
              .filter(Boolean)
          )
        );
        if (uniquePaths.length > 0) {
          try {
            const { data: signedData } = await admin.storage
              .from(CHAT_MEDIA_BUCKET)
              .createSignedUrls(uniquePaths, 3600);
            if (signedData) {
              for (const entry of signedData) {
                if (entry.path && entry.signedUrl) {
                  signedUrlMap.set(entry.path, entry.signedUrl);
                }
              }
            }
          } catch {
            // non-fatal; keep text log readable
          }
        }

        const conversationId = `${SPARK_DM_LOG_PREFIX}${targetUserId}`;
        const messages = dmRows.map((row) => {
          const isAssistant = row.role === 'assistant';
          const mediaPath = (row.media_path || '').trim() || null;
          const hasMedia = Boolean(mediaPath || row.media_mime);

          return {
            message_id: String(row.id),
            conversation_id: conversationId,
            sender_id: isAssistant ? SPARK_BOT_ID : targetUserId,
            sender_name: isAssistant ? SPARK_BOT_NAME : userDisplayName,
            sender_username: isAssistant ? SPARK_BOT_USERNAME : userUsername,
            sender_avatar_url: isAssistant ? sparkAvatarUrl : userAvatarUrl,
            sender_is_verified: isAssistant ? true : userIsVerified,
            body: String(row.body ?? ''),
            message_type: hasMedia ? 'image' : 'text',
            has_media: hasMedia,
            media_path: mediaPath,
            media_url: mediaPath ? signedUrlMap.get(mediaPath) ?? null : null,
            edited_at: null,
            deleted_at: null,
            deleted_by: null,
            deleted_by_name: null,
            created_at: String(row.created_at ?? ''),
          };
        });

        res.json({ messages });
      } catch (err) {
        console.error('[staffChatLogs] messages exception:', (err as Error)?.message);
        res.status(500).json({ error: 'Talko Spark mesaj geçmişi alınamadı.' });
      }
    }
  );
}
