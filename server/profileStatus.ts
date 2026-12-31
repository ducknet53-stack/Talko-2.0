import type { Express, Request, Response } from 'express';
import {
  getSupabaseAdmin,
  isConversationMember,
  requireAuthenticatedUser,
} from './supabaseAdmin.ts';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ProfileAvailabilityResult {
  exists: boolean;
  isBanned: boolean;
  isDeleted: boolean;
}

async function resolveProfileAvailability(
  profileId: string
): Promise<ProfileAvailabilityResult> {
  const admin = getSupabaseAdmin();
  if (!admin) {
    throw new Error('Supabase admin istemcisi yapılandırılmadı.');
  }

  const [profileRes, banRes, authRes] = await Promise.all([
    admin.from('profiles').select('id').eq('id', profileId).maybeSingle(),
    admin.rpc('is_user_banned', { check_user_id: profileId }),
    admin.auth.admin.getUserById(profileId).catch(() => null),
  ]);

  const hasProfileRow = !profileRes.error && Boolean(profileRes.data?.id);
  const authUserNotFound =
    authRes?.error != null &&
    (authRes.error.status === 404 ||
      authRes.error.code === 'user_not_found' ||
      /not found/i.test(authRes.error.message || ''));

  const isDeleted = !hasProfileRow || authUserNotFound;
  const isBanned = !banRes.error && banRes.data === true;

  return {
    exists: !isDeleted,
    isBanned,
    isDeleted,
  };
}

