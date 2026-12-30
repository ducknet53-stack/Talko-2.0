import type { Express, Request, Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdmin, requireAuthenticatedUser } from './supabaseAdmin.ts';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TR_VOWELS = new Set(['a', 'e', 'ı', 'i', 'o', 'ö', 'u', 'ü']);
const DIGIT_SUFFIX_META: Record<
  string,
  { lastVowel: string; endsWithVowel: boolean }
> = {
  '0': { lastVowel: 'ı', endsWithVowel: false },
  '1': { lastVowel: 'i', endsWithVowel: false },
  '2': { lastVowel: 'i', endsWithVowel: true },
  '3': { lastVowel: 'ü', endsWithVowel: false },
  '4': { lastVowel: 'ö', endsWithVowel: false },
  '5': { lastVowel: 'e', endsWithVowel: false },
  '6': { lastVowel: 'ı', endsWithVowel: true },
  '7': { lastVowel: 'i', endsWithVowel: true },
  '8': { lastVowel: 'i', endsWithVowel: false },
  '9': { lastVowel: 'u', endsWithVowel: false },
};

function getTurkishSuffixMeta(name: string): {
  lastVowel: string;
  endsWithVowel: boolean;
} {
  const clean = name.trim().toLocaleLowerCase('tr-TR');
  if (!clean) {
    return { lastVowel: 'i', endsWithVowel: false };
  }
  const lastChar = clean[clean.length - 1];
  if (lastChar in DIGIT_SUFFIX_META) {
    return DIGIT_SUFFIX_META[lastChar];
  }
  const endsWithVowel = TR_VOWELS.has(lastChar);
  let lastVowel = 'i';
  for (let i = clean.length - 1; i >= 0; i -= 1) {
    if (TR_VOWELS.has(clean[i])) {
      lastVowel = clean[i];
      break;
    }
  }
  return { lastVowel, endsWithVowel };
}

function formatAccusativeName(name: string): string {
  const clean = name.trim() || 'Kullanıcı';
  const { lastVowel, endsWithVowel } = getTurkishSuffixMeta(clean);
  if (lastVowel === 'a' || lastVowel === 'ı') {
    return `${clean}'${endsWithVowel ? 'yı' : 'ı'}`;
  }
  if (lastVowel === 'e' || lastVowel === 'i') {
    return `${clean}'${endsWithVowel ? 'yi' : 'i'}`;
  }
  if (lastVowel === 'o' || lastVowel === 'u') {
    return `${clean}'${endsWithVowel ? 'yu' : 'u'}`;
  }
  return `${clean}'${endsWithVowel ? 'yü' : 'ü'}`;
}

function formatGenitiveName(name: string): string {
  const clean = name.trim() || 'Kullanıcı';
  const { lastVowel, endsWithVowel } = getTurkishSuffixMeta(clean);
  if (lastVowel === 'a' || lastVowel === 'ı') {
    return `${clean}'${endsWithVowel ? 'nın' : 'ın'}`;
  }
  if (lastVowel === 'e' || lastVowel === 'i') {
    return `${clean}'${endsWithVowel ? 'nin' : 'in'}`;
  }
  if (lastVowel === 'o' || lastVowel === 'u') {
    return `${clean}'${endsWithVowel ? 'nun' : 'un'}`;
  }
  return `${clean}'${endsWithVowel ? 'nün' : 'ün'}`;
}

function isMissingColumnError(
  error: { code?: string; message?: string } | null | undefined,
  column?: string
): boolean {
  if (!error) return false;
  const msg = (error.message || '').toLowerCase();
  if (error.code === '42703' || error.code === 'PGRST204') {
    return true;
  }
  if (column && msg.includes(column.toLowerCase()) && msg.includes('does not exist')) {
    return true;
  }
  return false;
}

async function fetchDisplayName(
  admin: SupabaseClient,
  userId: string
): Promise<string> {
  const { data } = await admin
    .from('profiles')
    .select('display_name, username')
    .eq('id', userId)
    .maybeSingle();
  return (
    String(data?.display_name || '').trim() ||
    String(data?.username || '').trim() ||
    'Kullanıcı'
  );
}

async function insertSystemMessageBestEffort(
  admin: SupabaseClient,
  params: {
    conversationId: string;
    actorId: string;
    body: string;
    event: Record<string, unknown>;
  }
): Promise<boolean> {
  const cleanBody = params.body.trim().slice(0, 500);
  if (!cleanBody) return false;
  const { error } = await admin.from('messages').insert({
    conversation_id: params.conversationId,
    sender_id: params.actorId,
    body: cleanBody,
    message_type: 'system',
    is_ai_message: false,
    system_event: params.event,
  });
  if (error) {
    console.warn(
      '[groupManagement] system message skipped:',
      error.code || '',
      error.message
    );
    return false;
  }
  return true;
}

