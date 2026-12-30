-- =====================================================================
-- Talko: Grup Sistem Duyuruları ve Yardımcı Yönetici (Co-Admin) Sistemi
-- =====================================================================
-- Bu migration dosyası tamamen idempotenttir (tekrar çalıştırılabilir).
-- Mevcut mesajlar, sesli mesajlar, Talko Spark, moderatör ban/susturma
-- ve sohbet kayıtları korunur.
-- =====================================================================

-- 1. conversation_participants tablosuna grup rolü kolonu ekle
-- Not: Grup kurucusu / ana yöneticisi tek doğruluk kaynağı olarak
-- conversations.created_by alanında tutulmaya devam eder.
alter table public.conversation_participants
  add column if not exists group_role text not null default 'member';

alter table public.conversation_participants
  drop constraint if exists conversation_participants_group_role_check;

alter table public.conversation_participants
  add constraint conversation_participants_group_role_check
  check (group_role in ('member', 'co_admin'));

-- Doğrudan istemciden group_role güncelleme veya katılımcı/grup silme kapalı olsun
revoke delete on public.conversations from anon, authenticated;
revoke delete on public.conversation_participants from anon, authenticated;
revoke update (group_role) on public.conversation_participants from anon, authenticated;

-- 2. messages tablosuna system_event jsonb kolonu ekle ve 'system' tipine izin ver
alter table public.messages
  add column if not exists system_event jsonb;

create index if not exists idx_messages_system_type
  on public.messages (conversation_id, created_at desc)
  where message_type = 'system';

-- Eski constraints güvenli şekilde güncelle (mevcut text/image/voice/ai kuralları korunur)
alter table public.messages drop constraint if exists messages_body_length;
alter table public.messages drop constraint if exists messages_body_content_check;
alter table public.messages add constraint messages_body_content_check check (
  (
    (coalesce(is_ai_message, false) = true and char_length(body) <= 12000)
    or (coalesce(is_ai_message, false) = false and message_type = 'system' and char_length(body) <= 500)
    or (coalesce(is_ai_message, false) = false and message_type <> 'system' and char_length(body) <= 4000)
  )
  and message_type in ('text', 'image', 'voice', 'system')
  and (
    (
      message_type = 'system'
      and deleted_at is null
      and coalesce(is_ai_message, false) = false
      and media_path is null
      and media_url is null
      and media_duration_ms is null
      and char_length(trim(body)) >= 1
    )
    or (
      message_type <> 'system'
      and deleted_at is not null
      and body = ''
      and media_path is null
      and media_url is null
      and media_duration_ms is null
    )
    or (
      message_type <> 'system'
      and deleted_at is null
      and (
        (message_type = 'text' and char_length(trim(body)) >= 1)
        or (
          message_type = 'image'
          and nullif(trim(coalesce(media_path, media_url, '')), '') is not null
        )
        or (
          message_type = 'voice'
          and body = ''
          and media_url is null
          and media_path is not null
          and length(media_path) <= 320
          and media_path not like '%..%'
          and media_path ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/voice-[0-9]+-[a-z0-9]+\.(webm|ogg|m4a|mp4|mp3|aac)$'
          and split_part(media_path, '/', 1) = conversation_id::text
          and split_part(media_path, '/', 2) = sender_id::text
          and media_mime in ('audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/aac')
          and media_size between 1 and 2097152
          and media_duration_ms between 1 and 125000
        )
      )
    )
  )
);

-- 3. Türkçe ek uyumu yardımcıları (Test2'yi, Test2'nin, Ali'yi, Can'ı vb.)
create or replace function public.tr_display_name(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    nullif(trim(p.display_name), ''),
    nullif(trim(p.username), ''),
    'Kullanıcı'
  )
  from public.profiles p
  where p.id = p_user_id;
$$;

revoke all on function public.tr_display_name(uuid) from public, anon, authenticated;

create or replace function public.tr_name_suffix_meta(p_name text)
returns table (last_vowel text, ends_with_vowel boolean)
language plpgsql
immutable
as $$
declare
  v_clean text := lower(trim(coalesce(p_name, '')));
  v_len integer;
  v_last text;
  v_i integer;
  v_ch text;
