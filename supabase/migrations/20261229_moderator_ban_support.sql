-- =====================================================================
-- TALKO — MODERATÖR BAN / BAN KALDIRMA DESTEĞİ
--
-- Özellikler:
-- 1. Idempotent (tekrar çalıştırıldığında hata vermez).
-- 2. Mevcut user_bans tablosunu ve ban koruma mekanizmasını kullanır
--    (banlı kullanıcı giriş yapamaz, mesaj atamaz, dizinde görünmez).
-- 3. Mevcut admin_ban_user, admin_unban_user, moderation_mute_user ve
--    moderation_unmute_user fonksiyonlarını değiştirmez.
-- 4. Moderatörler yalnızca standart kullanıcıları (role = 'user', resmî
--    olmayan hesaplar) banlayabilir ve banlarını kaldırabilir.
--    Kendilerini, yöneticileri, diğer moderatörleri ve resmî hesapları
--    banlayamazlar.
-- 5. Tüm işlemler audit_logs tablosuna kaydedilir ve staff_list_audit_logs
--    moderatörlerin kendi ban/ban kaldırma kayıtlarını görmesini sağlar.
-- =====================================================================

-- 1. Moderatör & Yönetici banlama RPC'si (süresiz veya isteğe bağlı süreli)
create or replace function public.moderation_ban_user(
  p_user_id uuid,
  p_reason text,
  p_duration_minutes integer default null
)
returns public.user_bans
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid;
  v_actor_role text;
  v_target_role text;
  v_target_official boolean;
  v_reason text;
  v_expires_at timestamptz;
  v_ban public.user_bans;
begin
  v_actor := auth.uid();
  if v_actor is null or public.is_user_banned(v_actor) then
    raise exception 'Ban işlemi için geçerli ve aktif bir oturum gereklidir.';
  end if;

  v_actor_role := public.get_user_role(v_actor);
  if v_actor_role not in ('admin', 'moderator') then
    raise exception 'Kullanıcı banlama yetkisi yalnızca yönetici ve moderatöre aittir.';
  end if;

  if p_user_id is null or p_user_id = v_actor then
    raise exception 'Kendi hesabınızı banlayamazsınız.';
  end if;

  select role, is_official
  into v_target_role, v_target_official
  from public.profiles
  where id = p_user_id;

  if v_target_role is null then
    raise exception 'Kullanıcı bulunamadı.';
  end if;

  if v_target_role = 'admin' or coalesce(v_target_official, false) then
    raise exception 'Yönetici veya resmî hesap banlanamaz.';
  end if;

  if v_actor_role = 'moderator' and v_target_role = 'moderator' then
    raise exception 'Moderatörler başka bir moderatörü banlayamaz.';
  end if;

  v_reason := trim(coalesce(p_reason, ''));
  if char_length(v_reason) < 1 or char_length(v_reason) > 500 then
    raise exception 'Ban nedeni 1 ile 500 karakter arasında olmalıdır.';
  end if;

  if p_duration_minutes is not null and (p_duration_minutes <= 0 or p_duration_minutes > 525600) then
    raise exception 'Ban süresi geçerli bir pozitif değer olmalıdır.';
  end if;

  v_expires_at := case
    when p_duration_minutes is not null then now() + make_interval(mins => p_duration_minutes)
    else null
  end;

  update public.user_bans
  set revoked_at = now(), revoked_by = v_actor
  where user_id = p_user_id
    and revoked_at is null
    and (expires_at is null or expires_at > now());

  insert into public.user_bans (
    user_id,
    banned_by,
    reason,
    duration_minutes,
    expires_at
  )
  values (
    p_user_id,
    v_actor,
    v_reason,
    p_duration_minutes,
    v_expires_at
  )
  returning * into v_ban;

  update public.profiles
  set updated_at = now()
  where id = p_user_id;

  update public.conversations c
  set updated_at = now()
  where c.is_group = false
    and exists (
      select 1
      from public.conversation_participants cp
      where cp.conversation_id = c.id
        and cp.user_id = p_user_id
    );

  insert into public.audit_logs (
    event_type,
    actor_id,
    target_user_id,
    metadata
  )
  values (
    'user_banned',
    v_actor,
    p_user_id,
    jsonb_build_object(
      'reason', v_reason,
      'duration_minutes', p_duration_minutes,
      'is_permanent', (v_expires_at is null),
      'expires_at', v_expires_at
    )
  );

  return v_ban;
end;
$$;

