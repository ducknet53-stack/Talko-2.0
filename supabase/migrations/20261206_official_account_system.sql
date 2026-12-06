-- =====================================================================
-- Talko — Resmî Hesap (Official Account) Sistemi
-- Güvenlik: talko.helpdesk@outlook.com e-postası auth.users üzerinden
-- doğrulanmadan hiçbir hesaba resmî hesap yetkisi verilmez.
-- Mevcut mesajlar, sohbetler ve profiller korunur.
-- =====================================================================

-- 1. PROFILES TABLOSU: RESMÎ HESAP ALANLARI
alter table public.profiles
  add column if not exists is_official boolean not null default false;

alter table public.profiles
  add column if not exists account_type text not null default 'standard';

alter table public.profiles
  drop constraint if exists profiles_account_type_check;

alter table public.profiles
  add constraint profiles_account_type_check
  check (account_type in ('standard', 'official'));

create unique index if not exists idx_profiles_single_official
  on public.profiles (is_official)
  where is_official = true;

-- 2. YETKİLİ KOLON KORUMASI + @talko KULLANICI ADI REZERVASYONU
create or replace function public.protect_profile_privileged_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if coalesce(current_setting('talko.privileged_profile_write', true), '') <> 'on' then
    if tg_op = 'INSERT' then
      if coalesce(new.role, 'user') <> 'user' then
        raise exception 'Rol bilgisi yalnızca sistem veya yönetici tarafından atanabilir.';
      end if;

      if coalesce(new.is_verified, false)
         or new.verified_at is not null
         or new.verified_by is not null then
        raise exception 'Doğrulama rozeti yalnızca yönetici tarafından verilebilir.';
      end if;

      if coalesce(new.is_official, false)
         or coalesce(new.account_type, 'standard') <> 'standard' then
        raise exception 'Resmî hesap yetkisi yalnızca sunucu tarafı doğrulama ile tanımlanabilir.';
      end if;

      if lower(coalesce(new.username, '')) = 'talko' then
        raise exception 'Bu kullanıcı adı resmî hesap için ayrılmıştır.';
      end if;
    else
      if new.role is distinct from old.role then
        raise exception 'Rol bilgisi yalnızca yönetici tarafından değiştirilebilir.';
      end if;

      if new.is_verified is distinct from old.is_verified
         or new.verified_at is distinct from old.verified_at
         or new.verified_by is distinct from old.verified_by then
        raise exception 'Doğrulama rozeti yalnızca yönetici tarafından yönetilebilir.';
      end if;

      if new.is_official is distinct from old.is_official
         or new.account_type is distinct from old.account_type then
        raise exception 'Resmî hesap durumu kullanıcı tarafından değiştirilemez.';
      end if;

      if lower(coalesce(new.username, '')) = 'talko'
         and not coalesce(old.is_official, false) then
        raise exception 'Bu kullanıcı adı resmî hesap için ayrılmıştır.';
      end if;

      if coalesce(old.is_official, false)
         and lower(coalesce(new.username, '')) <> 'talko' then
        raise exception 'Resmî hesabın kullanıcı adı değiştirilemez.';
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_profile_privileged_columns on public.profiles;
create trigger trg_protect_profile_privileged_columns
before insert or update on public.profiles
for each row
execute function public.protect_profile_privileged_columns();

revoke insert, update on public.profiles from authenticated;
grant insert (id, username, display_name, about, avatar_url, last_seen_at) on public.profiles to authenticated;
grant update (username, display_name, about, avatar_url, last_seen_at) on public.profiles to authenticated;