begin
  if v_clean = '' then
    last_vowel := 'i';
    ends_with_vowel := false;
    return next;
    return;
  end if;

  v_len := char_length(v_clean);
  v_last := substr(v_clean, v_len, 1);

  -- Rakam ile biten isimler (örn. Test1 -> bir, Test2 -> iki)
  case v_last
    when '0' then last_vowel := 'ı'; ends_with_vowel := false; return next; return;
    when '1' then last_vowel := 'i'; ends_with_vowel := false; return next; return;
    when '2' then last_vowel := 'i'; ends_with_vowel := true; return next; return;
    when '3' then last_vowel := 'ü'; ends_with_vowel := false; return next; return;
    when '4' then last_vowel := 'ö'; ends_with_vowel := false; return next; return;
    when '5' then last_vowel := 'e'; ends_with_vowel := false; return next; return;
    when '6' then last_vowel := 'ı'; ends_with_vowel := true; return next; return;
    when '7' then last_vowel := 'i'; ends_with_vowel := true; return next; return;
    when '8' then last_vowel := 'i'; ends_with_vowel := false; return next; return;
    when '9' then last_vowel := 'u'; ends_with_vowel := false; return next; return;
    else null;
  end case;

  ends_with_vowel := v_last in ('a', 'e', 'ı', 'i', 'o', 'ö', 'u', 'ü');
  last_vowel := 'i';

  for v_i in reverse v_len..1 loop
    v_ch := substr(v_clean, v_i, 1);
    if v_ch in ('a', 'e', 'ı', 'i', 'o', 'ö', 'u', 'ü') then
      last_vowel := v_ch;
      exit;
    end if;
  end loop;

  return next;
end;
$$;

create or replace function public.tr_accusative_name(p_name text)
returns text
language plpgsql
immutable
as $$
declare
  v_clean text := coalesce(nullif(trim(p_name), ''), 'Kullanıcı');
  v_vowel text;
  v_ends_vowel boolean;
  v_suffix text;
begin
  select m.last_vowel, m.ends_with_vowel
  into v_vowel, v_ends_vowel
  from public.tr_name_suffix_meta(v_clean) m;

  if v_vowel in ('a', 'ı') then
    v_suffix := case when v_ends_vowel then 'yı' else 'ı' end;
  elsif v_vowel in ('e', 'i') then
    v_suffix := case when v_ends_vowel then 'yi' else 'i' end;
  elsif v_vowel in ('o', 'u') then
    v_suffix := case when v_ends_vowel then 'yu' else 'u' end;
  else
    v_suffix := case when v_ends_vowel then 'yü' else 'ü' end;
  end if;

  return v_clean || '''' || v_suffix;
end;
$$;

create or replace function public.tr_genitive_name(p_name text)
returns text
language plpgsql
immutable
as $$
declare
  v_clean text := coalesce(nullif(trim(p_name), ''), 'Kullanıcı');
  v_vowel text;
  v_ends_vowel boolean;
  v_suffix text;
begin
  select m.last_vowel, m.ends_with_vowel
  into v_vowel, v_ends_vowel
  from public.tr_name_suffix_meta(v_clean) m;

  if v_vowel in ('a', 'ı') then
    v_suffix := case when v_ends_vowel then 'nın' else 'ın' end;
  elsif v_vowel in ('e', 'i') then
    v_suffix := case when v_ends_vowel then 'nin' else 'in' end;
  elsif v_vowel in ('o', 'u') then
    v_suffix := case when v_ends_vowel then 'nun' else 'un' end;
  else
    v_suffix := case when v_ends_vowel then 'nün' else 'ün' end;
  end if;

  return v_clean || '''' || v_suffix;
end;
$$;