revoke all on function public.moderation_ban_user(uuid, text, integer) from public;
grant execute on function public.moderation_ban_user(uuid, text, integer) to authenticated;

-- 2. Moderatör & Yönetici ban kaldırma RPC'si
create or replace function public.moderation_unban_user(
  p_user_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid;
  v_actor_role text;
  v_target_role text;
  v_target_official boolean;
  v_count integer := 0;
begin
  v_actor := auth.uid();
  if v_actor is null or public.is_user_banned(v_actor) then
    raise exception 'Ban kaldırma işlemi için geçerli ve aktif bir oturum gereklidir.';
  end if;

  v_actor_role := public.get_user_role(v_actor);
  if v_actor_role not in ('admin', 'moderator') then
    raise exception 'Ban kaldırma yetkisi yalnızca yönetici ve moderatöre aittir.';
  end if;

  if p_user_id is null then
    raise exception 'Geçersiz kullanıcı kimliği.';
  end if;

  select role, is_official
  into v_target_role, v_target_official
  from public.profiles
  where id = p_user_id;

  if v_target_role is null then
    raise exception 'Kullanıcı bulunamadı.';
  end if;

  if v_actor_role = 'moderator' and (
    v_target_role in ('admin', 'moderator')
    or coalesce(v_target_official, false)
  ) then
    raise exception 'Moderatörler yalnızca standart kullanıcıların banını kaldırabilir.';
  end if;

  update public.user_bans
  set
    revoked_at = now(),
    revoked_by = v_actor
  where user_id = p_user_id
    and revoked_at is null
    and (expires_at is null or expires_at > now());

  get diagnostics v_count = row_count;
  if v_count = 0 then
    raise exception 'Kullanıcı için aktif bir ban kaydı bulunamadı.';
  end if;

  update public.profiles
  set updated_at = now()
  where id = p_user_id;

  update public.conversations c
  set updated_at = now()
  where c.is_group = false
    and exists (
      select 1
      from public.conversation_participants cp
      where cp.conversation_id = c.id
        and cp.user_id = p_user_id
    );

  insert into public.audit_logs (
    event_type,
    actor_id,
    target_user_id,
    metadata
  )
  values (
    'user_unbanned',
    v_actor,
    p_user_id,
    jsonb_build_object('revoked_at', now())
  );

  return true;
end;
$$;

revoke all on function public.moderation_unban_user(uuid) from public;
grant execute on function public.moderation_unban_user(uuid) to authenticated;

-- 3. staff_list_audit_logs: moderatörler kendi ban/ban kaldırma kayıtlarını da görebilsin
create or replace function public.staff_list_audit_logs(
  p_limit integer default 150,
  p_event_type text default null
)
returns table (
  id uuid,
  event_type text,
  actor_id uuid,
  actor_name text,
  actor_username text,
  actor_role text,
  target_user_id uuid,
  target_name text,
  target_username text,
  conversation_id uuid,
  target_message_id uuid,
  metadata jsonb,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_is_admin boolean;
  v_safe_limit integer;
  v_clean_event text;
begin
  v_user := auth.uid();
  if not public.is_app_staff(v_user) then
    raise exception 'Denetim kayıtlarını görüntülemek için yetki gereklidir.';
  end if;

  v_is_admin := public.is_app_admin(v_user);
  v_safe_limit := least(greatest(coalesce(p_limit, 150), 1), 300);
  v_clean_event := nullif(trim(coalesce(p_event_type, '')), '');

  return query
  select
    l.id,
    l.event_type,
    l.actor_id,
    coalesce(ap.display_name, 'Sistem') as actor_name,
    coalesce(ap.username, '') as actor_username,
    coalesce(ap.role, 'user') as actor_role,
    l.target_user_id,
    tp.display_name as target_name,
    tp.username as target_username,
    l.conversation_id,
    l.target_message_id,
    l.metadata,
    l.created_at
  from public.audit_logs l
  left join public.profiles ap on ap.id = l.actor_id
  left join public.profiles tp on tp.id = l.target_user_id
  where (v_clean_event is null or l.event_type = v_clean_event)
    and (
      v_is_admin
      or (
        l.actor_id = v_user
        and l.event_type in (
          'user_banned',
          'user_unbanned',
          'user_muted',
          'user_unmuted',
          'report_created',
          'report_reviewed'
        )
      )
    )
  order by l.created_at desc
  limit v_safe_limit;
end;
$$;

revoke all on function public.staff_list_audit_logs(integer, text) from public;
grant execute on function public.staff_list_audit_logs(integer, text) to authenticated;
