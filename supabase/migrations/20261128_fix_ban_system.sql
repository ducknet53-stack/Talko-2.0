-- =====================================================================
-- TALKO — BAN SİSTEMİ DÜZELTMESİ (RLS + RPC + REALTIME + DİZİN KORUMASI)
--
-- Özellikler:
-- 1. Idempotent (tekrar çalıştırıldığında hata vermez).
-- 2. Eski mesajları veya konuşma kayıtlarını ASLA silmez.
-- 3. Banlı kullanıcılar normal kullanıcı listesinde görünmez (yetkililer dahil
--    normal dizin görünümünde gizlenir; yalnızca yönetim/moderasyon panellerinde görünür).
-- 4. Banlı hesapla daha önce DM başlatmış kullanıcılar da ona mesaj gönderemez;
--    banlı hesap da kimseye mesaj/DM gönderemez (RLS + Storage + RPC).
-- 5. Ban kaldırıldığında kullanıcı dizine geri döner ve DM erişimi yeniden açılır.
-- =====================================================================

-- 1. DM alıcısının banlı olup olmadığını kontrol eden yardımcı fonksiyon
create or replace function public.is_dm_recipient_banned(
  check_conversation_id uuid,
  sender_user_id uuid default auth.uid()
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    check_conversation_id is not null
    and sender_user_id is not null
    and exists (
      select 1
      from public.conversations c
      join public.conversation_participants cp
        on cp.conversation_id = c.id
      where c.id = check_conversation_id
        and c.is_group = false
        and cp.user_id <> sender_user_id
        and public.is_user_banned(cp.user_id)
    );
$$;

revoke all on function public.is_dm_recipient_banned(uuid, uuid) from public;
grant execute on function public.is_dm_recipient_banned(uuid, uuid) to authenticated;

-- 2. Normal kullanıcı dizini RPC'si (banlı kullanıcılar hiçbir kullanıcı listesinde görünmez)
create or replace function public.list_directory_profiles()
returns table (
  id uuid,
  username text,
  display_name text,
  about text,
  avatar_url text,
  role text,
  is_verified boolean,
  last_seen_at timestamptz,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user uuid;
begin
  v_user := auth.uid();
  if v_user is null or public.is_user_banned(v_user) then
    return;
  end if;

  return query
  select
    p.id,
    p.username,
    p.display_name,
    p.about,
    p.avatar_url,
    p.role,
    p.is_verified,
    p.last_seen_at,
    p.created_at
  from public.profiles p
  where p.id <> v_user
    and not public.is_user_banned(p.id)
  order by p.display_name asc
  limit 100;
end;
$$;

revoke all on function public.list_directory_profiles() from public;
grant execute on function public.list_directory_profiles() to authenticated;

-- 3. list_my_conversations: eski DM/grup kayıtlarını korur, karşı tarafın ban durumunu (other_is_banned) bildirir
drop function if exists public.list_my_conversations();
create or replace function public.list_my_conversations()
returns table (
  conversation_id uuid,
  is_group boolean,
  title text,
  avatar_url text,
  other_user_id uuid,
  other_display_name text,
  other_username text,
  other_avatar_url text,
  other_about text,
  other_last_seen_at timestamptz,
  other_is_verified boolean,
  other_is_banned boolean,
  last_message_text text,
  last_message_at timestamptz,
  last_message_sender_id uuid,
  unread_count bigint
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    c.id as conversation_id,
    c.is_group,
    c.title,
    c.avatar_url,
    other_profile.id as other_user_id,
    other_profile.display_name as other_display_name,
    other_profile.username as other_username,
    other_profile.avatar_url as other_avatar_url,
    other_profile.about as other_about,
    other_profile.last_seen_at as other_last_seen_at,
    coalesce(other_profile.is_verified, false) as other_is_verified,
    coalesce(other_profile.is_banned, false) as other_is_banned,
    c.last_message_text,
    c.last_message_at,
    c.last_message_sender_id,
    (
      select count(*)
      from public.messages m
      where m.conversation_id = c.id
        and m.sender_id <> auth.uid()
        and m.created_at > my_cp.last_read_at
    ) as unread_count
  from public.conversation_participants my_cp
  join public.conversations c
    on c.id = my_cp.conversation_id
  left join lateral (
    select
      cp2.user_id as id,
      public.is_user_banned(cp2.user_id) as is_banned,
      p.display_name,
      p.username,
      p.avatar_url,
      p.about,
      case
        when public.is_user_banned(cp2.user_id) then null
        else p.last_seen_at
      end as last_seen_at,
      case
        when public.is_user_banned(cp2.user_id) then false
        else coalesce(p.is_verified, false)
      end as is_verified
    from public.conversation_participants cp2
    left join public.profiles p
      on p.id = cp2.user_id
    where cp2.conversation_id = c.id
      and cp2.user_id <> auth.uid()
    limit 1
  ) other_profile
    on not c.is_group
  where my_cp.user_id = auth.uid()
    and not public.is_user_banned(auth.uid())
    and (c.last_message_at is not null or c.is_group = true)
  order by coalesce(c.last_message_at, c.created_at) desc;
$$;

revoke all on function public.list_my_conversations() from public;
grant execute on function public.list_my_conversations() to authenticated;

-- 4. DM ve mesajlaşma RPC'lerinde gönderen + alıcı ban kontrolleri
create or replace function public.get_or_create_direct_conversation(
  p_recipient_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sender uuid;
  v_direct_key text;
  v_conv_id uuid;
begin
  v_sender := auth.uid();
  if v_sender is null then
    raise exception 'Oturum doğrulanamadı.';
  end if;

  if public.is_user_banned(v_sender) then
    raise exception 'Hesabınız banlandığı için sohbet başlatamazsınız.';
  end if;

  if p_recipient_id is null or p_recipient_id = v_sender then
    raise exception 'Geçersiz alıcı kullanıcı.';
  end if;

  if not exists (select 1 from public.profiles where id = p_recipient_id) then
    raise exception 'Alıcı kullanıcı profili bulunamadı.';
  end if;

  if public.is_user_banned(p_recipient_id) then
    raise exception 'Bu kullanıcı banlandığı için mesaj gönderilemez.';
  end if;

  v_direct_key := least(v_sender::text, p_recipient_id::text)
    || ':' ||
    greatest(v_sender::text, p_recipient_id::text);

  insert into public.conversations (is_group, direct_key, created_by)
  values (false, v_direct_key, v_sender)
  on conflict (direct_key) do update
    set updated_at = now()
  returning id into v_conv_id;

  insert into public.conversation_participants (
    conversation_id,
    user_id,
    last_delivered_at,
    last_read_at
  )
  values
    (v_conv_id, v_sender, now(), now()),
    (v_conv_id, p_recipient_id, '1970-01-01T00:00:00Z'::timestamptz, '1970-01-01T00:00:00Z'::timestamptz)
  on conflict (conversation_id, user_id) do nothing;

  return v_conv_id;
end;
$$;

revoke all on function public.get_or_create_direct_conversation(uuid) from public;
grant execute on function public.get_or_create_direct_conversation(uuid) to authenticated;

create or replace function public.send_direct_message(
  p_recipient_id uuid,
  p_body text default '',
  p_message_type text default 'text',
  p_media_path text default null,
  p_media_mime text default null,
  p_media_size bigint default null,
  p_media_url text default null
)
returns public.messages
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sender uuid;
  v_trimmed_body text;
  v_clean_type text;
  v_clean_path text;
  v_clean_url text;
  v_conv_id uuid;
  v_message public.messages;
begin
  v_sender := auth.uid();
  if v_sender is null then
    raise exception 'Oturum doğrulanamadı.';
  end if;

  if public.is_user_banned(v_sender) then
    raise exception 'Hesabınız banlandığı için mesaj gönderemezsiniz.';
  end if;

  if public.is_user_muted(v_sender) then
    raise exception 'Hesabınız susturulduğu için mesaj gönderemezsiniz.';
  end if;

  if p_recipient_id is not null and public.is_user_banned(p_recipient_id) then
    raise exception 'Bu kullanıcı banlandığı için mesaj gönderilemez.';
  end if;

  v_clean_type := coalesce(nullif(trim(p_message_type), ''), 'text');
  if v_clean_type not in ('text', 'image') then
    raise exception 'Geçersiz mesaj türü.';
  end if;

  v_trimmed_body := trim(coalesce(p_body, ''));
  if char_length(v_trimmed_body) > 4000 then
    raise exception 'Mesaj en fazla 4000 karakter olabilir.';
  end if;

  v_clean_path := nullif(trim(coalesce(p_media_path, '')), '');
  v_clean_url := nullif(trim(coalesce(p_media_url, '')), '');

  if v_clean_type = 'text' and char_length(v_trimmed_body) < 1 then
    raise exception 'Mesaj boş olamaz.';
  end if;

  if v_clean_type = 'image' and v_clean_path is null and v_clean_url is null then
    raise exception 'Görsel bilgisi eksik.';
  end if;

  v_conv_id := public.get_or_create_direct_conversation(p_recipient_id);

  if public.is_dm_recipient_banned(v_conv_id, v_sender) then
    raise exception 'Bu kullanıcı banlandığı için mesaj gönderilemez.';
  end if;

  insert into public.messages (
    conversation_id,
    sender_id,
    body,
    message_type,
    media_path,
    media_url,
    media_mime,
    media_size
  )
  values (
    v_conv_id,
    v_sender,
    v_trimmed_body,
    v_clean_type,
    v_clean_path,
    v_clean_url,
    nullif(trim(coalesce(p_media_mime, '')), ''),
    p_media_size
  )
  returning * into v_message;

  return v_message;
end;
$$;

revoke all on function public.send_direct_message(uuid, text, text, text, text, bigint, text) from public;
grant execute on function public.send_direct_message(uuid, text, text, text, text, bigint, text) to authenticated;

create or replace function public.edit_message(
  p_message_id uuid,
  p_body text
)
returns public.messages
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_msg public.messages;
  v_updated public.messages;
  v_trimmed_body text;
  v_latest_id uuid;
  v_preview text;
begin
  v_user := auth.uid();
  if v_user is null then
    raise exception 'Oturum doğrulanamadı.';
  end if;

  if public.is_user_banned(v_user) then
    raise exception 'Hesabınız banlandığı için mesaj düzenleyemezsiniz.';
  end if;

  if public.is_user_muted(v_user) then
    raise exception 'Hesabınız susturulduğu için mesaj düzenleyemezsiniz.';
  end if;

  if p_message_id is null then
    raise exception 'Geçersiz mesaj kimliği.';
  end if;

  select *
  into v_msg
  from public.messages
  where id = p_message_id
  for update;

  if v_msg.id is null or not public.is_conversation_member(v_msg.conversation_id, v_user) then
    raise exception 'Mesaj bulunamadı veya bu sohbete erişim yetkiniz yok.';
  end if;

  if public.is_dm_recipient_banned(v_msg.conversation_id, v_user) then
    raise exception 'Karşı taraf banlandığı için bu sohbette mesaj düzenlenemez.';
  end if;

  if v_msg.sender_id <> v_user then
    raise exception 'Yalnızca kendi gönderdiğiniz mesajları düzenleyebilirsiniz.';
  end if;

  if v_msg.deleted_at is not null then
    raise exception 'Silinmiş mesaj düzenlenemez.';
  end if;

  v_trimmed_body := trim(coalesce(p_body, ''));
  if char_length(v_trimmed_body) > 4000 then
    raise exception 'Mesaj en fazla 4000 karakter olabilir.';
  end if;

  if v_msg.message_type = 'text' and char_length(v_trimmed_body) < 1 then
    raise exception 'Mesaj boş olamaz.';
  end if;

  if v_trimmed_body = v_msg.body then
    return v_msg;
  end if;

  update public.messages
  set
    body = v_trimmed_body,
    edited_at = now()
  where id = p_message_id
  returning * into v_updated;

  select m.id
  into v_latest_id
  from public.messages m
  where m.conversation_id = v_updated.conversation_id
  order by m.created_at desc, m.id desc
  limit 1;

  if v_latest_id = v_updated.id then
    if v_updated.message_type = 'image' then
      if char_length(v_updated.body) > 0 then
        v_preview := left('📷 ' || v_updated.body, 200);
      else
        v_preview := '📷 Fotoğraf';
      end if;
    else
      v_preview := left(v_updated.body, 200);
    end if;

    update public.conversations
    set
      last_message_text = v_preview,
      updated_at = now()
    where id = v_updated.conversation_id;
  end if;

  return v_updated;
end;
$$;

revoke all on function public.edit_message(uuid, text) from public;
grant execute on function public.edit_message(uuid, text) to authenticated;

create or replace function public.delete_message_for_everyone(
  p_message_id uuid
)
returns public.messages
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_msg public.messages;
  v_updated public.messages;
  v_latest_id uuid;
begin
  v_user := auth.uid();
  if v_user is null then
    raise exception 'Oturum doğrulanamadı.';
  end if;

  if public.is_user_banned(v_user) then
    raise exception 'Hesabınız banlandığı için mesaj silemezsiniz.';
  end if;

  if p_message_id is null then
    raise exception 'Geçersiz mesaj kimliği.';
  end if;

  select *
  into v_msg
  from public.messages
  where id = p_message_id
  for update;

  if v_msg.id is null or not public.is_conversation_member(v_msg.conversation_id, v_user) then
    raise exception 'Mesaj bulunamadı veya bu sohbete erişim yetkiniz yok.';
  end if;

  if public.is_dm_recipient_banned(v_msg.conversation_id, v_user) then
    raise exception 'Karşı taraf banlandığı için bu sohbette mesaj işlemi yapılamaz.';
  end if;

  if v_msg.sender_id <> v_user then
    raise exception 'Yalnızca kendi gönderdiğiniz mesajları herkesten silebilirsiniz.';
  end if;

  if v_msg.deleted_at is not null then
    return v_msg;
  end if;

  update public.messages
  set
    body = '',
    media_path = null,
    media_url = null,
    media_mime = null,
    media_size = null,
    deleted_at = now(),
    deleted_by = v_user
  where id = p_message_id
  returning * into v_updated;

  select m.id
  into v_latest_id
  from public.messages m
  where m.conversation_id = v_updated.conversation_id
  order by m.created_at desc, m.id desc
  limit 1;

  if v_latest_id = v_updated.id then
    update public.conversations
    set
      last_message_text = 'Bu mesaj silindi',
      updated_at = now()
    where id = v_updated.conversation_id;
  end if;

  return v_updated;
end;
$$;

revoke all on function public.delete_message_for_everyone(uuid) from public;
grant execute on function public.delete_message_for_everyone(uuid) to authenticated;

create or replace function public.mark_conversations_delivered(
  p_conversation_ids uuid[]
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_updated integer := 0;
  v_now timestamptz := now();
begin
  v_user := auth.uid();
  if v_user is null then
    raise exception 'Oturum doğrulanamadı.';
  end if;

  if public.is_user_banned(v_user) then
    return 0;
  end if;

  if coalesce(array_length(p_conversation_ids, 1), 0) = 0 then
    return 0;
  end if;

  update public.conversation_participants cp
  set last_delivered_at = greatest(
    cp.last_delivered_at,
    v_now,
    coalesce(c.last_message_at, v_now)
  )
  from public.conversations c
  where c.id = cp.conversation_id
    and cp.user_id = v_user
    and cp.conversation_id = any(p_conversation_ids)
    and c.last_message_at is not null
    and cp.last_delivered_at < c.last_message_at;

  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

revoke all on function public.mark_conversations_delivered(uuid[]) from public;
grant execute on function public.mark_conversations_delivered(uuid[]) to authenticated;

create or replace function public.leave_group_conversation(
  p_conversation_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_created_by uuid;
  v_is_group boolean;
  v_next_admin uuid;
begin
  v_user := auth.uid();
  if v_user is null then
    raise exception 'Oturum doğrulanamadı.';
  end if;

  if public.is_user_banned(v_user) then
    raise exception 'Hesabınız banlandığı için bu işlemi yapamazsınız.';
  end if;

  select is_group, created_by
  into v_is_group, v_created_by
  from public.conversations
  where id = p_conversation_id;

  if not coalesce(v_is_group, false) then
    raise exception 'Grup sohbeti bulunamadı.';
  end if;

  if not public.is_conversation_member(p_conversation_id, v_user) then
    raise exception 'Bu grubun üyesi değilsiniz.';
  end if;

  delete from public.conversation_participants
  where conversation_id = p_conversation_id
    and user_id = v_user;

  select user_id
  into v_next_admin
  from public.conversation_participants
  where conversation_id = p_conversation_id
  order by joined_at asc
  limit 1;

  if v_next_admin is null then
    delete from public.conversations
    where id = p_conversation_id;
  elsif v_created_by = v_user then
    update public.conversations
    set created_by = v_next_admin,
        updated_at = now()
    where id = p_conversation_id;
  else
    update public.conversations
    set updated_at = now()
    where id = p_conversation_id;
  end if;

  return true;
end;
$$;

revoke all on function public.leave_group_conversation(uuid) from public;
grant execute on function public.leave_group_conversation(uuid) to authenticated;

-- 5. Banlama ve ban kaldırma RPC'leri ilgili DM sohbetlerini gerçek zamanlı senkronlar
create or replace function public.admin_ban_user(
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
  v_admin uuid;
  v_target_role text;
  v_reason text;
  v_expires_at timestamptz;
  v_ban public.user_bans;
begin
  v_admin := auth.uid();
  if not public.is_app_admin(v_admin) then
    raise exception 'Kullanıcı banlama yetkisi yalnızca yöneticiye aittir.';
  end if;

  if p_user_id is null or p_user_id = v_admin then
    raise exception 'Kendi hesabınızı banlayamazsınız.';
  end if;

  select role into v_target_role
  from public.profiles
  where id = p_user_id;

  if v_target_role is null then
    raise exception 'Kullanıcı bulunamadı.';
  end if;

  if v_target_role = 'admin' then
    raise exception 'Yönetici hesabı banlanamaz.';
  end if;

  v_reason := trim(coalesce(p_reason, ''));
  if char_length(v_reason) < 1 or char_length(v_reason) > 500 then
    raise exception 'Ban nedeni 1 ile 500 karakter arasında olmalıdır.';
  end if;

  if p_duration_minutes is not null and p_duration_minutes <= 0 then
    raise exception 'Ban süresi pozitif olmalıdır.';
  end if;

  v_expires_at := case
    when p_duration_minutes is not null then now() + make_interval(mins => p_duration_minutes)
    else null
  end;

  update public.user_bans
  set revoked_at = now(), revoked_by = v_admin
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
    v_admin,
    v_reason,
    p_duration_minutes,
    v_expires_at
  )
  returning * into v_ban;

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
    v_admin,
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

revoke all on function public.admin_ban_user(uuid, text, integer) from public;
grant execute on function public.admin_ban_user(uuid, text, integer) to authenticated;

create or replace function public.admin_unban_user(
  p_user_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid;
  v_count integer := 0;
begin
  v_admin := auth.uid();
  if not public.is_app_admin(v_admin) then
    raise exception 'Ban kaldırma yetkisi yalnızca yöneticiye aittir.';
  end if;

  update public.user_bans
  set
    revoked_at = now(),
    revoked_by = v_admin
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
    v_admin,
    p_user_id,
    jsonb_build_object('revoked_at', now())
  );

  return true;
end;
$$;

revoke all on function public.admin_unban_user(uuid) from public;
grant execute on function public.admin_unban_user(uuid) to authenticated;

-- 6. RLS politikaları: mevcut DM'ler dahil banlı alıcıya mesaj ve medya yüklemesini engelle
drop policy if exists "Members can send messages to their conversations" on public.messages;
create policy "Members can send messages to their conversations"
on public.messages
for insert
to authenticated
with check (
  sender_id = auth.uid()
  and not public.is_user_banned(auth.uid())
  and not public.is_user_muted(auth.uid())
  and public.is_conversation_member(conversation_id)
  and not public.is_dm_recipient_banned(conversation_id, auth.uid())
  and edited_at is null
  and deleted_at is null
  and deleted_by is null
);

drop policy if exists "Talko chat media member insert" on storage.objects;
create policy "Talko chat media member insert"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'chat-media'
  and auth.uid() is not null
  and not public.is_user_banned(auth.uid())
  and not public.is_user_muted(auth.uid())
  and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and (storage.foldername(name))[2] = auth.uid()::text
  and public.is_conversation_member(((storage.foldername(name))[1])::uuid)
  and not public.is_dm_recipient_banned(((storage.foldername(name))[1])::uuid, auth.uid())
);