-- 4. Yardımcı yönetici kontrol fonksiyonu
create or replace function public.is_group_co_admin(
  conv_id uuid,
  check_user_id uuid default auth.uid()
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select check_user_id is not null
    and not public.is_user_banned(check_user_id)
    and exists (
      select 1
      from public.conversations c
      join public.conversation_participants cp
        on cp.conversation_id = c.id
       and cp.user_id = check_user_id
      where c.id = conv_id
        and c.is_group = true
        and c.created_by <> check_user_id
        and cp.group_role = 'co_admin'
    );
$$;

revoke all on function public.is_group_co_admin(uuid, uuid) from public;
grant execute on function public.is_group_co_admin(uuid, uuid) to authenticated;

-- 5. İç sistem duyurusu ekleme yardımcısı (istemciden doğrudan çağrılamaz)
create or replace function public.insert_group_system_message(
  p_conversation_id uuid,
  p_actor_id uuid,
  p_body text,
  p_event jsonb default '{}'::jsonb
)
returns public.messages
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean_body text := left(trim(coalesce(p_body, '')), 500);
  v_msg public.messages;
begin
  if p_conversation_id is null or p_actor_id is null or v_clean_body = '' then
    raise exception 'Geçersiz sistem duyurusu verisi.';
  end if;

  insert into public.messages (
    conversation_id,
    sender_id,
    body,
    message_type,
    is_ai_message,
    system_event
  )
  values (
    p_conversation_id,
    p_actor_id,
    v_clean_body,
    'system',
    false,
    coalesce(p_event, '{}'::jsonb)
  )
  returning * into v_msg;

  return v_msg;
end;
$$;

revoke all on function public.insert_group_system_message(uuid, uuid, text, jsonb)
  from public, anon, authenticated;

-- 6. RLS: İstemciler doğrudan message_type = 'system' mesajı gönderemesin
drop policy if exists "Members can send messages to their conversations" on public.messages;
create policy "Members can send messages to their conversations"
on public.messages
for insert
to authenticated
with check (
  sender_id = auth.uid()
  and message_type <> 'system'
  and not public.is_user_banned(auth.uid())
  and not public.is_user_muted(auth.uid())
  and public.is_conversation_member(conversation_id)
  and not public.is_dm_recipient_banned(conversation_id, auth.uid())
  and not public.is_dm_recipient_official(conversation_id, auth.uid())
  and edited_at is null
  and deleted_at is null
  and deleted_by is null
);

-- 7. Sohbet son mesaj önizlemesi tetikleyicisi ('system' desteği)
create or replace function public.handle_new_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_preview text;
  v_total_seconds integer;
  v_minutes integer;
  v_seconds integer;
begin
  if new.message_type = 'system' then
    v_preview := left(trim(coalesce(new.body, '')), 200);
  elsif coalesce(new.is_ai_message, false) then
    v_preview := left('Talko AI: ' || trim(coalesce(new.body, '')), 200);
  elsif new.message_type = 'image' then
    if char_length(trim(coalesce(new.body, ''))) > 0 then
      v_preview := left('📷 ' || trim(new.body), 200);
    else
      v_preview := '📷 Fotoğraf';
    end if;
  elsif new.message_type = 'voice' then
    v_total_seconds := greatest(0, round(coalesce(new.media_duration_ms, 0) / 1000.0)::integer);
    v_minutes := v_total_seconds / 60;
    v_seconds := v_total_seconds % 60;
    v_preview := format('🎤 Sesli mesaj (%s:%s)', v_minutes, lpad(v_seconds::text, 2, '0'));
  else
    v_preview := left(new.body, 200);
  end if;

  update public.conversations
  set
    last_message_text = v_preview,
    last_message_at = new.created_at,
    last_message_sender_id = new.sender_id,
    updated_at = new.created_at
  where id = new.conversation_id;

  if not coalesce(new.is_ai_message, false) then
    update public.conversation_participants
    set
      last_delivered_at = greatest(last_delivered_at, new.created_at),
      last_read_at = greatest(last_read_at, new.created_at)
    where conversation_id = new.conversation_id
      and user_id = new.sender_id;
  end if;

  return new;
end;
$$;

-- 8. Sistem duyuruları düzenlenemesin ve silinemesin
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
  v_trimmed_body text;
  v_updated public.messages;
  v_latest_id uuid;
  v_preview text;
begin
  v_user := auth.uid();
  if v_user is null then
    raise exception 'Oturum doğrulanamadı.';
  end if;

  select * into v_msg
  from public.messages
  where id = p_message_id
  for update;

  if v_msg.id is null or not public.is_conversation_member(v_msg.conversation_id, v_user) then
    raise exception 'Mesaj bulunamadı veya bu sohbete erişim yetkiniz yok.';
  end if;

  if v_msg.message_type = 'system' then
    raise exception 'Sistem duyuruları düzenlenemez.';
  end if;

  if coalesce(v_msg.is_ai_message, false) then
    raise exception 'Talko AI yanıtları düzenlenemez.';
  end if;

  if v_msg.sender_id <> v_user then
    raise exception 'Yalnızca kendi gönderdiğiniz mesajları düzenleyebilirsiniz.';
  end if;

  if v_msg.deleted_at is not null then
    raise exception 'Silinmiş mesaj düzenlenemez.';
  end if;

  if v_msg.message_type = 'voice' then
    raise exception 'Sesli mesajlar düzenlenemez.';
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
  set body = v_trimmed_body, edited_at = now()
  where id = p_message_id
  returning * into v_updated;

  select m.id into v_latest_id
  from public.messages m
  where m.conversation_id = v_updated.conversation_id
  order by m.created_at desc, m.id desc
  limit 1;

  if v_latest_id = v_updated.id then
    if v_updated.message_type = 'image' then
      v_preview := case
        when char_length(v_updated.body) > 0 then left('📷 ' || v_updated.body, 200)
        else '📷 Fotoğraf'
      end;
    else
      v_preview := left(v_updated.body, 200);
    end if;

    update public.conversations
    set last_message_text = v_preview, updated_at = now()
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

  if v_msg.message_type = 'system' then
    raise exception 'Sistem duyuruları silinemez.';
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
    media_duration_ms = null,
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

-- 9. Yardımcı yönetici rolü verme / alma (Yalnızca grup yöneticisi yapabilir)
create or replace function public.set_group_co_admin(
  p_conversation_id uuid,
  p_member_id uuid,
  p_make_co_admin boolean
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_is_group boolean;
  v_created_by uuid;
  v_current_role text;
  v_next_role text;
  v_actor_name text;
  v_target_name text;
  v_body text;
  v_kind text;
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
  where id = p_conversation_id
  for update;

  if not coalesce(v_is_group, false) then
    raise exception 'Grup sohbeti bulunamadı.';
  end if;

  if not public.is_group_admin(p_conversation_id, v_user) then
    raise exception 'Yardımcı yönetici rolünü yalnızca grup yöneticisi değiştirebilir.';
  end if;

  if p_member_id is null or p_member_id = v_user or p_member_id = v_created_by then
    raise exception 'Grup yöneticisinin rolü bu işlemle değiştirilemez.';
  end if;

  select cp.group_role
  into v_current_role
  from public.conversation_participants cp
  where cp.conversation_id = p_conversation_id
    and cp.user_id = p_member_id
  for update;

  if v_current_role is null then
    raise exception 'Kullanıcı bu grubun üyesi değil.';
  end if;

  v_next_role := case when coalesce(p_make_co_admin, false) then 'co_admin' else 'member' end;

  if v_current_role = v_next_role then
    return v_next_role;
  end if;

  update public.conversation_participants
  set group_role = v_next_role
  where conversation_id = p_conversation_id
    and user_id = p_member_id;

  v_actor_name := coalesce(public.tr_display_name(v_user), 'Kullanıcı');
  v_target_name := coalesce(public.tr_display_name(p_member_id), 'Kullanıcı');

  if v_next_role = 'co_admin' then
    v_kind := 'co_admin_promoted';
    v_body := v_actor_name || ', ' || public.tr_accusative_name(v_target_name) || ' yardımcı yönetici yaptı';
  else
    v_kind := 'co_admin_demoted';
    v_body := v_actor_name || ', ' || public.tr_genitive_name(v_target_name) || ' yardımcı yöneticiliğini aldı';
  end if;

  perform public.insert_group_system_message(
    p_conversation_id,
    v_user,
    v_body,
    jsonb_build_object(
      'kind', v_kind,
      'actor_id', v_user,
      'actor_name', v_actor_name,
      'target_id', p_member_id,
      'target_name', v_target_name
    )
  );

  update public.conversations
  set updated_at = now()
  where id = p_conversation_id;

  return v_next_role;
end;
$$;

revoke all on function public.set_group_co_admin(uuid, uuid, boolean) from public;
grant execute on function public.set_group_co_admin(uuid, uuid, boolean) to authenticated;

-- 10. Üye çıkarma: Yönetici herkesi, yardımcı yönetici yalnızca normal üyeleri atabilir
create or replace function public.remove_group_member(
  p_conversation_id uuid,
  p_member_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_is_group boolean;
  v_created_by uuid;
  v_actor_role text;
  v_target_role text;
  v_is_admin boolean;
  v_actor_name text;
  v_target_name text;
  v_body text;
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
  where id = p_conversation_id
  for update;

  if not coalesce(v_is_group, false) then
    raise exception 'Grup sohbeti bulunamadı.';
  end if;

  if p_member_id is null or p_member_id = v_user then
    raise exception 'Gruptan çıkmak için ayrılma seçeneğini kullanın.';
  end if;

  select cp.group_role
  into v_actor_role
  from public.conversation_participants cp
  where cp.conversation_id = p_conversation_id
    and cp.user_id = v_user;

  if v_actor_role is null then
    raise exception 'Bu grubun üyesi değilsiniz.';
  end if;

  v_is_admin := (v_created_by = v_user);

  if not v_is_admin and v_actor_role <> 'co_admin' then
    raise exception 'Üye çıkarmak için grup yöneticisi veya yardımcı yönetici yetkisi gereklidir.';
  end if;

  select cp.group_role
  into v_target_role
  from public.conversation_participants cp
  where cp.conversation_id = p_conversation_id
    and cp.user_id = p_member_id
  for update;

  if v_target_role is null then
    raise exception 'Kullanıcı bu grubun üyesi değil.';
  end if;

  if not v_is_admin then
    if p_member_id = v_created_by then
      raise exception 'Yardımcı yöneticiler grup yöneticisini gruptan çıkaramaz.';
    end if;
    if v_target_role = 'co_admin' then
      raise exception 'Yardımcı yöneticiler başka bir yardımcı yöneticiyi gruptan çıkaramaz.';
    end if;
  end if;

  v_actor_name := coalesce(public.tr_display_name(v_user), 'Kullanıcı');
  v_target_name := coalesce(public.tr_display_name(p_member_id), 'Kullanıcı');

  delete from public.conversation_participants
  where conversation_id = p_conversation_id
    and user_id = p_member_id;

  v_body := v_actor_name || ', ' || public.tr_accusative_name(v_target_name) || ' gruptan attı';

  perform public.insert_group_system_message(
    p_conversation_id,
    v_user,
    v_body,
    jsonb_build_object(
      'kind', 'member_removed',
      'actor_id', v_user,
      'actor_name', v_actor_name,
      'target_id', p_member_id,
      'target_name', v_target_name
    )
  );

  update public.conversations
  set updated_at = now()
  where id = p_conversation_id;

  return true;
end;
$$;

revoke all on function public.remove_group_member(uuid, uuid) from public;
grant execute on function public.remove_group_member(uuid, uuid) to authenticated;

-- 11. Üye ekleme: yeni katılan her üye için sistem duyurusu üret
create or replace function public.add_group_members(
  p_conversation_id uuid,
  p_member_ids uuid[]
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_added_count integer := 0;
  v_valid_members uuid[];
  v_inserted_id uuid;
  v_actor_name text;
  v_target_name text;
begin
  v_user := auth.uid();
  if v_user is null then
    raise exception 'Oturum doğrulanamadı.';
  end if;

  if public.is_user_banned(v_user) then
    raise exception 'Hesabınız banlandığı için bu işlemi yapamazsınız.';
  end if;

  if not public.is_group_admin(p_conversation_id, v_user) then
    raise exception 'Üye eklemek için grup yöneticisi yetkisi gereklidir.';
  end if;

  select array_agg(distinct p.id)
  into v_valid_members
  from public.profiles p
  where p.id = any(coalesce(p_member_ids, array[]::uuid[]))
    and not public.is_user_banned(p.id)
    and (not coalesce(p.is_official, false) or public.is_official_account(v_user))
    and not exists (
      select 1
      from public.conversation_participants cp
      where cp.conversation_id = p_conversation_id
        and cp.user_id = p.id
    );

  if coalesce(array_length(v_valid_members, 1), 0) = 0 then
    raise exception 'Eklenecek uygun kullanıcı bulunamadı.';
  end if;

  v_actor_name := coalesce(public.tr_display_name(v_user), 'Kullanıcı');

  for v_inserted_id in
    insert into public.conversation_participants (
      conversation_id,
      user_id,
      group_role,
      last_delivered_at,
      last_read_at
    )
    select
      p_conversation_id,
      m_id,
      'member',
      '1970-01-01T00:00:00Z'::timestamptz,
      '1970-01-01T00:00:00Z'::timestamptz
    from unnest(v_valid_members) as m_id
    on conflict (conversation_id, user_id) do nothing
    returning user_id
  loop
    v_added_count := v_added_count + 1;
    v_target_name := coalesce(public.tr_display_name(v_inserted_id), 'Kullanıcı');

    perform public.insert_group_system_message(
      p_conversation_id,
      v_user,
      v_target_name || ' gruba katıldı',
      jsonb_build_object(
        'kind', 'member_joined',
        'actor_id', v_user,
        'actor_name', v_actor_name,
        'target_id', v_inserted_id,
        'target_name', v_target_name
      )
    );
  end loop;

  update public.conversations
  set updated_at = now()
  where id = p_conversation_id;

  return v_added_count;
end;
$$;

revoke all on function public.add_group_members(uuid, uuid[]) from public;
grant execute on function public.add_group_members(uuid, uuid[]) to authenticated;

-- 12. Gruptan ayrılma: ayrılma duyurusu üret; yönetici ayrılırsa önce yardımcı yöneticiye devret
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
  v_actor_name text;
  v_next_admin_name text;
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
  where id = p_conversation_id
  for update;

  if not coalesce(v_is_group, false) then
    raise exception 'Grup sohbeti bulunamadı.';
  end if;

  if not public.is_conversation_member(p_conversation_id, v_user) then
    raise exception 'Bu grubun üyesi değilsiniz.';
  end if;

  v_actor_name := coalesce(public.tr_display_name(v_user), 'Kullanıcı');

  delete from public.conversation_participants
  where conversation_id = p_conversation_id
    and user_id = v_user;

  select user_id
  into v_next_admin
  from public.conversation_participants
  where conversation_id = p_conversation_id
  order by case when group_role = 'co_admin' then 0 else 1 end, joined_at asc
  limit 1;

  if v_next_admin is null then
    delete from public.conversations
    where id = p_conversation_id;
    return true;
  end if;

  perform public.insert_group_system_message(
    p_conversation_id,
    v_user,
    v_actor_name || ' gruptan ayrıldı',
    jsonb_build_object(
      'kind', 'member_left',
      'actor_id', v_user,
      'actor_name', v_actor_name
    )
  );

  if v_created_by = v_user then
    update public.conversations
    set created_by = v_next_admin,
        updated_at = now()
    where id = p_conversation_id;

    update public.conversation_participants
    set group_role = 'member'
    where conversation_id = p_conversation_id
      and user_id = v_next_admin;

    v_next_admin_name := coalesce(public.tr_display_name(v_next_admin), 'Kullanıcı');
    perform public.insert_group_system_message(
      p_conversation_id,
      v_next_admin,
      v_next_admin_name || ' artık grup yöneticisi',
      jsonb_build_object(
        'kind', 'admin_transferred',
        'actor_id', v_user,
        'actor_name', v_actor_name,
        'target_id', v_next_admin,
        'target_name', v_next_admin_name
      )
    );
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