export function registerGroupManagementRoutes(app: Express): void {
  // Admin-only: assign or revoke co-admin role in a group
  app.post(
    '/api/groups/:conversationId/co-admin',
    async (req: Request, res: Response) => {
      const auth = await requireAuthenticatedUser(req);
      if (!auth.user) {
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

      const conversationId = String(req.params.conversationId || '').trim();
      const memberId =
        typeof req.body?.memberId === 'string' ? req.body.memberId.trim() : '';
      const makeCoAdmin = Boolean(req.body?.makeCoAdmin);

      if (!UUID_RE.test(conversationId) || !UUID_RE.test(memberId)) {
        res.status(400).json({ error: 'Geçersiz grup veya kullanıcı kimliği.' });
        return;
      }

      try {
        const { data: conv, error: convErr } = await admin
          .from('conversations')
          .select('id, is_group, created_by')
          .eq('id', conversationId)
          .maybeSingle();

        if (convErr || !conv || !conv.is_group) {
          res.status(404).json({ error: 'Grup sohbeti bulunamadı.' });
          return;
        }

        if (conv.created_by !== auth.user.id) {
          res.status(403).json({
            error:
              'Yardımcı yönetici rolünü yalnızca grup yöneticisi değiştirebilir.',
          });
          return;
        }

        const { data: actorPart } = await admin
          .from('conversation_participants')
          .select('user_id')
          .eq('conversation_id', conversationId)
          .eq('user_id', auth.user.id)
          .maybeSingle();

        if (!actorPart) {
          res.status(403).json({ error: 'Bu grubun üyesi değilsiniz.' });
          return;
        }

        if (memberId === auth.user.id || memberId === conv.created_by) {
          res.status(400).json({
            error: 'Grup yöneticisinin rolü bu işlemle değiştirilemez.',
          });
          return;
        }

        const { data: targetPart, error: targetErr } = await admin
          .from('conversation_participants')
          .select('user_id, group_role')
          .eq('conversation_id', conversationId)
          .eq('user_id', memberId)
          .maybeSingle();

        if (targetErr) {
          if (isMissingColumnError(targetErr, 'group_role')) {
            res.status(503).json({
              error:
                'Yardımcı yönetici özelliği için lütfen supabase/migrations/20261230_group_co_admin_and_system_messages.sql dosyasını Supabase SQL Editor üzerinden çalıştırın.',
            });
            return;
          }
          res.status(500).json({ error: 'Üye rolü kontrol edilemedi.' });
          return;
        }

        if (!targetPart) {
          res.status(404).json({ error: 'Kullanıcı bu grubun üyesi değil.' });
          return;
        }

        const nextRole: 'co_admin' | 'member' = makeCoAdmin
          ? 'co_admin'
          : 'member';

        if (targetPart.group_role === nextRole) {
          res.json({ ok: true, groupRole: nextRole });
          return;
        }

        const { error: updateErr } = await admin
          .from('conversation_participants')
          .update({ group_role: nextRole })
          .eq('conversation_id', conversationId)
          .eq('user_id', memberId);

        if (updateErr) {
          console.error('[groupManagement] co-admin update:', updateErr.message);
          res.status(500).json({ error: 'Rol güncellenemedi.' });
          return;
        }

        const [actorName, targetName] = await Promise.all([
          fetchDisplayName(admin, auth.user.id),
          fetchDisplayName(admin, memberId),
        ]);

        const body =
          nextRole === 'co_admin'
            ? `${actorName}, ${formatAccusativeName(targetName)} yardımcı yönetici yaptı`
            : `${actorName}, ${formatGenitiveName(targetName)} yardımcı yöneticiliğini aldı`;

        await Promise.all([
          insertSystemMessageBestEffort(admin, {
            conversationId,
            actorId: auth.user.id,
            body,
            event: {
              kind:
                nextRole === 'co_admin'
                  ? 'co_admin_promoted'
                  : 'co_admin_demoted',
              actor_id: auth.user.id,
              actor_name: actorName,
              target_id: memberId,
              target_name: targetName,
            },
          }),
          admin
            .from('conversations')
            .update({ updated_at: new Date().toISOString() })
            .eq('id', conversationId),
        ]);

        res.json({ ok: true, groupRole: nextRole });
      } catch (err) {
        console.error(
          '[groupManagement] co-admin exception:',
          (err as Error)?.message
        );
        res.status(500).json({ error: 'Rol değişikliği sırasında hata oluştu.' });
      }
    }
  );

  // Admin can kick anyone (except self); co-admin can kick ONLY regular members
  app.post(
    '/api/groups/:conversationId/remove-member',
    async (req: Request, res: Response) => {
      const auth = await requireAuthenticatedUser(req);
      if (!auth.user) {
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

      const conversationId = String(req.params.conversationId || '').trim();
      const memberId =
        typeof req.body?.memberId === 'string' ? req.body.memberId.trim() : '';

      if (!UUID_RE.test(conversationId) || !UUID_RE.test(memberId)) {
        res.status(400).json({ error: 'Geçersiz grup veya kullanıcı kimliği.' });
        return;
      }

      if (memberId === auth.user.id) {
        res.status(400).json({
          error: 'Gruptan çıkmak için ayrılma seçeneğini kullanın.',
        });
        return;
      }

      try {
        const { data: conv, error: convErr } = await admin
          .from('conversations')
          .select('id, is_group, created_by')
          .eq('id', conversationId)
          .maybeSingle();

        if (convErr || !conv || !conv.is_group) {
          res.status(404).json({ error: 'Grup sohbeti bulunamadı.' });
          return;
        }

        let hasRoleColumn = true;
        let actorRes = await admin
          .from('conversation_participants')
          .select('user_id, group_role')
          .eq('conversation_id', conversationId)
          .eq('user_id', auth.user.id)
          .maybeSingle();

        if (actorRes.error && isMissingColumnError(actorRes.error, 'group_role')) {
          hasRoleColumn = false;
          actorRes = (await admin
            .from('conversation_participants')
            .select('user_id')
            .eq('conversation_id', conversationId)
            .eq('user_id', auth.user.id)
            .maybeSingle()) as typeof actorRes;
        }

        if (!actorRes.data) {
          res.status(403).json({ error: 'Bu grubun üyesi değilsiniz.' });
          return;
        }

        const isAdmin = conv.created_by === auth.user.id;
        const actorRole = hasRoleColumn
          ? String(actorRes.data.group_role || 'member')
          : 'member';

        if (!isAdmin && actorRole !== 'co_admin') {
          res.status(403).json({
            error:
              'Üye çıkarmak için grup yöneticisi veya yardımcı yönetici yetkisi gereklidir.',
          });
          return;
        }

        let targetRes = await admin
          .from('conversation_participants')
          .select('user_id, group_role')
          .eq('conversation_id', conversationId)
          .eq('user_id', memberId)
          .maybeSingle();

        if (targetRes.error && isMissingColumnError(targetRes.error, 'group_role')) {
          targetRes = (await admin
            .from('conversation_participants')
            .select('user_id')
            .eq('conversation_id', conversationId)
            .eq('user_id', memberId)
            .maybeSingle()) as typeof targetRes;
        }

        if (!targetRes.data) {
          res.status(404).json({ error: 'Kullanıcı bu grubun üyesi değil.' });
          return;
        }

        const targetRole = hasRoleColumn
          ? String(targetRes.data.group_role || 'member')
          : 'member';

        if (!isAdmin) {
          if (memberId === conv.created_by) {
            res.status(403).json({
              error: 'Yardımcı yöneticiler grup yöneticisini gruptan çıkaramaz.',
            });
            return;
          }
          if (targetRole === 'co_admin') {
            res.status(403).json({
              error:
                'Yardımcı yöneticiler başka bir yardımcı yöneticiyi gruptan çıkaramaz.',
            });
            return;
          }
        }

        const [actorName, targetName] = await Promise.all([
          fetchDisplayName(admin, auth.user.id),
          fetchDisplayName(admin, memberId),
        ]);

        const { error: delErr } = await admin
          .from('conversation_participants')
          .delete()
          .eq('conversation_id', conversationId)
          .eq('user_id', memberId);

        if (delErr) {
          console.error('[groupManagement] remove member:', delErr.message);
          res.status(500).json({ error: 'Üye gruptan çıkarılamadı.' });
          return;
        }

        await Promise.all([
          insertSystemMessageBestEffort(admin, {
            conversationId,
            actorId: auth.user.id,
            body: `${actorName}, ${formatAccusativeName(targetName)} gruptan attı`,
            event: {
              kind: 'member_removed',
              actor_id: auth.user.id,
              actor_name: actorName,
              target_id: memberId,
              target_name: targetName,
            },
          }),
          admin
            .from('conversations')
            .update({ updated_at: new Date().toISOString() })
            .eq('id', conversationId),
        ]);

        res.json({ ok: true });
      } catch (err) {
        console.error(
          '[groupManagement] remove member exception:',
          (err as Error)?.message
        );
        res.status(500).json({ error: 'Üye çıkarılırken hata oluştu.' });
      }
    }
  );
}