-- 3. KULLANICI ADI UYGUNLUK KONTROLÜ (@talko NORMAL KAYITLARA KAPALIDIR)
create or replace function public.is_username_available(candidate text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    nullif(trim(coalesce(candidate, '')), '') is not null
    and trim(candidate) ~ '^[a-zA-Z0-9_.]{3,24}$'
    and lower(trim(candidate)) <> 'talko'
    and not exists (
      select 1
      from public.profiles
      where username_lower = lower(trim(candidate))
    );
$$;

revoke all on function public.is_username_available(text) from public;
grant execute on function public.is_username_available(text) to anon, authenticated;

-- 4. YENİ KULLANICI TRİGGER'I (talko.helpdesk@outlook.com DOĞRULAMASI)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  meta_username text;
  meta_display_name text;
  final_username text;
  final_display_name text;
  assigned_role text := 'user';
  v_is_official boolean := false;
  v_conflict_id uuid;
begin
  if lower(coalesce(new.email, '')) = 'robloxenes930@gmail.com' then
    assigned_role := 'admin';
  elsif lower(coalesce(new.email, '')) = 'muse@gmail.com' then
    assigned_role := 'moderator';
  elsif lower(coalesce(new.email, '')) = 'talko.helpdesk@outlook.com' then
    v_is_official := true;
  end if;

  perform set_config('talko.privileged_profile_write', 'on', true);

  if v_is_official then
    select p.id
    into v_conflict_id
    from public.profiles p
    where p.username_lower = 'talko'
      and p.id <> new.id
    limit 1;

    if v_conflict_id is not null then
      update public.profiles
      set username = 'user_' || substr(replace(v_conflict_id::text, '-', ''), 1, 10)
      where id = v_conflict_id;
    end if;

    final_username := 'talko';
    final_display_name := 'Talko';

    insert into public.profiles (
      id,
      username,
      display_name,
      about,
      role,
      is_verified,
      verified_at,
      is_official,
      account_type
    )
    values (
      new.id,
      final_username,
      final_display_name,
      'Talko Resmî Hesabı',
      'user',
      true,
      now(),
      true,
      'official'
    )
    on conflict (id) do update
      set
        username = 'talko',
        display_name = 'Talko',
        is_verified = true,
        verified_at = coalesce(public.profiles.verified_at, now()),
        is_official = true,
        account_type = 'official';

    return new;
  end if;

  meta_username := nullif(trim(coalesce(new.raw_user_meta_data ->> 'username', '')), '');
  if meta_username is not null
     and meta_username ~ '^[a-zA-Z0-9_.]{3,24}$'
     and lower(meta_username) <> 'talko'
     and not exists (
       select 1 from public.profiles p where p.username_lower = lower(meta_username)
     ) then
    final_username := meta_username;
  else
    final_username := 'user_' || substr(replace(new.id::text, '-', ''), 1, 10);
  end if;

  meta_display_name := nullif(trim(left(trim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), 40)), '');
  final_display_name := coalesce(meta_display_name, left(final_username, 40));

  insert into public.profiles (id, username, display_name, role, is_official, account_type)
  values (new.id, final_username, final_display_name, assigned_role, false, 'standard')
  on conflict (id) do update
    set role = case
      when assigned_role in ('admin', 'moderator') then assigned_role
      else public.profiles.role
    end;

  return new;
end;
$$;

-- 5. MEVCUT VERİTABANINDA SIKI E-POSTA DOĞRULAMASI VE GÜVENLİ BACKFILL
do $$
declare
  v_official_user_id uuid;
  v_conflict_id uuid;