export function registerProfileStatusRoutes(app: Express): void {
  app.get(
    '/api/profiles/:profileId/status',
    async (req: Request, res: Response) => {
      const auth = await requireAuthenticatedUser(req);
      if (!auth.user) {
        res.status(auth.status).json({ error: auth.error });
        return;
      }

      const rawId =
        typeof req.params.profileId === 'string'
          ? req.params.profileId.trim()
          : '';
      if (!UUID_RE.test(rawId)) {
        res.status(400).json({ error: 'Geçersiz kullanıcı kimliği.' });
        return;
      }

      const admin = getSupabaseAdmin();
      if (!admin) {
        res
          .status(503)
          .json({ error: 'Sunucu Supabase bağlantısı yapılandırılmadı.' });
        return;
      }

      try {
        const status = await resolveProfileAvailability(rawId);
        res.status(200).json(status);
      } catch {
        res
          .status(500)
          .json({ error: 'Kullanıcı durumu doğrulanırken hata oluştu.' });
      }
    }
  );

  app.post(
    '/api/profiles/status-batch',
    async (req: Request, res: Response) => {
      const auth = await requireAuthenticatedUser(req);
      if (!auth.user) {
        res.status(auth.status).json({ error: auth.error });
        return;
      }

      const conversationId =
        typeof req.body?.conversationId === 'string'
          ? req.body.conversationId.trim()
          : '';
      if (!UUID_RE.test(conversationId)) {
        res.status(400).json({ error: 'Geçersiz sohbet kimliği.' });
        return;
      }

      const admin = getSupabaseAdmin();
      if (!admin) {
        res
          .status(503)
          .json({ error: 'Sunucu Supabase bağlantısı yapılandırılmadı.' });
        return;
      }

      try {
        const isMember = await isConversationMember(
          admin,
          conversationId,
          auth.user.id
        );
        if (!isMember) {
          res.status(403).json({ error: 'Bu sohbete erişim yetkiniz yok.' });
          return;
        }

        const { data: participants, error: partErr } = await admin
          .from('conversation_participants')
          .select('user_id')
          .eq('conversation_id', conversationId)
          .limit(200);

        if (partErr) {
          res.status(500).json({ error: 'Üye durumları alınamadı.' });
          return;
        }

        const memberIds = Array.from(
          new Set(
            (participants ?? [])
              .map((row) =>
                typeof row.user_id === 'string' ? row.user_id : ''
              )
              .filter((id) => UUID_RE.test(id))
          )
        );

        if (memberIds.length === 0) {
          res.status(200).json({ statuses: {} });
          return;
        }

        const [profilesRes, activeBansRes] = await Promise.all([
          admin.from('profiles').select('id').in('id', memberIds),
          admin
            .from('user_bans')
            .select('user_id, expires_at')
            .in('user_id', memberIds)
            .is('revoked_at', null),
        ]);

        const existingProfileIds = new Set(
          (profilesRes.data ?? [])
            .map((p) => (typeof p.id === 'string' ? p.id : ''))
            .filter(Boolean)
        );

        const nowMs = Date.now();
        const bannedIds = new Set<string>();
        if (!activeBansRes.error) {
          for (const ban of activeBansRes.data ?? []) {
            const uid = typeof ban.user_id === 'string' ? ban.user_id : '';
            if (!uid) continue;
            if (!ban.expires_at) {
              bannedIds.add(uid);
              continue;
            }
            const expMs = Date.parse(String(ban.expires_at));
            if (Number.isFinite(expMs) && expMs > nowMs) {
              bannedIds.add(uid);
            }
          }
        }

        const statuses: Record<
          string,
          { isBanned: boolean; isDeleted: boolean }
        > = {};

        for (const id of memberIds) {
          const isDeleted = profilesRes.error
            ? false
            : !existingProfileIds.has(id);
          statuses[id] = {
            isBanned: bannedIds.has(id),
            isDeleted,
          };
        }

        res.status(200).json({ statuses });
      } catch {
        res
          .status(500)
          .json({ error: 'Üye durumları doğrulanırken hata oluştu.' });
      }
    }
  );

  app.get(
    '/api/conversations/:conversationId/participants',
    async (req: Request, res: Response) => {
      const auth = await requireAuthenticatedUser(req);
      if (!auth.user) {
        res.status(auth.status).json({ error: auth.error });
        return;
      }

      const conversationId =
        typeof req.params.conversationId === 'string'
          ? req.params.conversationId.trim()
          : '';
      if (!UUID_RE.test(conversationId)) {
        res.status(400).json({ error: 'Geçersiz sohbet kimliği.' });
        return;
      }

      const admin = getSupabaseAdmin();
      if (!admin) {
        res
          .status(503)
          .json({ error: 'Sunucu Supabase bağlantısı yapılandırılmadı.' });
        return;
      }

      try {
        const isMember = await isConversationMember(
          admin,
          conversationId,
          auth.user.id
        );
        if (!isMember) {
          res.status(403).json({ error: 'Bu sohbete erişim yetkiniz yok.' });
          return;
        }

        type RowShape = {
          user_id: string;
          group_role?: string | null;
          joined_at?: string | null;
          last_delivered_at?: string | null;
          last_read_at?: string | null;
          profiles?:
            | Record<string, unknown>
            | Record<string, unknown>[]
            | null;
        };

        let partRes = await admin
          .from('conversation_participants')
          .select(
            'user_id, group_role, joined_at, last_delivered_at, last_read_at, profiles (id, username, display_name, about, avatar_url, role, is_verified, is_official, account_type, last_seen_at, created_at)'
          )
          .eq('conversation_id', conversationId)
          .limit(200);

        if (partRes.error) {
          const msg = (partRes.error.message || '').toLowerCase();
          if (partRes.error.code === '42703' || msg.includes('group_role')) {
            partRes = (await admin
              .from('conversation_participants')
              .select(
                'user_id, joined_at, last_delivered_at, last_read_at, profiles (id, username, display_name, about, avatar_url, role, is_verified, is_official, account_type, last_seen_at, created_at)'
              )
              .eq('conversation_id', conversationId)
              .limit(200)) as typeof partRes;
          }
          if (partRes.error) {
            partRes = (await admin
              .from('conversation_participants')
              .select(
                'user_id, joined_at, last_read_at, profiles (id, username, display_name, about, avatar_url, last_seen_at, created_at)'
              )
              .eq('conversation_id', conversationId)
              .limit(200)) as typeof partRes;
          }
        }

        if (partRes.error) {
          res.status(500).json({ error: 'Katılımcılar yüklenemedi.' });
          return;
        }

        const rows = (partRes.data as unknown as RowShape[] | null) ?? [];
        const memberIds = Array.from(
          new Set(
            rows
              .map((r) => (typeof r.user_id === 'string' ? r.user_id : ''))
              .filter((id) => UUID_RE.test(id))
          )
        );

        const bannedIds = new Set<string>();
        if (memberIds.length > 0) {
          const bansRes = await admin
            .from('user_bans')
            .select('user_id, expires_at')
            .in('user_id', memberIds)
            .is('revoked_at', null);

          if (!bansRes.error) {
            const nowMs = Date.now();
            for (const ban of bansRes.data ?? []) {
              const uid = typeof ban.user_id === 'string' ? ban.user_id : '';
              if (!uid) continue;
              if (!ban.expires_at) {
                bannedIds.add(uid);
                continue;
              }
              const expMs = Date.parse(String(ban.expires_at));
              if (Number.isFinite(expMs) && expMs > nowMs) {
                bannedIds.add(uid);
              }
            }
          }
        }

        const members: Array<Record<string, unknown>> = [];
        const receipts: Array<Record<string, unknown>> = [];

        for (const row of rows) {
          const profRaw = Array.isArray(row.profiles)
            ? row.profiles[0]
            : row.profiles;
          const isBanned = bannedIds.has(row.user_id);
          const isDeleted = !profRaw || !profRaw.id;

          if (profRaw && typeof profRaw.id === 'string') {
            const isOfficial =
              Boolean(profRaw.is_official) ||
              profRaw.account_type === 'official';
            members.push({
              id: profRaw.id,
              displayName: String(profRaw.display_name || ''),
              username: String(profRaw.username || ''),
              avatarUrl:
                typeof profRaw.avatar_url === 'string'
                  ? profRaw.avatar_url
                  : null,
              about: typeof profRaw.about === 'string' ? profRaw.about : '',
              role:
                profRaw.role === 'admin' || profRaw.role === 'moderator'
                  ? profRaw.role
                  : 'user',
              isVerified: Boolean(profRaw.is_verified),
              isOfficial,
              accountType: isOfficial ? 'official' : 'standard',
              createdAt:
                typeof profRaw.created_at === 'string'
                  ? profRaw.created_at
                  : null,
              lastSeenAt:
                typeof profRaw.last_seen_at === 'string'
                  ? profRaw.last_seen_at
                  : null,
              isBanned,
              isDeleted,
            });
          }

          if (row.user_id) {
            receipts.push({
              userId: row.user_id,
              groupRole: row.group_role === 'co_admin' ? 'co_admin' : 'member',
              joinedAt: row.joined_at ?? null,
              lastDeliveredAt: row.last_delivered_at ?? row.last_read_at ?? null,
              lastReadAt: row.last_read_at ?? null,
            });
          }
        }

        members.sort((a, b) =>
          String(a.displayName || '').localeCompare(
            String(b.displayName || ''),
            'tr-TR'
          )
        );

        res.status(200).json({ members, receipts });
      } catch {
        res.status(500).json({ error: 'Katılımcılar yüklenirken hata oluştu.' });
      }
    }
  );
}
