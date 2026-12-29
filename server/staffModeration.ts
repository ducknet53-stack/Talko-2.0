import type { Express, Request, Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdmin, requireStaffUser } from './supabaseAdmin.ts';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_REASON_LEN = 500;
const MAX_BAN_MINUTES = 525600; // 1 year cap for timed bans

async function touchUserDmConversations(
  admin: SupabaseClient,
  userId: string,
  nowIso: string
): Promise<void> {
  try {
    const { data: participations } = await admin
      .from('conversation_participants')
      .select('conversation_id')
      .eq('user_id', userId)
      .limit(200);

    const convIds = Array.from(
      new Set(
        (participations ?? [])
          .map((row) => String(row.conversation_id || ''))
          .filter((id) => UUID_RE.test(id))
      )
    );
    if (convIds.length === 0) return;

    await admin
      .from('conversations')
      .update({ updated_at: nowIso })
      .in('id', convIds)
      .eq('is_group', false);
  } catch {
    // Non-fatal realtime hint
  }
}

export function registerStaffModerationRoutes(app: Express): void {
  // Moderator / Admin ban user using existing public.user_bans table
  app.post(
    '/api/staff/moderation/ban',
    async (req: Request, res: Response) => {
      const auth = await requireStaffUser(req);
      if (!auth.user || !auth.role) {
        res.status(auth.status).json({ error: auth.error });
        return;
      }

      const admin = getSupabaseAdmin();
      if (!admin) {
        res
          .status(503)
          .json({ error: 'Sunucu veritabanı bağlantısı hazır değil.' });
        return;
      }

      const targetUserId =
        typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
      const rawReason =
        typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
      const rawDuration = req.body?.durationMinutes;

      if (!UUID_RE.test(targetUserId)) {
        res.status(400).json({ error: 'Geçersiz kullanıcı kimliği.' });
        return;
      }

      if (targetUserId === auth.user.id) {
        res.status(400).json({ error: 'Kendi hesabınızı banlayamazsınız.' });
        return;
      }

      if (!rawReason || rawReason.length > MAX_REASON_LEN) {
        res
          .status(400)
          .json({ error: 'Ban nedeni 1 ile 500 karakter arasında olmalıdır.' });
        return;
      }

      let durationMinutes: number | null = null;
      if (rawDuration !== null && rawDuration !== undefined) {
        if (
          typeof rawDuration !== 'number' ||
          !Number.isInteger(rawDuration) ||
          rawDuration <= 0 ||
          rawDuration > MAX_BAN_MINUTES
        ) {
          res
            .status(400)
            .json({ error: 'Ban süresi geçerli bir pozitif değer olmalıdır.' });
          return;
        }
        durationMinutes = rawDuration;
      }

      try {
        const { data: targetProfile, error: profileErr } = await admin
          .from('profiles')
          .select('id, role, is_official')
          .eq('id', targetUserId)
          .maybeSingle();

        if (profileErr || !targetProfile) {
          res.status(404).json({ error: 'Kullanıcı bulunamadı.' });
          return;
        }

        if (targetProfile.role === 'admin' || targetProfile.is_official) {
          res
            .status(403)
            .json({ error: 'Yönetici veya resmî hesap banlanamaz.' });
          return;
        }

        if (
          auth.role === 'moderator' &&
          targetProfile.role === 'moderator'
        ) {
          res
            .status(403)
            .json({ error: 'Moderatörler başka bir moderatörü banlayamaz.' });
          return;
        }

        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();
        const expiresAtIso =
          durationMinutes !== null
            ? new Date(nowMs + durationMinutes * 60_000).toISOString()
            : null;

        // Revoke any existing active bans first so only one active ban remains
        await admin
          .from('user_bans')
          .update({ revoked_at: nowIso, revoked_by: auth.user.id })
          .eq('user_id', targetUserId)
          .is('revoked_at', null)
          .or(`expires_at.is.null,expires_at.gt.${nowIso}`);

        const { data: insertedBan, error: insertErr } = await admin
          .from('user_bans')
          .insert({
            user_id: targetUserId,
            banned_by: auth.user.id,
            reason: rawReason,
            duration_minutes: durationMinutes,
            expires_at: expiresAtIso,
          })
          .select('id, user_id, reason, duration_minutes, expires_at, created_at')
          .single();

        if (insertErr || !insertedBan) {
          console.error('[staffModeration] ban insert error:', insertErr?.message);
          res.status(500).json({ error: 'Kullanıcı banlanamadı.' });
          return;
        }

        await Promise.all([
          admin
            .from('profiles')
            .update({ updated_at: nowIso })
            .eq('id', targetUserId),
          touchUserDmConversations(admin, targetUserId, nowIso),
          admin.from('audit_logs').insert({
            event_type: 'user_banned',
            actor_id: auth.user.id,
            target_user_id: targetUserId,
            metadata: {
              reason: rawReason,
              duration_minutes: durationMinutes,
              is_permanent: expiresAtIso === null,
              expires_at: expiresAtIso,
            },
          }),
        ]);

        res.json({ ok: true, ban: insertedBan });
      } catch (err) {
        console.error('[staffModeration] ban exception:', (err as Error)?.message);
        res.status(500).json({ error: 'Ban işlemi sırasında hata oluştu.' });
      }
    }
  );

  // Moderator / Admin unban user using existing public.user_bans table
  app.post(
    '/api/staff/moderation/unban',
    async (req: Request, res: Response) => {
      const auth = await requireStaffUser(req);
      if (!auth.user || !auth.role) {
        res.status(auth.status).json({ error: auth.error });
        return;
      }

      const admin = getSupabaseAdmin();
      if (!admin) {
        res
          .status(503)
          .json({ error: 'Sunucu veritabanı bağlantısı hazır değil.' });
        return;
      }

      const targetUserId =
        typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';

      if (!UUID_RE.test(targetUserId)) {
        res.status(400).json({ error: 'Geçersiz kullanıcı kimliği.' });
        return;
      }

      try {
        const { data: targetProfile, error: profileErr } = await admin
          .from('profiles')
          .select('id, role, is_official')
          .eq('id', targetUserId)
          .maybeSingle();

        if (profileErr || !targetProfile) {
          res.status(404).json({ error: 'Kullanıcı bulunamadı.' });
          return;
        }

        if (
          auth.role === 'moderator' &&
          (targetProfile.role === 'admin' ||
            targetProfile.role === 'moderator' ||
            targetProfile.is_official)
        ) {
          res.status(403).json({
            error:
              'Moderatörler yalnızca standart kullanıcıların banını kaldırabilir.',
          });
          return;
        }

        const nowIso = new Date().toISOString();
        const { data: updatedRows, error: updateErr } = await admin
          .from('user_bans')
          .update({ revoked_at: nowIso, revoked_by: auth.user.id })
          .eq('user_id', targetUserId)
          .is('revoked_at', null)
          .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
          .select('id');

        if (updateErr) {
          console.error('[staffModeration] unban error:', updateErr.message);
          res.status(500).json({ error: 'Ban kaldırılamadı.' });
          return;
        }

        if (!updatedRows || updatedRows.length === 0) {
          res
            .status(404)
            .json({ error: 'Kullanıcı için aktif bir ban kaydı bulunamadı.' });
          return;
        }

        await Promise.all([
          admin
            .from('profiles')
            .update({ updated_at: nowIso })
            .eq('id', targetUserId),
          touchUserDmConversations(admin, targetUserId, nowIso),
          admin.from('audit_logs').insert({
            event_type: 'user_unbanned',
            actor_id: auth.user.id,
            target_user_id: targetUserId,
            metadata: {
              revoked_at: nowIso,
            },
          }),
        ]);

        res.json({ ok: true });
      } catch (err) {
        console.error(
          '[staffModeration] unban exception:',
          (err as Error)?.message
        );
        res
          .status(500)
          .json({ error: 'Ban kaldırma sırasında hata oluştu.' });
      }
    }
  );
}