begin
  perform set_config('talko.privileged_profile_write', 'on', true);

  -- E-postası talko.helpdesk@outlook.com olmayan hiçbir hesap resmî olarak işaretli kalamaz
  update public.profiles p
  set
    is_official = false,
    account_type = 'standard'
  where (p.is_official = true or p.account_type = 'official')
    and not exists (
      select 1
      from auth.users u
      where u.id = p.id
        and lower(coalesce(u.email, '')) = 'talko.helpdesk@outlook.com'
    );

  select u.id
  into v_official_user_id
  from auth.users u
  where lower(coalesce(u.email, '')) = 'talko.helpdesk@outlook.com'
  order by u.created_at asc
  limit 1;

  if v_official_user_id is null then
    raise notice 'talko.helpdesk@outlook.com henüz auth.users tablosunda kayıtlı değil; hiçbir hesap resmî hesap yapılmadı.';
    return;
  end if;

  -- Başka bir hesap @talko kullanıcı adını almışsa çakışmayı güvenli biçimde çöz
  select p.id
  into v_conflict_id
  from public.profiles p
  where p.username_lower = 'talko'
    and p.id <> v_official_user_id
  limit 1;

  if v_conflict_id is not null then
    update public.profiles
    set username = 'user_' || substr(replace(v_conflict_id::text, '-', ''), 1, 10)
    where id = v_conflict_id;
  end if;

  insert into public.profiles (
    id,
    username,
    display_name,
    about,
    role,
    is_verified,
    verified_at,
    is_official,
    account_type
  )
  values (
    v_official_user_id,
    'talko',
    'Talko',
    'Talko Resmî Hesabı',
    'user',
    true,
    now(),
    true,
    'official'
  )
  on conflict (id) do update
    set
      username = 'talko',
      display_name = 'Talko',
      about = case
        when char_length(trim(coalesce(public.profiles.about, ''))) > 0 then public.profiles.about
        else 'Talko Resmî Hesabı'
      end,
      is_verified = true,
      verified_at = coalesce(public.profiles.verified_at, now()),
      is_official = true,
      account_type = 'official';
end
$$;

