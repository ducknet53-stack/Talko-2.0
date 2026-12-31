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
}