-- 6. RESMÎ HESAP KONTROL YARDIMCI FONKSİYONLARI
create or replace function public.is_official_account(
  check_user_id uuid default auth.uid()
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select check_user_id is not null and exists (
    select 1
    from public.profiles p
    where p.id = check_user_id
      and p.is_official = true
      and p.account_type = 'official'
  );
$$;

revoke all on function public.is_official_account(uuid) from public;
grant execute on function public.is_official_account(uuid) to authenticated;

create or replace function public.is_dm_recipient_official(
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
    and not public.is_official_account(sender_user_id)
    and exists (
      select 1
      from public.conversations c
      join public.conversation_participants cp
        on cp.conversation_id = c.id
      where c.id = check_conversation_id
        and c.is_group = false
        and cp.user_id <> sender_user_id
        and public.is_official_account(cp.user_id)
    );
$$;

revoke all on function public.is_dm_recipient_official(uuid, uuid) from public;
grant execute on function public.is_dm_recipient_official(uuid, uuid) to authenticated;

-- 7. DİZİN, SOHBET VE YETKİLİ LİSTE RPC GÜNCELLEMELERİ
drop function if exists public.list_directory_profiles();
create or replace function public.list_directory_profiles()
returns table (
  id uuid,
  username text,
  display_name text,
  about text,
  avatar_url text,
  role text,
  is_verified boolean,
  is_official boolean,
  account_type text,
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
    p.is_official,
    p.account_type,
    p.last_seen_at,
    p.created_at
  from public.profiles p
  where p.id <> v_user
    and not public.is_user_banned(p.id)
  order by p.is_official desc, p.display_name asc
  limit 100;
end;
$$;

revoke all on function public.list_directory_profiles() from public;
grant execute on function public.list_directory_profiles() to authenticated;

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
  other_is_official boolean,
  other_account_type text,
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
    coalesce(other_profile.is_official, false) as other_is_official,
    coalesce(other_profile.account_type, 'standard') as other_account_type,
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
      end as is_verified,
      case
        when public.is_user_banned(cp2.user_id) then false
        else coalesce(p.is_official, false)
      end as is_official,
      case
        when public.is_user_banned(cp2.user_id) then 'standard'
        else coalesce(p.account_type, 'standard')
      end as account_type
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
  order by
    coalesce(c.last_message_at, c.created_at) desc,
    c.updated_at desc,
    c.id desc;
$$;

revoke all on function public.list_my_conversations() from public;
grant execute on function public.list_my_conversations() to authenticated;

create or replace function public.get_my_moderation_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_role text := 'user';
  v_is_verified boolean := false;
  v_is_official boolean := false;
  v_account_type text := 'standard';
  v_badge_url text;
  v_ban jsonb := null;
  v_mute jsonb := null;
begin
  v_user := auth.uid();
  if v_user is null then
    raise exception 'Oturum doğrulanamadı.';
  end if;

  select p.role, p.is_verified, p.is_official, p.account_type
  into v_role, v_is_verified, v_is_official, v_account_type
  from public.profiles p
  where p.id = v_user;

  select s.verified_badge_url
  into v_badge_url
  from public.app_settings s
  where s.id = 1;

  select jsonb_build_object(
    'id', b.id,
    'reason', b.reason,
    'duration_minutes', b.duration_minutes,
    'is_permanent', (b.expires_at is null),
    'created_at', b.created_at,
    'expires_at', b.expires_at,
    'banned_by_name', coalesce(actor.display_name, 'Yönetici')
  )
  into v_ban
  from public.user_bans b
  left join public.profiles actor on actor.id = b.banned_by
  where b.user_id = v_user
    and b.revoked_at is null
    and (b.expires_at is null or b.expires_at > now())
  order by b.created_at desc
  limit 1;

  select jsonb_build_object(
    'id', m.id,
    'reason', m.reason,
    'duration_minutes', m.duration_minutes,
    'is_permanent', (m.expires_at is null),
    'created_at', m.created_at,
    'expires_at', m.expires_at,
    'muted_by_name', coalesce(actor.display_name, 'Yetkili')
  )
  into v_mute
  from public.user_mutes m
  left join public.profiles actor on actor.id = m.muted_by
  where m.user_id = v_user
    and m.revoked_at is null
    and (m.expires_at is null or m.expires_at > now())
  order by m.created_at desc
  limit 1;

  return jsonb_build_object(
    'role', coalesce(v_role, 'user'),
    'is_verified', coalesce(v_is_verified, false),
    'is_official', coalesce(v_is_official, false),
    'account_type', coalesce(v_account_type, 'standard'),
    'verified_badge_url', v_badge_url,
    'active_ban', v_ban,
    'active_mute', v_mute
  );
end;
$$;

revoke all on function public.get_my_moderation_status() from public;
grant execute on function public.get_my_moderation_status() to authenticated;

drop function if exists public.staff_list_users(text);
create or replace function public.staff_list_users(
  p_search text default null
)
returns table (
  id uuid,
  username text,
  display_name text,
  avatar_url text,
  role text,
  is_verified boolean,
  is_official boolean,
  account_type text,
  last_seen_at timestamptz,
  created_at timestamptz,
  email text,
  active_ban_id uuid,
  ban_reason text,
  ban_created_at timestamptz,
  ban_expires_at timestamptz,
  ban_is_permanent boolean,
  banned_by_name text,
  active_mute_id uuid,
  mute_reason text,
  mute_created_at timestamptz,
  mute_expires_at timestamptz,
  mute_is_permanent boolean,
  muted_by_name text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_is_admin boolean;
  v_query text;
begin
  v_user := auth.uid();
  if not public.is_app_staff(v_user) then
    raise exception 'Bu işlem için yönetici veya moderatör yetkisi gereklidir.';
  end if;

  v_is_admin := public.is_app_admin(v_user);
  v_query := nullif(lower(trim(coalesce(p_search, ''))), '');

  return query
  select
    p.id,
    p.username,
    p.display_name,
    p.avatar_url,
    p.role,
    p.is_verified,
    p.is_official,
    p.account_type,
    p.last_seen_at,
    p.created_at,
    case when v_is_admin then u.email::text else null::text end as email,
    ban.id as active_ban_id,
    ban.reason as ban_reason,
    ban.created_at as ban_created_at,
    ban.expires_at as ban_expires_at,
    case when ban.id is not null then (ban.expires_at is null) else false end as ban_is_permanent,
    ban.actor_name as banned_by_name,
    mute.id as active_mute_id,
    mute.reason as mute_reason,
    mute.created_at as mute_created_at,
    mute.expires_at as mute_expires_at,
    case when mute.id is not null then (mute.expires_at is null) else false end as mute_is_permanent,
    mute.actor_name as muted_by_name
  from public.profiles p
  left join auth.users u on u.id = p.id
  left join lateral (
    select
      b.id,
      b.reason,
      b.created_at,
      b.expires_at,
      coalesce(ap.display_name, 'Yönetici') as actor_name
    from public.user_bans b
    left join public.profiles ap on ap.id = b.banned_by
    where b.user_id = p.id
      and b.revoked_at is null
      and (b.expires_at is null or b.expires_at > now())
    order by b.created_at desc
    limit 1
  ) ban on true
  left join lateral (
    select
      m.id,
      m.reason,
      m.created_at,
      m.expires_at,
      coalesce(mp.display_name, 'Yetkili') as actor_name
    from public.user_mutes m
    left join public.profiles mp on mp.id = m.muted_by
    where m.user_id = p.id
      and m.revoked_at is null
      and (m.expires_at is null or m.expires_at > now())
    order by m.created_at desc
    limit 1
  ) mute on true
  where v_query is null
     or lower(p.display_name) like '%' || v_query || '%'
     or lower(p.username) like '%' || v_query || '%'
     or (v_is_admin and lower(coalesce(u.email, '')) like '%' || v_query || '%')
  order by
    case when p.is_official then 0 when p.role = 'admin' then 1 when p.role = 'moderator' then 2 else 3 end asc,
    p.display_name asc
  limit 200;
end;
$$;

revoke all on function public.staff_list_users(text) from public;
grant execute on function public.staff_list_users(text) to authenticated;

-- 8. MESAJLAŞMA VE GRUP SUNUCU TARAFI KORUMALARI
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
    raise exception 'Bu kullanıcıya mesaj gönderilemez.';
  end if;

  if public.is_official_account(p_recipient_id) and not public.is_official_account(v_sender) then
    raise exception 'Bu hesaba mesaj gönderilemez.';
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

  if p_recipient_id is not null
     and public.is_official_account(p_recipient_id)
     and not public.is_official_account(v_sender) then
    raise exception 'Bu hesaba mesaj gönderilemez.';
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

  if public.is_dm_recipient_official(v_conv_id, v_sender) then
    raise exception 'Bu hesaba mesaj gönderilemez.';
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

-- Resmî hesaplar normal kullanıcılar tarafından grup sohbetlerine eklenemez (bypass önlemi)
create or replace function public.create_group_conversation(
  p_title text,
  p_member_ids uuid[]
)
returns public.conversations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_creator uuid;
  v_clean_title text;
  v_valid_members uuid[];
  v_conv public.conversations;
begin
  v_creator := auth.uid();
  if v_creator is null then
    raise exception 'Oturum doğrulanamadı.';
  end if;

  if public.is_user_banned(v_creator) then
    raise exception 'Hesabınız banlandığı için grup oluşturamazsınız.';
  end if;

  v_clean_title := trim(coalesce(p_title, ''));
  if char_length(v_clean_title) < 1 or char_length(v_clean_title) > 60 then
    raise exception 'Grup adı 1 ile 60 karakter arasında olmalıdır.';
  end if;

  select array_agg(distinct p.id)
  into v_valid_members
  from public.profiles p
  where p.id = any(coalesce(p_member_ids, array[]::uuid[]))
    and p.id <> v_creator
    and not public.is_user_banned(p.id)
    and (not coalesce(p.is_official, false) or public.is_official_account(v_creator));

  if coalesce(array_length(v_valid_members, 1), 0) < 1 then
    raise exception 'Gruba en az 1 uygun aktif kullanıcı eklemelisiniz.';
  end if;

  insert into public.conversations (is_group, title, created_by)
  values (true, v_clean_title, v_creator)
  returning * into v_conv;

  insert into public.conversation_participants (
    conversation_id,
    user_id,
    last_delivered_at,
    last_read_at
  )
  select
    v_conv.id,
    m_id,
    case when m_id = v_creator then now() else '1970-01-01T00:00:00Z'::timestamptz end,
    case when m_id = v_creator then now() else '1970-01-01T00:00:00Z'::timestamptz end
  from unnest(array_append(v_valid_members, v_creator)) as m_id
  on conflict (conversation_id, user_id) do nothing;

  return v_conv;
end;
$$;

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

  insert into public.conversation_participants (
    conversation_id,
    user_id,
    last_delivered_at,
    last_read_at
  )
  select
    p_conversation_id,
    m_id,
    '1970-01-01T00:00:00Z'::timestamptz,
    '1970-01-01T00:00:00Z'::timestamptz
  from unnest(v_valid_members) as m_id
  on conflict (conversation_id, user_id) do nothing;

  get diagnostics v_added_count = row_count;

  update public.conversations
  set updated_at = now()
  where id = p_conversation_id;

  return v_added_count;
end;
$$;

-- Messages RLS: resmî hesaba doğrudan INSERT engeli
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
  and not public.is_dm_recipient_official(conversation_id, auth.uid())
  and edited_at is null
  and deleted_at is null
  and deleted_by is null
);

-- Storage chat-media RLS: resmî hesap sohbet klasörüne doğrudan dosya yükleme engeli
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
  and not public.is_dm_recipient_official(((storage.foldername(name))[1])::uuid, auth.uid())
);

-- 9. RESMÎ HESABI MODERASYON VE ROL DEĞİŞİKLİKLERİNDEN KORUMA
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
  v_target_official boolean;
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

create or replace function public.moderation_mute_user(
  p_user_id uuid,
  p_reason text,
  p_duration_minutes integer default null
)
returns public.user_mutes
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
  v_mute public.user_mutes;
begin
  v_actor := auth.uid();
  v_actor_role := public.get_user_role(v_actor);

  if v_actor_role not in ('admin', 'moderator') then
    raise exception 'Susturma işlemi için yetkiniz bulunmuyor.';
  end if;

  if p_user_id is null or p_user_id = v_actor then
    raise exception 'Kendi hesabınızı susturamazsınız.';
  end if;

  select role, is_official
  into v_target_role, v_target_official
  from public.profiles
  where id = p_user_id;

  if v_target_role is null then
    raise exception 'Kullanıcı bulunamadı.';
  end if;

  if v_target_role = 'admin' or coalesce(v_target_official, false) then
    raise exception 'Yönetici veya resmî hesap susturulamaz.';
  end if;

  if v_actor_role = 'moderator' then
    if v_target_role = 'moderator' then
      raise exception 'Moderatörler başka bir moderatörü susturamaz.';
    end if;
    if p_duration_minutes is null or p_duration_minutes <= 0 then
      raise exception 'Moderatörler yalnızca süreli susturma uygulayabilir.';
    end if;
  end if;

  if p_duration_minutes is not null and p_duration_minutes <= 0 then
    raise exception 'Susturma süresi pozitif olmalıdır.';
  end if;

  v_reason := trim(coalesce(p_reason, ''));
  if char_length(v_reason) < 1 or char_length(v_reason) > 500 then
    raise exception 'Susturma nedeni 1 ile 500 karakter arasında olmalıdır.';
  end if;

  v_expires_at := case
    when p_duration_minutes is not null then now() + make_interval(mins => p_duration_minutes)
    else null
  end;

  update public.user_mutes
  set revoked_at = now(), revoked_by = v_actor
  where user_id = p_user_id
    and revoked_at is null
    and (expires_at is null or expires_at > now());

  insert into public.user_mutes (
    user_id,
    muted_by,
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
  returning * into v_mute;

  insert into public.audit_logs (
    event_type,
    actor_id,
    target_user_id,
    metadata
  )
  values (
    'user_muted',
    v_actor,
    p_user_id,
    jsonb_build_object(
      'reason', v_reason,
      'duration_minutes', p_duration_minutes,
      'is_permanent', (v_expires_at is null),
      'expires_at', v_expires_at
    )
  );

  return v_mute;
end;
$$;

create or replace function public.admin_set_verified(
  p_user_id uuid,
  p_verified boolean
)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid;
  v_target_official boolean;
  v_updated public.profiles;
begin
  v_admin := auth.uid();
  if not public.is_app_admin(v_admin) then
    raise exception 'Mavi tik işlemi yalnızca yönetici tarafından yapılabilir.';
  end if;

  if p_user_id is null then
    raise exception 'Geçersiz kullanıcı kimliği.';
  end if;

  select is_official into v_target_official
  from public.profiles
  where id = p_user_id;

  if v_target_official is null then
    raise exception 'Kullanıcı bulunamadı.';
  end if;

  if v_target_official and not coalesce(p_verified, false) then
    raise exception 'Resmî hesabın doğrulama durumu kaldırılamaz.';
  end if;

  perform set_config('talko.privileged_profile_write', 'on', true);

  update public.profiles
  set
    is_verified = coalesce(p_verified, false),
    verified_at = case when coalesce(p_verified, false) then now() else null end,
    verified_by = case when coalesce(p_verified, false) then v_admin else null end
  where id = p_user_id
  returning * into v_updated;

  insert into public.audit_logs (
    event_type,
    actor_id,
    target_user_id,
    metadata
  )
  values (
    case when coalesce(p_verified, false) then 'verified_granted' else 'verified_revoked' end,
    v_admin,
    p_user_id,
    jsonb_build_object('is_verified', coalesce(p_verified, false))
  );

  return v_updated;
end;
$$;

create or replace function public.admin_set_user_role(
  p_user_id uuid,
  p_role text
)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid;
  v_target_current_role text;
  v_target_official boolean;
  v_target_email text;
  v_updated public.profiles;
begin
  v_admin := auth.uid();
  if not public.is_app_admin(v_admin) then
    raise exception 'Moderatör atama/görevden alma yetkisi yalnızca yöneticiye aittir.';
  end if;

  if p_user_id is null or p_user_id = v_admin then
    raise exception 'Kendi rolünüzü değiştiremezsiniz.';
  end if;

  if p_role not in ('user', 'moderator') then
    raise exception 'Yalnızca moderator veya user rolü atanabilir.';
  end if;

  select p.role, p.is_official, u.email
  into v_target_current_role, v_target_official, v_target_email
  from public.profiles p
  left join auth.users u on u.id = p.id
  where p.id = p_user_id;

  if v_target_current_role is null then
    raise exception 'Kullanıcı bulunamadı.';
  end if;

  if coalesce(v_target_official, false) or lower(coalesce(v_target_email, '')) = 'talko.helpdesk@outlook.com' then
    raise exception 'Resmî hesabın rolü değiştirilemez.';
  end if;

  if v_target_current_role = 'admin' or lower(coalesce(v_target_email, '')) = 'robloxenes930@gmail.com' then
    raise exception 'Yönetici rolü değiştirilemez.';
  end if;

  if v_target_current_role = p_role then
    select * into v_updated from public.profiles where id = p_user_id;
    return v_updated;
  end if;

  perform set_config('talko.privileged_profile_write', 'on', true);

  update public.profiles
  set role = p_role
  where id = p_user_id
  returning * into v_updated;

  insert into public.audit_logs (
    event_type,
    actor_id,
    target_user_id,
    metadata
  )
  values (
    case when p_role = 'moderator' then 'moderator_assigned' else 'moderator_revoked' end,
    v_admin,
    p_user_id,
    jsonb_build_object('previous_role', v_target_current_role, 'new_role', p_role)
  );

  return v_updated;
end;
$$;
