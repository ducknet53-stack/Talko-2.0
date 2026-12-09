-- =====================================================================
-- Talko 2.0 - Full Idempotent Database, Messaging & Storage Schema
-- Run this entire script in Supabase Dashboard -> SQL Editor.
-- Safe to re-run: preserves all existing auth, profile, chat, and message data.
-- =====================================================================

-- 1. PROFILES TABLE (Auth-linked user profiles)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null,
  username_lower text generated always as (lower(username)) stored,
  display_name text not null,
  about text not null default '',
  avatar_url text,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_username_format check (
    char_length(username) between 3 and 24
    and username ~ '^[a-zA-Z0-9_.]+$'
  ),
  constraint profiles_display_name_length check (
    char_length(trim(display_name)) between 1 and 40
  ),
  constraint profiles_about_length check (
    char_length(about) <= 160
  ),
  constraint profiles_username_lower_unique unique (username_lower)
);

alter table public.profiles add column if not exists last_seen_at timestamptz;

-- Automatically update updated_at on profile modifications
create or replace function public.set_profiles_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
before update on public.profiles
for each row
execute function public.set_profiles_updated_at();

-- Automatically create a profile row when a new user signs up via Supabase Auth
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
begin
  meta_username := nullif(trim(coalesce(new.raw_user_meta_data ->> 'username', '')), '');
  if meta_username is not null and meta_username ~ '^[a-zA-Z0-9_.]{3,24}$' then
    final_username := meta_username;
  else
    final_username := 'user_' || substr(replace(new.id::text, '-', ''), 1, 10);
  end if;

  meta_display_name := nullif(trim(left(trim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), 40)), '');
  final_display_name := coalesce(meta_display_name, left(final_username, 40));

  insert into public.profiles (id, username, display_name)
  values (new.id, final_username, final_display_name)
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row
execute function public.handle_new_user();

-- Safely backfill missing profiles for any existing auth.users without modifying existing profiles
insert into public.profiles (id, username, display_name)
select
  u.id,
  case
    when nullif(trim(coalesce(u.raw_user_meta_data ->> 'username', '')), '') ~ '^[a-zA-Z0-9_.]{3,24}$'
      and not exists (
        select 1
        from public.profiles p2
        where p2.username_lower = lower(trim(u.raw_user_meta_data ->> 'username'))
      )
    then trim(u.raw_user_meta_data ->> 'username')
    else 'user_' || substr(replace(u.id::text, '-', ''), 1, 10)
  end,
  coalesce(
    nullif(trim(left(trim(coalesce(u.raw_user_meta_data ->> 'display_name', '')), 40)), ''),
    'user_' || substr(replace(u.id::text, '-', ''), 1, 10)
  )
from auth.users u
where not exists (
  select 1 from public.profiles p where p.id = u.id
)
on conflict (id) do nothing;

-- Safe username availability check (returns only boolean, exposes no profile rows)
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
    and not exists (
      select 1
      from public.profiles
      where username_lower = lower(trim(candidate))
    );
$$;

revoke all on function public.is_username_available(text) from public;
grant execute on function public.is_username_available(text) to anon, authenticated;

-- Update authenticated user's real last_seen_at timestamp
create or replace function public.touch_last_seen()
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_now timestamptz := now();
begin
  v_user := auth.uid();
  if v_user is null then
    raise exception 'Oturum doğrulanamadı.';
  end if;

  update public.profiles
  set last_seen_at = v_now
  where id = v_user;

  return v_now;
end;
$$;

revoke all on function public.touch_last_seen() from public;
grant execute on function public.touch_last_seen() to authenticated;

-- Profiles RLS
alter table public.profiles enable row level security;

revoke all on public.profiles from anon;
grant select, insert, update on public.profiles to authenticated;

drop policy if exists "Authenticated users can view profiles" on public.profiles;
create policy "Authenticated users can view profiles"
on public.profiles
for select
to authenticated
using (true);

drop policy if exists "Users can insert their own profile" on public.profiles;
create policy "Users can insert their own profile"
on public.profiles
for insert
to authenticated
with check (auth.uid() = id);

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
on public.profiles
for update
to authenticated
using (auth.uid() = id)
with check (auth.uid() = id);

-- =====================================================================
-- 2. CONVERSATIONS, PARTICIPANTS & MESSAGES TABLES (WITH MEDIA FIELDS)
-- =====================================================================

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  is_group boolean not null default false,
  direct_key text,
  title text,
  avatar_url text,
  created_by uuid references public.profiles (id) on delete set null,
  last_message_text text,
  last_message_at timestamptz,
  last_message_sender_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.conversations add column if not exists is_group boolean not null default false;
alter table public.conversations add column if not exists direct_key text;
alter table public.conversations add column if not exists title text;
alter table public.conversations add column if not exists avatar_url text;
alter table public.conversations add column if not exists created_by uuid references public.profiles (id) on delete set null;
alter table public.conversations add column if not exists last_message_text text;
alter table public.conversations add column if not exists last_message_at timestamptz;
alter table public.conversations add column if not exists last_message_sender_id uuid references public.profiles (id) on delete set null;
alter table public.conversations add column if not exists created_at timestamptz not null default now();
alter table public.conversations add column if not exists updated_at timestamptz not null default now();

create unique index if not exists idx_conversations_direct_key_unique
  on public.conversations (direct_key);

create table if not exists public.conversation_participants (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  last_delivered_at timestamptz not null default now(),
  last_read_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

alter table public.conversation_participants add column if not exists last_delivered_at timestamptz;
update public.conversation_participants
set last_delivered_at = last_read_at
where last_delivered_at is null;
alter table public.conversation_participants alter column last_delivered_at set default now();
alter table public.conversation_participants alter column last_delivered_at set not null;

create index if not exists idx_conversation_participants_user_id
  on public.conversation_participants (user_id, conversation_id);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  body text not null default '',
  message_type text not null default 'text',
  media_path text,
  media_url text,
  media_mime text,
  media_size bigint,
  edited_at timestamptz,
  deleted_at timestamptz,
  deleted_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.messages add column if not exists message_type text not null default 'text';
alter table public.messages add column if not exists media_path text;
alter table public.messages add column if not exists media_url text;
alter table public.messages add column if not exists media_mime text;
alter table public.messages add column if not exists media_size bigint;
alter table public.messages add column if not exists edited_at timestamptz;
alter table public.messages add column if not exists deleted_at timestamptz;
alter table public.messages add column if not exists deleted_by uuid references public.profiles (id) on delete set null;
alter table public.messages alter column body set default '';

alter table public.messages drop constraint if exists messages_body_length;
alter table public.messages drop constraint if exists messages_body_content_check;
alter table public.messages add constraint messages_body_content_check check (
  char_length(body) <= 4000
  and message_type in ('text', 'image')
  and (
    (
      deleted_at is not null
      and body = ''
      and media_path is null
      and media_url is null
    )
    or (
      deleted_at is null
      and (
        (message_type = 'text' and char_length(trim(body)) >= 1)
        or (
          message_type = 'image'
          and nullif(trim(coalesce(media_path, media_url, '')), '') is not null
        )
      )
    )
  )
);

create index if not exists idx_messages_conversation_created_at
  on public.messages (conversation_id, created_at asc);

-- =====================================================================
-- 3. MEMBERSHIP HELPER, LAST-MESSAGE TRIGGER & MESSAGING FUNCTIONS
-- =====================================================================

-- Non-recursive membership check used by RLS & Storage policies
create or replace function public.is_conversation_member(
  conv_id uuid,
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
    from public.conversation_participants
    where conversation_id = conv_id
      and user_id = check_user_id
  );
$$;

revoke all on function public.is_conversation_member(uuid, uuid) from public;
grant execute on function public.is_conversation_member(uuid, uuid) to authenticated;

-- Keep conversation last_message metadata & sender read state synced on every message insert
create or replace function public.handle_new_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_preview text;
begin
  if new.message_type = 'image' then
    if char_length(trim(coalesce(new.body, ''))) > 0 then
      v_preview := left('📷 ' || trim(new.body), 200);
    else
      v_preview := '📷 Fotoğraf';
    end if;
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

  update public.conversation_participants
  set
    last_delivered_at = greatest(last_delivered_at, new.created_at),
    last_read_at = greatest(last_read_at, new.created_at)
  where conversation_id = new.conversation_id
    and user_id = new.sender_id;

  return new;
end;
$$;

drop trigger if exists trg_messages_update_conversation on public.messages;
create trigger trg_messages_update_conversation
after insert on public.messages
for each row
execute function public.handle_new_message();

-- Atomically get or create a 1-on-1 conversation (needed before uploading private chat images)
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

  if p_recipient_id is null or p_recipient_id = v_sender then
    raise exception 'Geçersiz alıcı kullanıcı.';
  end if;

  if not exists (select 1 from public.profiles where id = p_recipient_id) then
    raise exception 'Alıcı kullanıcı profili bulunamadı.';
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

-- Atomically find or create a 1-on-1 conversation and insert text or image message
drop function if exists public.send_direct_message(uuid, text);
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

-- Atomically create a group conversation and add creator + selected members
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

  v_clean_title := trim(coalesce(p_title, ''));
  if char_length(v_clean_title) < 1 or char_length(v_clean_title) > 60 then
    raise exception 'Grup adı 1 ile 60 karakter arasında olmalıdır.';
  end if;

  select array_agg(distinct p.id)
  into v_valid_members
  from public.profiles p
  where p.id = any(coalesce(p_member_ids, array[]::uuid[]))
    and p.id <> v_creator;

  if coalesce(array_length(v_valid_members, 1), 0) < 1 then
    raise exception 'Gruba en az 1 başka kullanıcı eklemelisiniz.';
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

revoke all on function public.create_group_conversation(text, uuid[]) from public;
grant execute on function public.create_group_conversation(text, uuid[]) to authenticated;

-- Check whether a user is the active group admin (creator & current member)
create or replace function public.is_group_admin(
  conv_id uuid,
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
    from public.conversations c
    where c.id = conv_id
      and c.is_group = true
      and c.created_by = check_user_id
  ) and public.is_conversation_member(conv_id, check_user_id);
$$;

revoke all on function public.is_group_admin(uuid, uuid) from public;
grant execute on function public.is_group_admin(uuid, uuid) to authenticated;

-- Admin-only: update group title and/or group avatar URL
create or replace function public.update_group_info(
  p_conversation_id uuid,
  p_title text default null,
  p_avatar_url text default null,
  p_clear_avatar boolean default false
)
returns public.conversations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_clean_title text;
  v_conv public.conversations;
begin
  v_user := auth.uid();
  if v_user is null then
    raise exception 'Oturum doğrulanamadı.';
  end if;

  if not public.is_group_admin(p_conversation_id, v_user) then
    raise exception 'Bu işlem için grup yöneticisi yetkisi gereklidir.';
  end if;

  if p_title is not null then
    v_clean_title := trim(p_title);
    if char_length(v_clean_title) < 1 or char_length(v_clean_title) > 60 then
      raise exception 'Grup adı 1 ile 60 karakter arasında olmalıdır.';
    end if;
  end if;

  update public.conversations
  set
    title = case when p_title is not null then v_clean_title else title end,
    avatar_url = case
      when p_clear_avatar then null
      when p_avatar_url is not null then nullif(trim(p_avatar_url), '')
      else avatar_url
    end,
    updated_at = now()
  where id = p_conversation_id
    and is_group = true
  returning * into v_conv;

  if v_conv.id is null then
    raise exception 'Grup bulunamadı.';
  end if;

  return v_conv;
end;
$$;

revoke all on function public.update_group_info(uuid, text, text, boolean) from public;
grant execute on function public.update_group_info(uuid, text, text, boolean) to authenticated;

-- Admin-only: add existing users to a group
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

  if not public.is_group_admin(p_conversation_id, v_user) then
    raise exception 'Üye eklemek için grup yöneticisi yetkisi gereklidir.';
  end if;

  select array_agg(distinct p.id)
  into v_valid_members
  from public.profiles p
  where p.id = any(coalesce(p_member_ids, array[]::uuid[]))
    and not exists (
      select 1
      from public.conversation_participants cp
      where cp.conversation_id = p_conversation_id
        and cp.user_id = p.id
    );

  if coalesce(array_length(v_valid_members, 1), 0) = 0 then
    raise exception 'Eklenecek yeni kullanıcı bulunamadı.';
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

revoke all on function public.add_group_members(uuid, uuid[]) from public;
grant execute on function public.add_group_members(uuid, uuid[]) to authenticated;

-- Admin-only: remove a member from a group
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
  v_deleted integer := 0;
begin
  v_user := auth.uid();
  if v_user is null then
    raise exception 'Oturum doğrulanamadı.';
  end if;

  if not public.is_group_admin(p_conversation_id, v_user) then
    raise exception 'Üye çıkarmak için grup yöneticisi yetkisi gereklidir.';
  end if;

  if p_member_id is null or p_member_id = v_user then
    raise exception 'Gruptan çıkmak için ayrılma seçeneğini kullanın.';
  end if;

  delete from public.conversation_participants
  where conversation_id = p_conversation_id
    and user_id = p_member_id;

  get diagnostics v_deleted = row_count;

  if v_deleted = 0 then
    raise exception 'Kullanıcı bu grubun üyesi değil.';
  end if;

  update public.conversations
  set updated_at = now()
  where id = p_conversation_id;

  return true;
end;
$$;

revoke all on function public.remove_group_member(uuid, uuid) from public;
grant execute on function public.remove_group_member(uuid, uuid) to authenticated;

-- Member action: leave a group (transfers admin if creator leaves and others remain)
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

-- List active conversations visible to the signed-in user (enforces RLS via security invoker)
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
      p.id,
      p.display_name,
      p.username,
      p.avatar_url,
      p.about,
      p.last_seen_at
    from public.conversation_participants cp2
    join public.profiles p
      on p.id = cp2.user_id
    where cp2.conversation_id = c.id
      and cp2.user_id <> auth.uid()
    limit 1
  ) other_profile
    on not c.is_group
  where my_cp.user_id = auth.uid()
    and (c.last_message_at is not null or c.is_group = true)
  order by coalesce(c.last_message_at, c.created_at) desc;
$$;

revoke all on function public.list_my_conversations() from public;
grant execute on function public.list_my_conversations() to authenticated;

-- Find existing 1-on-1 conversation id if one exists (enforces RLS via security invoker)
create or replace function public.find_direct_conversation(p_other_user_id uuid)
returns uuid
language sql
stable
security invoker
set search_path = public
as $$
  select c.id
  from public.conversations c
  where c.is_group = false
    and auth.uid() is not null
    and p_other_user_id is not null
    and c.direct_key = (
      least(auth.uid()::text, p_other_user_id::text)
      || ':' ||
      greatest(auth.uid()::text, p_other_user_id::text)
    )
  limit 1;
$$;

revoke all on function public.find_direct_conversation(uuid) from public;
grant execute on function public.find_direct_conversation(uuid) to authenticated;

-- Mark conversations as delivered for the signed-in recipient using server timestamp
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

-- Mark a conversation as delivered & read for the signed-in member using server timestamp
create or replace function public.mark_conversation_read(
  p_conversation_id uuid
)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_now timestamptz := now();
  v_max_msg_ts timestamptz;
  v_target_ts timestamptz;
begin
  v_user := auth.uid();
  if v_user is null then
    raise exception 'Oturum doğrulanamadı.';
  end if;

  if p_conversation_id is null or not public.is_conversation_member(p_conversation_id, v_user) then
    raise exception 'Bu sohbete erişim yetkiniz yok.';
  end if;

  select max(m.created_at)
  into v_max_msg_ts
  from public.messages m
  where m.conversation_id = p_conversation_id;

  if v_max_msg_ts is null then
    return v_now;
  end if;

  v_target_ts := greatest(v_now, v_max_msg_ts);

  update public.conversation_participants
  set
    last_delivered_at = greatest(last_delivered_at, v_target_ts),
    last_read_at = greatest(last_read_at, v_target_ts)
  where conversation_id = p_conversation_id
    and user_id = v_user
    and (
      last_read_at < v_max_msg_ts
      or last_delivered_at < v_max_msg_ts
    );

  return v_target_ts;
end;
$$;

revoke all on function public.mark_conversation_read(uuid) from public;
grant execute on function public.mark_conversation_read(uuid) to authenticated;

-- Sender-only: edit own non-deleted message body & keep conversation preview synced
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

-- Sender-only: delete own message for everyone and erase stored message content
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

-- =====================================================================
-- 4. MESSAGING ROW LEVEL SECURITY (RLS) POLICIES
-- =====================================================================

alter table public.conversations enable row level security;
alter table public.conversation_participants enable row level security;
alter table public.conversation_participants replica identity full;
alter table public.messages enable row level security;
alter table public.messages replica identity full;

revoke all on public.conversations from anon, authenticated;
revoke all on public.conversation_participants from anon, authenticated;
revoke all on public.messages from anon, authenticated;

grant select on public.conversations to authenticated;
grant select on public.conversation_participants to authenticated;
grant update (last_read_at) on public.conversation_participants to authenticated;
grant select, insert on public.messages to authenticated;

drop policy if exists "Members can view their conversations" on public.conversations;
create policy "Members can view their conversations"
on public.conversations
for select
to authenticated
using (public.is_conversation_member(id));

drop policy if exists "Members can view conversation participants" on public.conversation_participants;
create policy "Members can view conversation participants"
on public.conversation_participants
for select
to authenticated
using (public.is_conversation_member(conversation_id));

drop policy if exists "Users can update their own read timestamp" on public.conversation_participants;
create policy "Users can update their own read timestamp"
on public.conversation_participants
for update
to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

drop policy if exists "Members can view messages in their conversations" on public.messages;
create policy "Members can view messages in their conversations"
on public.messages
for select
to authenticated
using (public.is_conversation_member(conversation_id));

drop policy if exists "Members can send messages to their conversations" on public.messages;
create policy "Members can send messages to their conversations"
on public.messages
for insert
to authenticated
with check (
  sender_id = auth.uid()
  and public.is_conversation_member(conversation_id)
  and edited_at is null
  and deleted_at is null
  and deleted_by is null
);

-- =====================================================================
-- 5. SUPABASE STORAGE BUCKETS & ACCESS POLICIES (AVATARS & CHAT MEDIA)
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars',
  'avatars',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'chat-media',
  'chat-media',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Avatars: any signed-in user can view; users can only upload/update/delete inside their own {uid}/ folder
drop policy if exists "Talko avatars public read" on storage.objects;
create policy "Talko avatars public read"
on storage.objects
for select
to public
using (bucket_id = 'avatars');

drop policy if exists "Talko avatars owner insert" on storage.objects;
create policy "Talko avatars owner insert"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'avatars'
  and auth.uid() is not null
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Talko avatars owner update" on storage.objects;
create policy "Talko avatars owner update"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'avatars'
  and auth.uid() is not null
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id = 'avatars'
  and auth.uid() is not null
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Talko avatars owner delete" on storage.objects;
create policy "Talko avatars owner delete"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'avatars'
  and auth.uid() is not null
  and (storage.foldername(name))[1] = auth.uid()::text
);

-- Chat media (private bucket): path convention is {conversation_id}/{user_id}/{filename}
-- Only conversation members can read; only members can upload inside their own {conversation_id}/{uid}/ folder
drop policy if exists "Talko chat media member select" on storage.objects;
create policy "Talko chat media member select"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'chat-media'
  and auth.uid() is not null
  and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and public.is_conversation_member(((storage.foldername(name))[1])::uuid)
);

drop policy if exists "Talko chat media member insert" on storage.objects;
create policy "Talko chat media member insert"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'chat-media'
  and auth.uid() is not null
  and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and (storage.foldername(name))[2] = auth.uid()::text
  and public.is_conversation_member(((storage.foldername(name))[1])::uuid)
);

drop policy if exists "Talko chat media owner delete" on storage.objects;
create policy "Talko chat media owner delete"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'chat-media'
  and auth.uid() is not null
  and (storage.foldername(name))[2] = auth.uid()::text
);

-- =====================================================================
-- 6. SUPABASE REALTIME PUBLICATION (SAFE FOR ALL PUBLICATION MODES)
-- =====================================================================

do $$
begin
  if exists (
    select 1
    from pg_publication
    where pubname = 'supabase_realtime'
      and not puballtables
  ) then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'profiles'
    ) then
      alter publication supabase_realtime add table public.profiles;
    end if;

    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'messages'
    ) then
      alter publication supabase_realtime add table public.messages;
    end if;

    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'conversations'
    ) then
      alter publication supabase_realtime add table public.conversations;
    end if;

    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'conversation_participants'
    ) then
      alter publication supabase_realtime add table public.conversation_participants;
    end if;
  end if;
end
$$;

-- =====================================================================
-- 7. ADMIN & MODERATOR SYSTEM (STAGE 1)
-- =====================================================================

-- 1. PROFILES TABLOSU: ROL VE DOĞRULAMA (MAVİ TİK) ALANLARI
alter table public.profiles
  add column if not exists role text not null default 'user';

alter table public.profiles
  drop constraint if exists profiles_role_check;

alter table public.profiles
  add constraint profiles_role_check check (role in ('user', 'moderator', 'admin'));

alter table public.profiles
  add column if not exists is_verified boolean not null default false;

alter table public.profiles
  add column if not exists verified_at timestamptz;

alter table public.profiles
  add column if not exists verified_by uuid references public.profiles (id) on delete set null;

create index if not exists idx_profiles_role on public.profiles (role);

-- Yetkili hesapların ilk rol ataması (auth.users üzerinden güvenli eşleştirme)
update public.profiles p
set role = case
  when lower(u.email) = 'robloxenes930@gmail.com' then 'admin'
  when lower(u.email) = 'muse@gmail.com' then 'moderator'
  else p.role
end
from auth.users u
where u.id = p.id
  and lower(u.email) in ('robloxenes930@gmail.com', 'muse@gmail.com');

-- Yeni kayıt olan kullanıcılar için rol atamasını handle_new_user() içinde koru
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
begin
  if lower(coalesce(new.email, '')) = 'robloxenes930@gmail.com' then
    assigned_role := 'admin';
  elsif lower(coalesce(new.email, '')) = 'muse@gmail.com' then
    assigned_role := 'moderator';
  end if;

  meta_username := nullif(trim(coalesce(new.raw_user_meta_data ->> 'username', '')), '');
  if meta_username is not null and meta_username ~ '^[a-zA-Z0-9_.]{3,24}$' then
    final_username := meta_username;
  else
    final_username := 'user_' || substr(replace(new.id::text, '-', ''), 1, 10);
  end if;

  meta_display_name := nullif(trim(left(trim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), 40)), '');
  final_display_name := coalesce(meta_display_name, left(final_username, 40));

  insert into public.profiles (id, username, display_name, role)
  values (new.id, final_username, final_display_name, assigned_role)
  on conflict (id) do update
    set role = case
      when assigned_role in ('admin', 'moderator') then assigned_role
      else public.profiles.role
    end;

  return new;
end;
$$;

-- Normal kullanıcıların role / is_verified alanlarını doğrudan değiştirmesini engelle
create or replace function public.protect_profile_privileged_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if coalesce(current_setting('talko.privileged_profile_write', true), '') <> 'on' then
    if new.role is distinct from old.role then
      raise exception 'Rol bilgisi yalnızca yönetici tarafından değiştirilebilir.';
    end if;

    if new.is_verified is distinct from old.is_verified
       or new.verified_at is distinct from old.verified_at
       or new.verified_by is distinct from old.verified_by then
      raise exception 'Doğrulama rozeti yalnızca yönetici tarafından yönetilebilir.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_profile_privileged_columns on public.profiles;
create trigger trg_protect_profile_privileged_columns
before update on public.profiles
for each row
execute function public.protect_profile_privileged_columns();

revoke update on public.profiles from authenticated;
grant update (username, display_name, about, avatar_url, last_seen_at) on public.profiles to authenticated;

-- =====================================================================
-- 2. UYGULAMA AYARLARI, BAN, SUSTURMA, ŞİKÂYET VE DENETİM LOGU TABLOLARI
-- =====================================================================

create table if not exists public.app_settings (
  id integer primary key default 1 check (id = 1),
  verified_badge_url text,
  verified_badge_path text,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);

insert into public.app_settings (id)
values (1)
on conflict (id) do nothing;

create table if not exists public.user_bans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  banned_by uuid references public.profiles (id) on delete set null,
  reason text not null,
  duration_minutes integer,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid references public.profiles (id) on delete set null,
  constraint user_bans_reason_length check (char_length(trim(reason)) between 1 and 500),
  constraint user_bans_duration_positive check (duration_minutes is null or duration_minutes > 0)
);

create index if not exists idx_user_bans_user_created
  on public.user_bans (user_id, created_at desc);

create table if not exists public.user_mutes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  muted_by uuid references public.profiles (id) on delete set null,
  reason text not null,
  duration_minutes integer,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid references public.profiles (id) on delete set null,
  constraint user_mutes_reason_length check (char_length(trim(reason)) between 1 and 500),
  constraint user_mutes_duration_positive check (duration_minutes is null or duration_minutes > 0)
);

create index if not exists idx_user_mutes_user_created
  on public.user_mutes (user_id, created_at desc);

create table if not exists public.moderation_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reported_user_id uuid not null references public.profiles (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete set null,
  message_id uuid references public.messages (id) on delete set null,
  message_excerpt text not null default '',
  reason text not null,
  status text not null default 'pending' check (status in ('pending', 'reviewed', 'dismissed')),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now(),
  constraint moderation_reports_reason_length check (char_length(trim(reason)) between 1 and 500)
);

create index if not exists idx_moderation_reports_status_created
  on public.moderation_reports (status, created_at desc);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  event_type text not null check (
    event_type in (
      'message_sent',
      'message_edited',
      'message_deleted',
      'user_banned',
      'user_unbanned',
      'user_muted',
      'user_unmuted',
      'verified_granted',
      'verified_revoked',
      'badge_asset_updated',
      'moderator_assigned',
      'moderator_revoked',
      'report_created',
      'report_reviewed'
    )
  ),
  actor_id uuid references public.profiles (id) on delete set null,
  target_user_id uuid references public.profiles (id) on delete set null,
  conversation_id uuid references public.conversations (id) on delete set null,
  target_message_id uuid references public.messages (id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_logs_created_at
  on public.audit_logs (created_at desc);

create index if not exists idx_audit_logs_actor_created
  on public.audit_logs (actor_id, created_at desc);

create index if not exists idx_audit_logs_target_message
  on public.audit_logs (target_message_id);

-- =====================================================================
-- 3. YETKİ, BAN VE SUSTURMA DOĞRULAMA FONKSİYONLARI
-- =====================================================================

create or replace function public.get_user_role(
  check_user_id uuid default auth.uid()
)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select p.role from public.profiles p where p.id = check_user_id),
    'user'
  );
$$;

revoke all on function public.get_user_role(uuid) from public;
grant execute on function public.get_user_role(uuid) to authenticated;

create or replace function public.is_app_admin(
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
      and p.role = 'admin'
  );
$$;

revoke all on function public.is_app_admin(uuid) from public;
grant execute on function public.is_app_admin(uuid) to authenticated;

create or replace function public.is_app_moderator(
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
      and p.role = 'moderator'
  );
$$;

revoke all on function public.is_app_moderator(uuid) from public;
grant execute on function public.is_app_moderator(uuid) to authenticated;

create or replace function public.is_app_staff(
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
      and p.role in ('admin', 'moderator')
  );
$$;

revoke all on function public.is_app_staff(uuid) from public;
grant execute on function public.is_app_staff(uuid) to authenticated;

create or replace function public.is_user_banned(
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
    from public.user_bans b
    where b.user_id = check_user_id
      and b.revoked_at is null
      and (b.expires_at is null or b.expires_at > now())
  );
$$;

revoke all on function public.is_user_banned(uuid) from public;
grant execute on function public.is_user_banned(uuid) to authenticated;

create or replace function public.is_user_muted(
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
    from public.user_mutes m
    where m.user_id = check_user_id
      and m.revoked_at is null
      and (m.expires_at is null or m.expires_at > now())
  );
$$;

revoke all on function public.is_user_muted(uuid) from public;
grant execute on function public.is_user_muted(uuid) to authenticated;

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

-- =====================================================================
-- 4. MEVCUT MESAJLAŞMA VE SOHBET FONKSİYONLARINA BAN/MUTE KORUMASI EKLE
-- =====================================================================

create or replace function public.touch_last_seen()
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_now timestamptz := now();
begin
  v_user := auth.uid();
  if v_user is null then
    raise exception 'Oturum doğrulanamadı.';
  end if;

  if public.is_user_banned(v_user) then
    raise exception 'Hesabınız askıya alındığı için bu işlem gerçekleştirilemez.';
  end if;

  update public.profiles
  set last_seen_at = v_now
  where id = v_user;

  return v_now;
end;
$$;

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
    and not public.is_user_banned(p.id);

  if coalesce(array_length(v_valid_members, 1), 0) < 1 then
    raise exception 'Gruba en az 1 aktif kullanıcı eklemelisiniz.';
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

create or replace function public.update_group_info(
  p_conversation_id uuid,
  p_title text default null,
  p_avatar_url text default null,
  p_clear_avatar boolean default false
)
returns public.conversations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_clean_title text;
  v_conv public.conversations;
begin
  v_user := auth.uid();
  if v_user is null then
    raise exception 'Oturum doğrulanamadı.';
  end if;

  if public.is_user_banned(v_user) then
    raise exception 'Hesabınız banlandığı için bu işlemi yapamazsınız.';
  end if;

  if not public.is_group_admin(p_conversation_id, v_user) then
    raise exception 'Bu işlem için grup yöneticisi yetkisi gereklidir.';
  end if;

  if p_title is not null then
    v_clean_title := trim(p_title);
    if char_length(v_clean_title) < 1 or char_length(v_clean_title) > 60 then
      raise exception 'Grup adı 1 ile 60 karakter arasında olmalıdır.';
    end if;
  end if;

  update public.conversations
  set
    title = case when p_title is not null then v_clean_title else title end,
    avatar_url = case
      when p_clear_avatar then null
      when p_avatar_url is not null then nullif(trim(p_avatar_url), '')
      else avatar_url
    end,
    updated_at = now()
  where id = p_conversation_id
    and is_group = true
  returning * into v_conv;

  if v_conv.id is null then
    raise exception 'Grup bulunamadı.';
  end if;

  return v_conv;
end;
$$;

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
  v_deleted integer := 0;
begin
  v_user := auth.uid();
  if v_user is null then
    raise exception 'Oturum doğrulanamadı.';
  end if;

  if public.is_user_banned(v_user) then
    raise exception 'Hesabınız banlandığı için bu işlemi yapamazsınız.';
  end if;

  if not public.is_group_admin(p_conversation_id, v_user) then
    raise exception 'Üye çıkarmak için grup yöneticisi yetkisi gereklidir.';
  end if;

  if p_member_id is null or p_member_id = v_user then
    raise exception 'Gruptan çıkmak için ayrılma seçeneğini kullanın.';
  end if;

  delete from public.conversation_participants
  where conversation_id = p_conversation_id
    and user_id = p_member_id;

  get diagnostics v_deleted = row_count;

  if v_deleted = 0 then
    raise exception 'Kullanıcı bu grubun üyesi değil.';
  end if;

  update public.conversations
  set updated_at = now()
  where id = p_conversation_id;

  return true;
end;
$$;

create or replace function public.mark_conversation_read(
  p_conversation_id uuid
)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_now timestamptz := now();
  v_max_msg_ts timestamptz;
  v_target_ts timestamptz;
begin
  v_user := auth.uid();
  if v_user is null then
    raise exception 'Oturum doğrulanamadı.';
  end if;

  if public.is_user_banned(v_user) then
    return v_now;
  end if;

  if p_conversation_id is null or not public.is_conversation_member(p_conversation_id, v_user) then
    raise exception 'Bu sohbete erişim yetkiniz yok.';
  end if;

  select max(m.created_at)
  into v_max_msg_ts
  from public.messages m
  where m.conversation_id = p_conversation_id;

  if v_max_msg_ts is null then
    return v_now;
  end if;

  v_target_ts := greatest(v_now, v_max_msg_ts);

  update public.conversation_participants
  set
    last_delivered_at = greatest(last_delivered_at, v_target_ts),
    last_read_at = greatest(last_read_at, v_target_ts)
  where conversation_id = p_conversation_id
    and user_id = v_user
    and (
      last_read_at < v_max_msg_ts
      or last_delivered_at < v_max_msg_ts
    );

  return v_target_ts;
end;
$$;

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

-- list_my_conversations: other_is_verified ve other_is_banned eklendi + banlı kullanıcı için boş döner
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
  order by
    coalesce(c.last_message_at, c.created_at) desc,
    c.updated_at desc,
    c.id desc;
$$;

revoke all on function public.list_my_conversations() from public;
grant execute on function public.list_my_conversations() to authenticated;

-- =====================================================================
-- 5. SOHBET OLAYLARI İÇİN OTOMATİK DENETİM KAYDI TRİGGER'I
--    (Silinen mesajların eski içeriği saklanmaz ve mevcut önizlemeler temizlenir)
-- =====================================================================

create or replace function public.log_message_audit_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.audit_logs (
      event_type,
      actor_id,
      conversation_id,
      target_message_id,
      metadata
    )
    values (
      'message_sent',
      new.sender_id,
      new.conversation_id,
      new.id,
      jsonb_build_object(
        'message_type', new.message_type,
        'preview', left(coalesce(new.body, ''), 500),
        'has_media', (new.media_path is not null or new.media_url is not null)
      )
    );
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.deleted_at is null and new.deleted_at is not null then
      -- Silinen mesajın eski içeriğini daha önce yazılmış log ve şikâyetlerden de temizle
      update public.audit_logs
      set metadata = (metadata - 'preview' - 'final_body') || jsonb_build_object('deleted', true)
      where target_message_id = new.id;

      update public.moderation_reports
      set message_excerpt = ''
      where message_id = new.id;

      insert into public.audit_logs (
        event_type,
        actor_id,
        conversation_id,
        target_message_id,
        metadata
      )
      values (
        'message_deleted',
        coalesce(new.deleted_by, new.sender_id),
        new.conversation_id,
        new.id,
        jsonb_build_object(
          'deleted_at', new.deleted_at,
          'deleted_by', coalesce(new.deleted_by, new.sender_id)
        )
      );
      return new;
    end if;

    if new.deleted_at is null
       and (new.body is distinct from old.body or new.edited_at is distinct from old.edited_at) then
      insert into public.audit_logs (
        event_type,
        actor_id,
        conversation_id,
        target_message_id,
        metadata
      )
      values (
        'message_edited',
        new.sender_id,
        new.conversation_id,
        new.id,
        jsonb_build_object(
          'message_type', new.message_type,
          'final_body', left(coalesce(new.body, ''), 500),
          'edited', true,
          'edited_at', new.edited_at
        )
      );
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_messages_audit_log on public.messages;
create trigger trg_messages_audit_log
after insert or update on public.messages
for each row
execute function public.log_message_audit_event();

-- =====================================================================
-- 6. YÖNETİCİ VE MODERATÖR RPC FONKSİYONLARI
-- =====================================================================

-- Oturum açan kullanıcının rolünü, mavi tik görselini ve aktif ban/susturma durumunu döndürür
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
  v_badge_url text;
  v_ban jsonb := null;
  v_mute jsonb := null;
begin
  v_user := auth.uid();
  if v_user is null then
    raise exception 'Oturum doğrulanamadı.';
  end if;

  select p.role, p.is_verified
  into v_role, v_is_verified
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
    'verified_badge_url', v_badge_url,
    'active_ban', v_ban,
    'active_mute', v_mute
  );
end;
$$;

revoke all on function public.get_my_moderation_status() from public;
grant execute on function public.get_my_moderation_status() to authenticated;

-- Yetkili kullanıcı listesi (admin e-posta görür, moderatör yalnızca moderasyon alanlarını görür)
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
    case p.role when 'admin' then 0 when 'moderator' then 1 else 2 end asc,
    p.display_name asc
  limit 200;
end;
$$;

revoke all on function public.staff_list_users(text) from public;
grant execute on function public.staff_list_users(text) to authenticated;

-- Yönetici: Kullanıcı banlama (süreli veya süresiz)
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

-- Yönetici: Ban kaldırma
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

-- Yönetici & Moderatör: Susturma (Moderatör yalnızca süreli susturma yapabilir)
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

  select role into v_target_role
  from public.profiles
  where id = p_user_id;

  if v_target_role is null then
    raise exception 'Kullanıcı bulunamadı.';
  end if;

  if v_target_role = 'admin' then
    raise exception 'Yönetici hesabı susturulamaz.';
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

revoke all on function public.moderation_mute_user(uuid, text, integer) from public;
grant execute on function public.moderation_mute_user(uuid, text, integer) to authenticated;

-- Yönetici & Moderatör: Susturma kaldırma
create or replace function public.moderation_unmute_user(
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
  v_count integer := 0;
begin
  v_actor := auth.uid();
  v_actor_role := public.get_user_role(v_actor);

  if v_actor_role not in ('admin', 'moderator') then
    raise exception 'Susturma kaldırma yetkiniz bulunmuyor.';
  end if;

  select role into v_target_role
  from public.profiles
  where id = p_user_id;

  if v_actor_role = 'moderator' and v_target_role in ('admin', 'moderator') then
    raise exception 'Moderatörler yetkili hesapların susturmasını kaldıramaz.';
  end if;

  update public.user_mutes
  set
    revoked_at = now(),
    revoked_by = v_actor
  where user_id = p_user_id
    and revoked_at is null
    and (expires_at is null or expires_at > now());

  get diagnostics v_count = row_count;
  if v_count = 0 then
    raise exception 'Kullanıcı için aktif bir susturma kaydı bulunamadı.';
  end if;

  insert into public.audit_logs (
    event_type,
    actor_id,
    target_user_id,
    metadata
  )
  values (
    'user_unmuted',
    v_actor,
    p_user_id,
    jsonb_build_object('revoked_at', now())
  );

  return true;
end;
$$;

revoke all on function public.moderation_unmute_user(uuid) from public;
grant execute on function public.moderation_unmute_user(uuid) to authenticated;

-- Yönetici: Mavi tik verme ve kaldırma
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
  v_updated public.profiles;
begin
  v_admin := auth.uid();
  if not public.is_app_admin(v_admin) then
    raise exception 'Mavi tik işlemi yalnızca yönetici tarafından yapılabilir.';
  end if;

  if p_user_id is null then
    raise exception 'Geçersiz kullanıcı kimliği.';
  end if;

  perform set_config('talko.privileged_profile_write', 'on', true);

  update public.profiles
  set
    is_verified = coalesce(p_verified, false),
    verified_at = case when coalesce(p_verified, false) then now() else null end,
    verified_by = case when coalesce(p_verified, false) then v_admin else null end
  where id = p_user_id
  returning * into v_updated;

  if v_updated.id is null then
    raise exception 'Kullanıcı bulunamadı.';
  end if;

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

revoke all on function public.admin_set_verified(uuid, boolean) from public;
grant execute on function public.admin_set_verified(uuid, boolean) to authenticated;

-- Yönetici: Mavi tik PNG görselini güncelleme veya varsayılana döndürme
create or replace function public.admin_update_verified_badge_asset(
  p_badge_url text default null,
  p_badge_path text default null
)
returns public.app_settings
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid;
  v_settings public.app_settings;
  v_clean_url text;
  v_clean_path text;
begin
  v_admin := auth.uid();
  if not public.is_app_admin(v_admin) then
    raise exception 'Mavi tik görseli yalnızca yönetici tarafından güncellenebilir.';
  end if;

  v_clean_url := nullif(trim(coalesce(p_badge_url, '')), '');
  v_clean_path := nullif(trim(coalesce(p_badge_path, '')), '');

  insert into public.app_settings (
    id,
    verified_badge_url,
    verified_badge_path,
    updated_at,
    updated_by
  )
  values (1, v_clean_url, v_clean_path, now(), v_admin)
  on conflict (id) do update
    set
      verified_badge_url = excluded.verified_badge_url,
      verified_badge_path = excluded.verified_badge_path,
      updated_at = excluded.updated_at,
      updated_by = excluded.updated_by
  returning * into v_settings;

  insert into public.audit_logs (
    event_type,
    actor_id,
    metadata
  )
  values (
    'badge_asset_updated',
    v_admin,
    jsonb_build_object(
      'has_custom_png', (v_clean_url is not null),
      'badge_path', v_clean_path
    )
  );

  return v_settings;
end;
$$;

revoke all on function public.admin_update_verified_badge_asset(text, text) from public;
grant execute on function public.admin_update_verified_badge_asset(text, text) to authenticated;

-- Yönetici: Moderatör atama ve görevden alma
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

  select p.role, u.email
  into v_target_current_role, v_target_email
  from public.profiles p
  left join auth.users u on u.id = p.id
  where p.id = p_user_id;

  if v_target_current_role is null then
    raise exception 'Kullanıcı bulunamadı.';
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

revoke all on function public.admin_set_user_role(uuid, text) from public;
grant execute on function public.admin_set_user_role(uuid, text) to authenticated;

-- Şikâyet / Mesajı moderasyon incelemesine gönderme
create or replace function public.submit_message_report(
  p_message_id uuid,
  p_reason text
)
returns public.moderation_reports
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_msg public.messages;
  v_reason text;
  v_report public.moderation_reports;
begin
  v_user := auth.uid();
  if v_user is null then
    raise exception 'Oturum doğrulanamadı.';
  end if;

  if public.is_user_banned(v_user) then
    raise exception 'Banlı kullanıcılar inceleme talebi oluşturamaz.';
  end if;

  v_reason := trim(coalesce(p_reason, ''));
  if char_length(v_reason) < 1 or char_length(v_reason) > 500 then
    raise exception 'Bildirim nedeni 1 ile 500 karakter arasında olmalıdır.';
  end if;

  select *
  into v_msg
  from public.messages
  where id = p_message_id;

  if v_msg.id is null then
    raise exception 'Mesaj bulunamadı.';
  end if;

  if not public.is_conversation_member(v_msg.conversation_id, v_user)
     and not public.is_app_staff(v_user) then
    raise exception 'Bu mesaja erişim yetkiniz yok.';
  end if;

  if v_msg.deleted_at is not null then
    raise exception 'Silinmiş bir mesaj incelemeye gönderilemez.';
  end if;

  insert into public.moderation_reports (
    reporter_id,
    reported_user_id,
    conversation_id,
    message_id,
    message_excerpt,
    reason
  )
  values (
    v_user,
    v_msg.sender_id,
    v_msg.conversation_id,
    v_msg.id,
    case
      when v_msg.message_type = 'image' and char_length(trim(coalesce(v_msg.body, ''))) = 0 then '📷 Fotoğraf'
      else left(coalesce(v_msg.body, ''), 300)
    end,
    v_reason
  )
  returning * into v_report;

  insert into public.audit_logs (
    event_type,
    actor_id,
    target_user_id,
    conversation_id,
    target_message_id,
    metadata
  )
  values (
    'report_created',
    v_user,
    v_msg.sender_id,
    v_msg.conversation_id,
    v_msg.id,
    jsonb_build_object('report_id', v_report.id, 'reason', v_reason)
  );

  return v_report;
end;
$$;

revoke all on function public.submit_message_report(uuid, text) from public;
grant execute on function public.submit_message_report(uuid, text) to authenticated;

-- Yetkili: Şikâyet listesi
create or replace function public.staff_list_reports(
  p_status text default null
)
returns table (
  id uuid,
  reporter_id uuid,
  reporter_name text,
  reporter_username text,
  reported_user_id uuid,
  reported_name text,
  reported_username text,
  conversation_id uuid,
  conversation_title text,
  is_group boolean,
  message_id uuid,
  message_excerpt text,
  message_deleted boolean,
  reason text,
  status text,
  reviewed_by uuid,
  reviewed_by_name text,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_app_staff(auth.uid()) then
    raise exception 'Bu işlem için yönetici veya moderatör yetkisi gereklidir.';
  end if;

  return query
  select
    r.id,
    r.reporter_id,
    coalesce(rep.display_name, 'Kullanıcı') as reporter_name,
    coalesce(rep.username, '') as reporter_username,
    r.reported_user_id,
    coalesce(tgt.display_name, 'Kullanıcı') as reported_name,
    coalesce(tgt.username, '') as reported_username,
    r.conversation_id,
    case
      when c.is_group then coalesce(nullif(trim(c.title), ''), 'Grup Sohbeti')
      else 'Birebir Sohbet'
    end as conversation_title,
    coalesce(c.is_group, false) as is_group,
    r.message_id,
    case when m.deleted_at is not null then '' else r.message_excerpt end as message_excerpt,
    (m.deleted_at is not null) as message_deleted,
    r.reason,
    r.status,
    r.reviewed_by,
    rev.display_name as reviewed_by_name,
    r.reviewed_at,
    r.review_note,
    r.created_at
  from public.moderation_reports r
  left join public.profiles rep on rep.id = r.reporter_id
  left join public.profiles tgt on tgt.id = r.reported_user_id
  left join public.profiles rev on rev.id = r.reviewed_by
  left join public.conversations c on c.id = r.conversation_id
  left join public.messages m on m.id = r.message_id
  where p_status is null or r.status = p_status
  order by
    case r.status when 'pending' then 0 when 'reviewed' then 1 else 2 end asc,
    r.created_at desc
  limit 150;
end;
$$;

revoke all on function public.staff_list_reports(text) from public;
grant execute on function public.staff_list_reports(text) to authenticated;

-- Yetkili: Şikâyet durumunu güncelleme
create or replace function public.staff_review_report(
  p_report_id uuid,
  p_status text,
  p_review_note text default null
)
returns public.moderation_reports
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid;
  v_updated public.moderation_reports;
  v_clean_note text;
begin
  v_actor := auth.uid();
  if not public.is_app_staff(v_actor) then
    raise exception 'Bu işlem için yönetici veya moderatör yetkisi gereklidir.';
  end if;

  if p_status not in ('pending', 'reviewed', 'dismissed') then
    raise exception 'Geçersiz inceleme durumu.';
  end if;

  v_clean_note := nullif(left(trim(coalesce(p_review_note, '')), 500), '');

  update public.moderation_reports
  set
    status = p_status,
    reviewed_by = case when p_status = 'pending' then null else v_actor end,
    reviewed_at = case when p_status = 'pending' then null else now() end,
    review_note = v_clean_note
  where id = p_report_id
  returning * into v_updated;

  if v_updated.id is null then
    raise exception 'Şikâyet kaydı bulunamadı.';
  end if;

  insert into public.audit_logs (
    event_type,
    actor_id,
    target_user_id,
    conversation_id,
    target_message_id,
    metadata
  )
  values (
    'report_reviewed',
    v_actor,
    v_updated.reported_user_id,
    v_updated.conversation_id,
    v_updated.message_id,
    jsonb_build_object(
      'report_id', v_updated.id,
      'status', p_status,
      'review_note', v_clean_note
    )
  );

  return v_updated;
end;
$$;

revoke all on function public.staff_review_report(uuid, text, text) from public;
grant execute on function public.staff_review_report(uuid, text, text) to authenticated;

-- Yetkili: Sohbet loglarını görüntüleme (silinen mesaj içeriği asla döndürülmez)
create or replace function public.staff_list_chat_logs(
  p_search text default null,
  p_limit integer default 120
)
returns table (
  message_id uuid,
  conversation_id uuid,
  is_group boolean,
  conversation_label text,
  sender_id uuid,
  sender_name text,
  sender_username text,
  sender_is_verified boolean,
  body text,
  message_type text,
  has_media boolean,
  edited_at timestamptz,
  deleted_at timestamptz,
  deleted_by uuid,
  deleted_by_name text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_query text;
  v_safe_limit integer;
begin
  if not public.is_app_staff(auth.uid()) then
    raise exception 'Sohbet loglarını görüntülemek için yetki gereklidir.';
  end if;

  v_query := nullif(lower(trim(coalesce(p_search, ''))), '');
  v_safe_limit := least(greatest(coalesce(p_limit, 120), 1), 250);

  return query
  select
    m.id as message_id,
    m.conversation_id,
    c.is_group,
    case
      when c.is_group then coalesce(nullif(trim(c.title), ''), 'Grup Sohbeti')
      else coalesce(
        (
          select string_agg(coalesce(p2.display_name, '@' || p2.username), ' ↔ ' order by p2.display_name)
          from public.conversation_participants cp2
          join public.profiles p2 on p2.id = cp2.user_id
          where cp2.conversation_id = c.id
        ),
        'Birebir Sohbet'
      )
    end as conversation_label,
    m.sender_id,
    coalesce(sp.display_name, 'Kullanıcı') as sender_name,
    coalesce(sp.username, '') as sender_username,
    coalesce(sp.is_verified, false) as sender_is_verified,
    case when m.deleted_at is not null then '' else m.body end as body,
    m.message_type,
    (m.deleted_at is null and (m.media_path is not null or m.media_url is not null)) as has_media,
    case when m.deleted_at is not null then null else m.edited_at end as edited_at,
    m.deleted_at,
    m.deleted_by,
    dp.display_name as deleted_by_name,
    m.created_at
  from public.messages m
  join public.conversations c on c.id = m.conversation_id
  left join public.profiles sp on sp.id = m.sender_id
  left join public.profiles dp on dp.id = m.deleted_by
  where v_query is null
     or lower(coalesce(sp.display_name, '')) like '%' || v_query || '%'
     or lower(coalesce(sp.username, '')) like '%' || v_query || '%'
     or (m.deleted_at is null and lower(m.body) like '%' || v_query || '%')
     or (c.is_group and lower(coalesce(c.title, '')) like '%' || v_query || '%')
  order by m.created_at desc
  limit v_safe_limit;
end;
$$;

revoke all on function public.staff_list_chat_logs(text, integer) from public;
grant execute on function public.staff_list_chat_logs(text, integer) to authenticated;

-- Yönetici: Sohbet loglarını DM / Grup bazında gruplayarak listeleme
create or replace function public.admin_list_chat_log_conversations(
  p_search text default null,
  p_type text default null,
  p_limit integer default 150
)
returns table (
  conversation_id uuid,
  is_group boolean,
  title text,
  avatar_url text,
  created_by uuid,
  created_at timestamptz,
  updated_at timestamptz,
  last_message_text text,
  last_message_at timestamptz,
  last_message_sender_name text,
  message_count bigint,
  member_count bigint,
  participants jsonb
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_query text;
  v_clean_type text;
  v_safe_limit integer;
begin
  if not public.is_app_admin(auth.uid()) then
    raise exception 'Sohbet loglarını görüntülemek için yönetici yetkisi gereklidir.';
  end if;

  v_query := nullif(lower(trim(coalesce(p_search, ''))), '');
  v_clean_type := lower(trim(coalesce(p_type, 'all')));
  if v_clean_type not in ('all', 'dm', 'group') then
    v_clean_type := 'all';
  end if;
  v_safe_limit := least(greatest(coalesce(p_limit, 150), 1), 300);

  return query
  select
    c.id as conversation_id,
    c.is_group,
    case
      when c.is_group then coalesce(nullif(trim(c.title), ''), 'Grup Sohbeti')
      else null
    end as title,
    case
      when c.is_group then c.avatar_url
      else null
    end as avatar_url,
    c.created_by,
    c.created_at,
    c.updated_at,
    case
      when latest_msg.id is not null then
        case
          when latest_msg.deleted_at is not null then 'Bu mesaj silindi'
          when latest_msg.message_type = 'image' then
            case
              when char_length(trim(coalesce(latest_msg.body, ''))) > 0
                then left('📷 ' || trim(latest_msg.body), 200)
              else '📷 Fotoğraf'
            end
          else left(coalesce(latest_msg.body, ''), 200)
        end
      else c.last_message_text
    end as last_message_text,
    coalesce(latest_msg.created_at, c.last_message_at) as last_message_at,
    latest_msg.sender_name as last_message_sender_name,
    coalesce(msg_stats.message_count, 0)::bigint as message_count,
    coalesce(part_stats.member_count, 0)::bigint as member_count,
    coalesce(part_stats.participants, '[]'::jsonb) as participants
  from public.conversations c
  left join lateral (
    select
      m.id,
      m.body,
      m.message_type,
      m.deleted_at,
      m.created_at,
      coalesce(sp.display_name, '@' || sp.username, 'Kullanıcı') as sender_name
    from public.messages m
    left join public.profiles sp on sp.id = m.sender_id
    where m.conversation_id = c.id
    order by m.created_at desc, m.id desc
    limit 1
  ) latest_msg on true
  left join lateral (
    select count(*) as message_count
    from public.messages m
    where m.conversation_id = c.id
  ) msg_stats on true
  left join lateral (
    select
      count(*) as member_count,
      coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id', p.id,
            'display_name', coalesce(p.display_name, 'Kullanıcı'),
            'username', coalesce(p.username, ''),
            'avatar_url', p.avatar_url,
            'is_verified', coalesce(p.is_verified, false),
            'is_group_admin', (c.is_group and c.created_by = p.id)
          )
          order by
            (c.is_group and c.created_by = p.id) desc,
            cp.joined_at asc,
            p.display_name asc
        ),
        '[]'::jsonb
      ) as participants
    from public.conversation_participants cp
    join public.profiles p on p.id = cp.user_id
    where cp.conversation_id = c.id
  ) part_stats on true
  where (c.is_group = true or coalesce(msg_stats.message_count, 0) > 0)
    and (
      v_clean_type = 'all'
      or (v_clean_type = 'dm' and c.is_group = false)
      or (v_clean_type = 'group' and c.is_group = true)
    )
    and (
      v_query is null
      or (c.is_group and lower(coalesce(c.title, '')) like '%' || v_query || '%')
      or exists (
        select 1
        from public.conversation_participants cp_s
        join public.profiles p_s on p_s.id = cp_s.user_id
        where cp_s.conversation_id = c.id
          and (
            lower(coalesce(p_s.display_name, '')) like '%' || v_query || '%'
            or lower(coalesce(p_s.username, '')) like '%' || v_query || '%'
          )
      )
    )
  order by coalesce(latest_msg.created_at, c.last_message_at, c.created_at) desc
  limit v_safe_limit;
end;
$$;

revoke all on function public.admin_list_chat_log_conversations(text, text, integer) from public;
grant execute on function public.admin_list_chat_log_conversations(text, text, integer) to authenticated;

-- Yönetici: Seçili konuşmanın tüm mesaj geçmişini kronolojik getirme
create or replace function public.admin_list_conversation_messages(
  p_conversation_id uuid,
  p_limit integer default 500
)
returns table (
  message_id uuid,
  conversation_id uuid,
  sender_id uuid,
  sender_name text,
  sender_username text,
  sender_avatar_url text,
  sender_is_verified boolean,
  body text,
  message_type text,
  has_media boolean,
  media_path text,
  media_url text,
  edited_at timestamptz,
  deleted_at timestamptz,
  deleted_by uuid,
  deleted_by_name text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_safe_limit integer;
begin
  if not public.is_app_admin(auth.uid()) then
    raise exception 'Sohbet mesajlarını görüntülemek için yönetici yetkisi gereklidir.';
  end if;

  if p_conversation_id is null then
    raise exception 'Geçersiz sohbet kimliği.';
  end if;

  if not exists (select 1 from public.conversations where id = p_conversation_id) then
    raise exception 'Sohbet bulunamadı.';
  end if;

  v_safe_limit := least(greatest(coalesce(p_limit, 500), 1), 1000);

  return query
  select
    sub.message_id,
    sub.conversation_id,
    sub.sender_id,
    sub.sender_name,
    sub.sender_username,
    sub.sender_avatar_url,
    sub.sender_is_verified,
    sub.body,
    sub.message_type,
    sub.has_media,
    sub.media_path,
    sub.media_url,
    sub.edited_at,
    sub.deleted_at,
    sub.deleted_by,
    sub.deleted_by_name,
    sub.created_at
  from (
    select
      m.id as message_id,
      m.conversation_id,
      m.sender_id,
      coalesce(sp.display_name, 'Kullanıcı') as sender_name,
      coalesce(sp.username, '') as sender_username,
      sp.avatar_url as sender_avatar_url,
      coalesce(sp.is_verified, false) as sender_is_verified,
      case when m.deleted_at is not null then '' else m.body end as body,
      case when m.deleted_at is not null then 'text' else m.message_type end as message_type,
      (m.deleted_at is null and (m.media_path is not null or m.media_url is not null)) as has_media,
      case when m.deleted_at is not null then null else m.media_path end as media_path,
      case when m.deleted_at is not null then null else m.media_url end as media_url,
      case when m.deleted_at is not null then null else m.edited_at end as edited_at,
      m.deleted_at,
      m.deleted_by,
      dp.display_name as deleted_by_name,
      m.created_at
    from public.messages m
    left join public.profiles sp on sp.id = m.sender_id
    left join public.profiles dp on dp.id = m.deleted_by
    where m.conversation_id = p_conversation_id
    order by m.created_at desc, m.id desc
    limit v_safe_limit
  ) sub
  order by sub.created_at asc, sub.message_id asc;
end;
$$;

revoke all on function public.admin_list_conversation_messages(uuid, integer) from public;
grant execute on function public.admin_list_conversation_messages(uuid, integer) to authenticated;

-- Yetkili (Yönetici / Moderatör): Sohbet loglarını DM / Grup bazında gruplayarak listeleme
create or replace function public.staff_list_chat_log_conversations(
  p_search text default null,
  p_type text default null,
  p_limit integer default 150
)
returns table (
  conversation_id uuid,
  is_group boolean,
  title text,
  avatar_url text,
  created_by uuid,
  created_at timestamptz,
  updated_at timestamptz,
  last_message_text text,
  last_message_at timestamptz,
  last_message_sender_name text,
  message_count bigint,
  member_count bigint,
  participants jsonb
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_query text;
  v_clean_type text;
  v_safe_limit integer;
begin
  if not public.is_app_staff(auth.uid()) or public.is_user_banned(auth.uid()) then
    raise exception 'Sohbet loglarını görüntülemek için yetkili moderasyon izni gereklidir.';
  end if;

  v_query := nullif(lower(trim(coalesce(p_search, ''))), '');
  v_clean_type := lower(trim(coalesce(p_type, 'all')));
  if v_clean_type not in ('all', 'dm', 'group') then
    v_clean_type := 'all';
  end if;
  v_safe_limit := least(greatest(coalesce(p_limit, 150), 1), 300);

  return query
  select
    c.id as conversation_id,
    c.is_group,
    case
      when c.is_group then coalesce(nullif(trim(c.title), ''), 'Grup Sohbeti')
      else null
    end as title,
    case
      when c.is_group then c.avatar_url
      else null
    end as avatar_url,
    c.created_by,
    c.created_at,
    c.updated_at,
    case
      when latest_msg.id is not null then
        case
          when latest_msg.deleted_at is not null then 'Bu mesaj silindi'
          when latest_msg.message_type = 'image' then
            case
              when char_length(trim(coalesce(latest_msg.body, ''))) > 0
                then left('📷 ' || trim(latest_msg.body), 200)
              else '📷 Fotoğraf'
            end
          else left(coalesce(latest_msg.body, ''), 200)
        end
      else c.last_message_text
    end as last_message_text,
    coalesce(latest_msg.created_at, c.last_message_at) as last_message_at,
    latest_msg.sender_name as last_message_sender_name,
    coalesce(msg_stats.message_count, 0)::bigint as message_count,
    coalesce(part_stats.member_count, 0)::bigint as member_count,
    coalesce(part_stats.participants, '[]'::jsonb) as participants
  from public.conversations c
  left join lateral (
    select
      m.id,
      m.body,
      m.message_type,
      m.deleted_at,
      m.created_at,
      coalesce(sp.display_name, '@' || sp.username, 'Kullanıcı') as sender_name
    from public.messages m
    left join public.profiles sp on sp.id = m.sender_id
    where m.conversation_id = c.id
    order by m.created_at desc, m.id desc
    limit 1
  ) latest_msg on true
  left join lateral (
    select count(*) as message_count
    from public.messages m
    where m.conversation_id = c.id
  ) msg_stats on true
  left join lateral (
    select
      count(*) as member_count,
      coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id', p.id,
            'display_name', coalesce(p.display_name, 'Kullanıcı'),
            'username', coalesce(p.username, ''),
            'avatar_url', p.avatar_url,
            'is_verified', coalesce(p.is_verified, false),
            'is_group_admin', (c.is_group and c.created_by = p.id)
          )
          order by
            (c.is_group and c.created_by = p.id) desc,
            cp.joined_at asc,
            p.display_name asc
        ),
        '[]'::jsonb
      ) as participants
    from public.conversation_participants cp
    join public.profiles p on p.id = cp.user_id
    where cp.conversation_id = c.id
  ) part_stats on true
  where (c.is_group = true or coalesce(msg_stats.message_count, 0) > 0)
    and (
      v_clean_type = 'all'
      or (v_clean_type = 'dm' and c.is_group = false)
      or (v_clean_type = 'group' and c.is_group = true)
    )
    and (
      v_query is null
      or (c.is_group and lower(coalesce(c.title, '')) like '%' || v_query || '%')
      or exists (
        select 1
        from public.conversation_participants cp_s
        join public.profiles p_s on p_s.id = cp_s.user_id
        where cp_s.conversation_id = c.id
          and (
            lower(coalesce(p_s.display_name, '')) like '%' || v_query || '%'
            or lower(coalesce(p_s.username, '')) like '%' || v_query || '%'
          )
      )
      or exists (
        select 1
        from public.messages m_s
        where m_s.conversation_id = c.id
          and m_s.deleted_at is null
          and lower(coalesce(m_s.body, '')) like '%' || v_query || '%'
      )
    )
  order by coalesce(latest_msg.created_at, c.last_message_at, c.created_at) desc
  limit v_safe_limit;
end;
$$;

revoke all on function public.staff_list_chat_log_conversations(text, text, integer) from public;
grant execute on function public.staff_list_chat_log_conversations(text, text, integer) to authenticated;

-- Yetkili (Yönetici / Moderatör): Seçili konuşmanın tüm mesaj geçmişini kronolojik getirme
create or replace function public.staff_list_conversation_messages(
  p_conversation_id uuid,
  p_limit integer default 500
)
returns table (
  message_id uuid,
  conversation_id uuid,
  sender_id uuid,
  sender_name text,
  sender_username text,
  sender_avatar_url text,
  sender_is_verified boolean,
  body text,
  message_type text,
  has_media boolean,
  media_path text,
  media_url text,
  edited_at timestamptz,
  deleted_at timestamptz,
  deleted_by uuid,
  deleted_by_name text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_safe_limit integer;
begin
  if not public.is_app_staff(auth.uid()) or public.is_user_banned(auth.uid()) then
    raise exception 'Sohbet mesajlarını görüntülemek için yetkili moderasyon izni gereklidir.';
  end if;

  if p_conversation_id is null then
    raise exception 'Geçersiz sohbet kimliği.';
  end if;

  if not exists (select 1 from public.conversations where id = p_conversation_id) then
    raise exception 'Sohbet bulunamadı.';
  end if;

  v_safe_limit := least(greatest(coalesce(p_limit, 500), 1), 1000);

  return query
  select
    sub.message_id,
    sub.conversation_id,
    sub.sender_id,
    sub.sender_name,
    sub.sender_username,
    sub.sender_avatar_url,
    sub.sender_is_verified,
    sub.body,
    sub.message_type,
    sub.has_media,
    sub.media_path,
    sub.media_url,
    sub.edited_at,
    sub.deleted_at,
    sub.deleted_by,
    sub.deleted_by_name,
    sub.created_at
  from (
    select
      m.id as message_id,
      m.conversation_id,
      m.sender_id,
      coalesce(sp.display_name, 'Kullanıcı') as sender_name,
      coalesce(sp.username, '') as sender_username,
      sp.avatar_url as sender_avatar_url,
      coalesce(sp.is_verified, false) as sender_is_verified,
      case when m.deleted_at is not null then '' else m.body end as body,
      case when m.deleted_at is not null then 'text' else m.message_type end as message_type,
      (m.deleted_at is null and (m.media_path is not null or m.media_url is not null)) as has_media,
      case when m.deleted_at is not null then null else m.media_path end as media_path,
      case when m.deleted_at is not null then null else m.media_url end as media_url,
      case when m.deleted_at is not null then null else m.edited_at end as edited_at,
      m.deleted_at,
      m.deleted_by,
      dp.display_name as deleted_by_name,
      m.created_at
    from public.messages m
    left join public.profiles sp on sp.id = m.sender_id
    left join public.profiles dp on dp.id = m.deleted_by
    where m.conversation_id = p_conversation_id
    order by m.created_at desc, m.id desc
    limit v_safe_limit
  ) sub
  order by sub.created_at asc, sub.message_id asc;
end;
$$;

revoke all on function public.staff_list_conversation_messages(uuid, integer) from public;
grant execute on function public.staff_list_conversation_messages(uuid, integer) to authenticated;

-- Yetkili: Denetim ve moderasyon geçmişini görüntüleme
-- Yönetici tüm logları görür; moderatör yalnızca kendi gerçekleştirdiği moderasyon işlemlerini görür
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
        and l.event_type in ('user_muted', 'user_unmuted', 'report_created', 'report_reviewed')
      )
    )
  order by l.created_at desc
  limit v_safe_limit;
end;
$$;

revoke all on function public.staff_list_audit_logs(integer, text) from public;
grant execute on function public.staff_list_audit_logs(integer, text) to authenticated;

-- =====================================================================
-- 7. RLS POLİTİKALARI (BAN, SUSTURMA VE YETKİ ENFORSLARI)
-- =====================================================================

-- Profiles RLS güncellemesi (banlananlar normal listede görünmez; banlı kullanıcı diğer profilleri okuyamaz)
drop policy if exists "Authenticated users can view profiles" on public.profiles;
create policy "Authenticated users can view profiles"
on public.profiles
for select
to authenticated
using (
  auth.uid() = id
  or public.is_app_staff(auth.uid())
  or (
    not public.is_user_banned(auth.uid())
    and not public.is_user_banned(id)
  )
);

drop policy if exists "Users can insert their own profile" on public.profiles;
create policy "Users can insert their own profile"
on public.profiles
for insert
to authenticated
with check (auth.uid() = id);

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
on public.profiles
for update
to authenticated
using (
  auth.uid() = id
  and not public.is_user_banned(auth.uid())
)
with check (
  auth.uid() = id
  and not public.is_user_banned(auth.uid())
);

-- Conversations, Participants & Messages RLS güncellemesi
drop policy if exists "Members can view their conversations" on public.conversations;
create policy "Members can view their conversations"
on public.conversations
for select
to authenticated
using (
  not public.is_user_banned(auth.uid())
  and public.is_conversation_member(id)
);

drop policy if exists "Members can view conversation participants" on public.conversation_participants;
create policy "Members can view conversation participants"
on public.conversation_participants
for select
to authenticated
using (
  not public.is_user_banned(auth.uid())
  and public.is_conversation_member(conversation_id)
);

drop policy if exists "Users can update their own read timestamp" on public.conversation_participants;
create policy "Users can update their own read timestamp"
on public.conversation_participants
for update
to authenticated
using (
  user_id = auth.uid()
  and not public.is_user_banned(auth.uid())
)
with check (
  user_id = auth.uid()
  and not public.is_user_banned(auth.uid())
);

drop policy if exists "Members can view messages in their conversations" on public.messages;
create policy "Members can view messages in their conversations"
on public.messages
for select
to authenticated
using (
  not public.is_user_banned(auth.uid())
  and public.is_conversation_member(conversation_id)
);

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

-- app_settings RLS
alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;
grant select on public.app_settings to authenticated;

drop policy if exists "Authenticated users can view app settings" on public.app_settings;
create policy "Authenticated users can view app settings"
on public.app_settings
for select
to authenticated
using (true);

-- user_bans RLS
alter table public.user_bans enable row level security;
alter table public.user_bans replica identity full;
revoke all on public.user_bans from anon, authenticated;
grant select on public.user_bans to authenticated;

drop policy if exists "Users can view own bans or staff all bans" on public.user_bans;
create policy "Users can view own bans or staff all bans"
on public.user_bans
for select
to authenticated
using (
  user_id = auth.uid()
  or public.is_app_staff(auth.uid())
);

-- user_mutes RLS
alter table public.user_mutes enable row level security;
alter table public.user_mutes replica identity full;
revoke all on public.user_mutes from anon, authenticated;
grant select on public.user_mutes to authenticated;

drop policy if exists "Users can view own mutes or staff all mutes" on public.user_mutes;
create policy "Users can view own mutes or staff all mutes"
on public.user_mutes
for select
to authenticated
using (
  user_id = auth.uid()
  or public.is_app_staff(auth.uid())
);

-- moderation_reports RLS
alter table public.moderation_reports enable row level security;
revoke all on public.moderation_reports from anon, authenticated;
grant select on public.moderation_reports to authenticated;

drop policy if exists "Reporters or staff can view moderation reports" on public.moderation_reports;
create policy "Reporters or staff can view moderation reports"
on public.moderation_reports
for select
to authenticated
using (
  reporter_id = auth.uid()
  or public.is_app_staff(auth.uid())
);

-- audit_logs RLS
alter table public.audit_logs enable row level security;
revoke all on public.audit_logs from anon, authenticated;
grant select on public.audit_logs to authenticated;

drop policy if exists "Staff can view permitted audit logs" on public.audit_logs;
create policy "Staff can view permitted audit logs"
on public.audit_logs
for select
to authenticated
using (
  public.is_app_admin(auth.uid())
  or (
    public.is_app_moderator(auth.uid())
    and actor_id = auth.uid()
    and event_type in ('user_muted', 'user_unmuted', 'report_created', 'report_reviewed')
  )
);

-- =====================================================================
-- 8. STORAGE GÜNCELLEMELERİ (MAVİ TİK PNG + BAN/MUTE KORUMASI)
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'brand-assets',
  'brand-assets',
  true,
  2097152,
  array['image/png']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Talko brand assets public read" on storage.objects;
create policy "Talko brand assets public read"
on storage.objects
for select
to public
using (bucket_id = 'brand-assets');

drop policy if exists "Talko brand assets admin insert" on storage.objects;
create policy "Talko brand assets admin insert"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'brand-assets'
  and public.is_app_admin(auth.uid())
);

drop policy if exists "Talko brand assets admin update" on storage.objects;
create policy "Talko brand assets admin update"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'brand-assets'
  and public.is_app_admin(auth.uid())
)
with check (
  bucket_id = 'brand-assets'
  and public.is_app_admin(auth.uid())
);

drop policy if exists "Talko brand assets admin delete" on storage.objects;
create policy "Talko brand assets admin delete"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'brand-assets'
  and public.is_app_admin(auth.uid())
);

-- Mevcut avatars ve chat-media kurallarını ban/susturma kontrolleriyle güncelle
drop policy if exists "Talko avatars owner insert" on storage.objects;
create policy "Talko avatars owner insert"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'avatars'
  and auth.uid() is not null
  and not public.is_user_banned(auth.uid())
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Talko avatars owner update" on storage.objects;
create policy "Talko avatars owner update"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'avatars'
  and auth.uid() is not null
  and not public.is_user_banned(auth.uid())
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id = 'avatars'
  and auth.uid() is not null
  and not public.is_user_banned(auth.uid())
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Talko avatars owner delete" on storage.objects;
create policy "Talko avatars owner delete"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'avatars'
  and auth.uid() is not null
  and not public.is_user_banned(auth.uid())
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Talko chat media member select" on storage.objects;
create policy "Talko chat media member select"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'chat-media'
  and auth.uid() is not null
  and not public.is_user_banned(auth.uid())
  and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and (
    public.is_conversation_member(((storage.foldername(name))[1])::uuid)
    or public.is_app_staff(auth.uid())
  )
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

drop policy if exists "Talko chat media owner delete" on storage.objects;
create policy "Talko chat media owner delete"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'chat-media'
  and auth.uid() is not null
  and not public.is_user_banned(auth.uid())
  and (storage.foldername(name))[2] = auth.uid()::text
);

-- =====================================================================
-- 9. REALTIME PUBLICATION GÜNCELLEMESİ
-- =====================================================================

do $$
begin
  if exists (
    select 1
    from pg_publication
    where pubname = 'supabase_realtime'
      and not puballtables
  ) then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'app_settings'
    ) then
      alter publication supabase_realtime add table public.app_settings;
    end if;

    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'user_bans'
    ) then
      alter publication supabase_realtime add table public.user_bans;
    end if;

    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'user_mutes'
    ) then
      alter publication supabase_realtime add table public.user_mutes;
    end if;

    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'moderation_reports'
    ) then
      alter publication supabase_realtime add table public.moderation_reports;
    end if;
  end if;
end
$$;

-- =====================================================================
-- 10. RESMÎ HESAP SİSTEMİ (OFFICIAL ACCOUNT: talko.helpdesk@outlook.com)
-- =====================================================================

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

do $$
declare
  v_official_user_id uuid;
  v_conflict_id uuid;
begin
  perform set_config('talko.privileged_profile_write', 'on', true);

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

-- =====================================================================
-- 11. RESMÎ HESAP (@talko) DUYURU GÖNDERME SİSTEMİ
-- =====================================================================

create or replace function public.is_verified_official_caller(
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
    join auth.users u on u.id = p.id
    where p.id = check_user_id
      and coalesce(p.is_official, false) = true
      and coalesce(p.account_type, 'standard') = 'official'
      and lower(coalesce(u.email, '')) = 'talko.helpdesk@outlook.com'
      and not public.is_user_banned(check_user_id)
  );
$$;

revoke all on function public.is_verified_official_caller(uuid) from public;
grant execute on function public.is_verified_official_caller(uuid) to authenticated;

create table if not exists public.official_announcements (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles (id) on delete cascade,
  idempotency_key text not null unique,
  audience_mode text not null check (audience_mode in ('all', 'selected')),
  body text not null default '',
  message_type text not null default 'text' check (message_type in ('text', 'image')),
  media_path text,
  media_mime text,
  media_size bigint,
  recipient_ids uuid[] not null default array[]::uuid[],
  total_recipients integer not null default 0,
  sent_count integer not null default 0,
  failed_count integer not null default 0,
  status text not null default 'pending' check (
    status in ('pending', 'sending', 'completed', 'partial_failed', 'failed')
  ),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint official_announcements_body_check check (
    char_length(body) <= 4000
    and (
      (message_type = 'text' and char_length(trim(body)) >= 1)
      or (
        message_type = 'image'
        and nullif(trim(coalesce(media_path, '')), '') is not null
      )
    )
  )
);

create index if not exists idx_official_announcements_created_at
  on public.official_announcements (created_at desc);

create table if not exists public.official_announcement_deliveries (
  announcement_id uuid not null references public.official_announcements (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete set null,
  message_id uuid references public.messages (id) on delete set null,
  status text not null check (status in ('sent', 'failed')),
  error_message text,
  created_at timestamptz not null default now(),
  primary key (announcement_id, recipient_id)
);

create index if not exists idx_official_announcement_deliveries_status
  on public.official_announcement_deliveries (announcement_id, status);

alter table public.official_announcements enable row level security;
alter table public.official_announcement_deliveries enable row level security;

revoke all on public.official_announcements from anon, authenticated, public;
revoke all on public.official_announcement_deliveries from anon, authenticated, public;

grant select on public.official_announcements to authenticated;
grant select on public.official_announcement_deliveries to authenticated;

drop policy if exists "Only verified official account can read announcements" on public.official_announcements;
create policy "Only verified official account can read announcements"
on public.official_announcements
for select
to authenticated
using (
  sender_id = auth.uid()
  and public.is_verified_official_caller(auth.uid())
);

drop policy if exists "Only verified official account can read deliveries" on public.official_announcement_deliveries;
create policy "Only verified official account can read deliveries"
on public.official_announcement_deliveries
for select
to authenticated
using (
  public.is_verified_official_caller(auth.uid())
  and exists (
    select 1
    from public.official_announcements a
    where a.id = announcement_id
      and a.sender_id = auth.uid()
  )
);

alter table public.messages add column if not exists is_announcement boolean not null default false;
alter table public.messages add column if not exists announcement_id uuid references public.official_announcements (id) on delete set null;

create index if not exists idx_messages_announcement_id
  on public.messages (announcement_id)
  where announcement_id is not null;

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
  and is_announcement = false
  and announcement_id is null
  and edited_at is null
  and deleted_at is null
  and deleted_by is null
);

drop policy if exists "Talko chat media member select" on storage.objects;
create policy "Talko chat media member select"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'chat-media'
  and auth.uid() is not null
  and not public.is_user_banned(auth.uid())
  and (
    (
      (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      and (
        public.is_conversation_member(((storage.foldername(name))[1])::uuid)
        or public.is_app_staff(auth.uid())
      )
    )
    or (
      (storage.foldername(name))[1] = 'announcements'
      and (
        public.is_verified_official_caller(auth.uid())
        or public.is_app_staff(auth.uid())
        or exists (
          select 1
          from public.messages m
          where m.media_path = storage.objects.name
            and m.is_announcement = true
            and m.deleted_at is null
            and public.is_conversation_member(m.conversation_id, auth.uid())
        )
      )
    )
  )
);

drop policy if exists "Talko chat media official announcement insert" on storage.objects;
create policy "Talko chat media official announcement insert"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'chat-media'
  and auth.uid() is not null
  and public.is_verified_official_caller(auth.uid())
  and (storage.foldername(name))[1] = 'announcements'
  and (storage.foldername(name))[2] = auth.uid()::text
);

drop function if exists public.official_list_announcement_recipients(text, integer);
create or replace function public.official_list_announcement_recipients(
  p_search text default null,
  p_limit integer default 500
)
returns table (
  id uuid,
  username text,
  display_name text,
  avatar_url text,
  is_verified boolean,
  last_seen_at timestamptz,
  total_eligible_count bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_caller uuid;
  v_search text;
  v_limit integer;
  v_total bigint := 0;
begin
  v_caller := auth.uid();
  if not public.is_verified_official_caller(v_caller) then
    raise exception 'Bu işlem yalnızca doğrulanmış @talko resmî hesabı tarafından yapılabilir.';
  end if;

  v_search := nullif(trim(coalesce(p_search, '')), '');
  v_limit := least(greatest(coalesce(p_limit, 500), 1), 2000);

  select count(*)
  into v_total
  from public.profiles p
  left join auth.users u on u.id = p.id
  where p.id <> v_caller
    and not coalesce(p.is_official, false)
    and coalesce(p.account_type, 'standard') <> 'official'
    and lower(coalesce(u.email, '')) <> 'talko.helpdesk@outlook.com'
    and not public.is_user_banned(p.id);

  return query
  select
    p.id,
    p.username,
    p.display_name,
    p.avatar_url,
    coalesce(p.is_verified, false) as is_verified,
    p.last_seen_at,
    v_total as total_eligible_count
  from public.profiles p
  left join auth.users u on u.id = p.id
  where p.id <> v_caller
    and not coalesce(p.is_official, false)
    and coalesce(p.account_type, 'standard') <> 'official'
    and lower(coalesce(u.email, '')) <> 'talko.helpdesk@outlook.com'
    and not public.is_user_banned(p.id)
    and (
      v_search is null
      or p.display_name ilike '%' || v_search || '%'
      or p.username ilike '%' || v_search || '%'
    )
  order by lower(p.display_name) asc, lower(p.username) asc
  limit v_limit;
end;
$$;

revoke all on function public.official_list_announcement_recipients(text, integer) from public;
grant execute on function public.official_list_announcement_recipients(text, integer) to authenticated;

drop function if exists public.official_count_announcement_recipients(text, uuid[]);
create or replace function public.official_count_announcement_recipients(
  p_audience_mode text default 'all',
  p_selected_recipient_ids uuid[] default null
)
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_caller uuid;
  v_mode text;
  v_count integer := 0;
begin
  v_caller := auth.uid();
  if not public.is_verified_official_caller(v_caller) then
    raise exception 'Bu işlem yalnızca doğrulanmış @talko resmî hesabı tarafından yapılabilir.';
  end if;

  v_mode := coalesce(nullif(trim(p_audience_mode), ''), 'all');
  if v_mode not in ('all', 'selected') then
    raise exception 'Geçersiz alıcı seçim modu.';
  end if;

  if v_mode = 'all' then
    select count(*)::integer
    into v_count
    from public.profiles p
    left join auth.users u on u.id = p.id
    where p.id <> v_caller
      and not coalesce(p.is_official, false)
      and coalesce(p.account_type, 'standard') <> 'official'
      and lower(coalesce(u.email, '')) <> 'talko.helpdesk@outlook.com'
      and not public.is_user_banned(p.id);
  else
    select count(*)::integer
    into v_count
    from public.profiles p
    left join auth.users u on u.id = p.id
    where p.id = any(coalesce(p_selected_recipient_ids, array[]::uuid[]))
      and p.id <> v_caller
      and not coalesce(p.is_official, false)
      and coalesce(p.account_type, 'standard') <> 'official'
      and lower(coalesce(u.email, '')) <> 'talko.helpdesk@outlook.com'
      and not public.is_user_banned(p.id);
  end if;

  return coalesce(v_count, 0);
end;
$$;

revoke all on function public.official_count_announcement_recipients(text, uuid[]) from public;
grant execute on function public.official_count_announcement_recipients(text, uuid[]) to authenticated;

drop function if exists public.official_prepare_announcement(text, text, uuid[], text, text, text, text, bigint);
create or replace function public.official_prepare_announcement(
  p_idempotency_key text,
  p_audience_mode text default 'all',
  p_selected_recipient_ids uuid[] default null,
  p_body text default '',
  p_message_type text default 'text',
  p_media_path text default null,
  p_media_mime text default null,
  p_media_size bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid;
  v_key text;
  v_mode text;
  v_type text;
  v_body text;
  v_media_path text;
  v_media_mime text;
  v_existing public.official_announcements;
  v_remaining_ids uuid[];
  v_recipient_ids uuid[];
  v_created public.official_announcements;
begin
  v_caller := auth.uid();
  if not public.is_verified_official_caller(v_caller) then
    raise exception 'Duyuru gönderme yetkisi yalnızca doğrulanmış @talko resmî hesabına aittir.';
  end if;

  v_key := trim(coalesce(p_idempotency_key, ''));
  if char_length(v_key) < 8 or char_length(v_key) > 128 then
    raise exception 'Geçersiz duyuru işlem anahtarı.';
  end if;

  select *
  into v_existing
  from public.official_announcements a
  where a.idempotency_key = v_key;

  if v_existing.id is not null then
    if v_existing.sender_id <> v_caller then
      raise exception 'Bu duyuru işlem anahtarı başka bir hesaba ait.';
    end if;

    select coalesce(array_agg(r_id), array[]::uuid[])
    into v_remaining_ids
    from unnest(v_existing.recipient_ids) as r_id
    where not exists (
      select 1
      from public.official_announcement_deliveries d
      where d.announcement_id = v_existing.id
        and d.recipient_id = r_id
        and d.status = 'sent'
    );

    return jsonb_build_object(
      'announcement_id', v_existing.id,
      'already_existed', true,
      'already_completed', (v_existing.status = 'completed' or coalesce(array_length(v_remaining_ids, 1), 0) = 0),
      'status', v_existing.status,
      'total_recipients', v_existing.total_recipients,
      'sent_count', v_existing.sent_count,
      'failed_count', v_existing.failed_count,
      'recipient_ids', to_jsonb(coalesce(v_remaining_ids, array[]::uuid[]))
    );
  end if;

  v_mode := coalesce(nullif(trim(p_audience_mode), ''), 'all');
  if v_mode not in ('all', 'selected') then
    raise exception 'Geçersiz alıcı seçimi.';
  end if;

  v_type := coalesce(nullif(trim(p_message_type), ''), 'text');
  if v_type not in ('text', 'image') then
    raise exception 'Geçersiz duyuru mesaj türü.';
  end if;

  v_body := trim(coalesce(p_body, ''));
  if char_length(v_body) > 4000 then
    raise exception 'Duyuru metni en fazla 4000 karakter olabilir.';
  end if;

  v_media_path := nullif(trim(coalesce(p_media_path, '')), '');
  v_media_mime := nullif(trim(coalesce(p_media_mime, '')), '');

  if v_type = 'text' and char_length(v_body) < 1 then
    raise exception 'Duyuru metni boş olamaz.';
  end if;

  if v_type = 'image' then
    if v_media_path is null then
      raise exception 'Görsel duyuru için yüklenmiş dosya yolu zorunludur.';
    end if;
    if v_media_path not like ('announcements/' || v_caller::text || '/%') then
      raise exception 'Geçersiz duyuru görsel yolu.';
    end if;
  else
    v_media_path := null;
    v_media_mime := null;
  end if;

  if v_mode = 'all' then
    select coalesce(array_agg(p.id order by p.created_at asc, p.id asc), array[]::uuid[])
    into v_recipient_ids
    from public.profiles p
    left join auth.users u on u.id = p.id
    where p.id <> v_caller
      and not coalesce(p.is_official, false)
      and coalesce(p.account_type, 'standard') <> 'official'
      and lower(coalesce(u.email, '')) <> 'talko.helpdesk@outlook.com'
      and not public.is_user_banned(p.id);
  else
    select coalesce(array_agg(p.id order by p.created_at asc, p.id asc), array[]::uuid[])
    into v_recipient_ids
    from public.profiles p
    left join auth.users u on u.id = p.id
    where p.id = any(coalesce(p_selected_recipient_ids, array[]::uuid[]))
      and p.id <> v_caller
      and not coalesce(p.is_official, false)
      and coalesce(p.account_type, 'standard') <> 'official'
      and lower(coalesce(u.email, '')) <> 'talko.helpdesk@outlook.com'
      and not public.is_user_banned(p.id);
  end if;

  if coalesce(array_length(v_recipient_ids, 1), 0) = 0 then
    raise exception 'Duyuru gönderilebilecek uygun kullanıcı bulunamadı.';
  end if;

  insert into public.official_announcements (
    sender_id,
    idempotency_key,
    audience_mode,
    body,
    message_type,
    media_path,
    media_mime,
    media_size,
    recipient_ids,
    total_recipients,
    status
  )
  values (
    v_caller,
    v_key,
    v_mode,
    v_body,
    v_type,
    v_media_path,
    v_media_mime,
    case when v_type = 'image' then p_media_size else null end,
    v_recipient_ids,
    array_length(v_recipient_ids, 1),
    'pending'
  )
  returning * into v_created;

  return jsonb_build_object(
    'announcement_id', v_created.id,
    'already_existed', false,
    'already_completed', false,
    'status', v_created.status,
    'total_recipients', v_created.total_recipients,
    'sent_count', 0,
    'failed_count', 0,
    'recipient_ids', to_jsonb(v_created.recipient_ids)
  );
end;
$$;

revoke all on function public.official_prepare_announcement(text, text, uuid[], text, text, text, text, bigint) from public;
grant execute on function public.official_prepare_announcement(text, text, uuid[], text, text, text, text, bigint) to authenticated;

drop function if exists public.official_send_announcement_chunk(uuid, uuid[]);
create or replace function public.official_send_announcement_chunk(
  p_announcement_id uuid,
  p_recipient_ids uuid[]
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid;
  v_ann public.official_announcements;
  v_batch_ids uuid[];
  v_recipient_id uuid;
  v_recipient_username text;
  v_recipient_display_name text;
  v_recipient_email text;
  v_recipient_official boolean;
  v_recipient_account_type text;
  v_direct_key text;
  v_conv_id uuid;
  v_msg_id uuid;
  v_sent_batch integer := 0;
  v_failed_batch integer := 0;
  v_failures jsonb := '[]'::jsonb;
  v_total_sent integer := 0;
  v_total_failed integer := 0;
  v_processed_count integer := 0;
  v_next_status text := 'sending';
  v_err_msg text;
begin
  v_caller := auth.uid();
  if not public.is_verified_official_caller(v_caller) then
    raise exception 'Duyuru gönderme yetkisi yalnızca doğrulanmış @talko resmî hesabına aittir.';
  end if;

  if p_announcement_id is null then
    raise exception 'Geçersiz duyuru kimliği.';
  end if;

  select *
  into v_ann
  from public.official_announcements a
  where a.id = p_announcement_id
    and a.sender_id = v_caller
  for update;

  if v_ann.id is null then
    raise exception 'Duyuru kaydı bulunamadı.';
  end if;

  v_batch_ids := coalesce(p_recipient_ids, array[]::uuid[]);
  if coalesce(array_length(v_batch_ids, 1), 0) > 100 then
    raise exception 'Tek seferde en fazla 100 alıcıya gönderim yapılabilir.';
  end if;

  update public.official_announcements
  set status = 'sending'
  where id = v_ann.id
    and status = 'pending';

  foreach v_recipient_id in array v_batch_ids loop
    if v_recipient_id is null or v_recipient_id = v_caller then
      continue;
    end if;

    if not (v_recipient_id = any(v_ann.recipient_ids)) then
      continue;
    end if;

    if exists (
      select 1
      from public.official_announcement_deliveries d
      where d.announcement_id = v_ann.id
        and d.recipient_id = v_recipient_id
        and d.status = 'sent'
    ) then
      continue;
    end if;

    v_recipient_username := null;
    v_recipient_display_name := null;
    v_recipient_email := null;
    v_recipient_official := false;
    v_recipient_account_type := 'standard';

    select
      p.username,
      p.display_name,
      u.email,
      coalesce(p.is_official, false),
      coalesce(p.account_type, 'standard')
    into
      v_recipient_username,
      v_recipient_display_name,
      v_recipient_email,
      v_recipient_official,
      v_recipient_account_type
    from public.profiles p
    left join auth.users u on u.id = p.id
    where p.id = v_recipient_id;

    begin
      if v_recipient_username is null then
        raise exception 'Alıcı profili bulunamadı.';
      end if;

      if v_recipient_official
         or v_recipient_account_type = 'official'
         or lower(coalesce(v_recipient_email, '')) = 'talko.helpdesk@outlook.com' then
        raise exception 'Resmî hesap duyuru alıcısı olamaz.';
      end if;

      if public.is_user_banned(v_recipient_id) then
        raise exception 'Banlı kullanıcıya duyuru gönderilemez.';
      end if;

      v_direct_key := least(v_caller::text, v_recipient_id::text)
        || ':' ||
        greatest(v_caller::text, v_recipient_id::text);

      insert into public.conversations (is_group, direct_key, created_by)
      values (false, v_direct_key, v_caller)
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
        (v_conv_id, v_caller, now(), now()),
        (v_conv_id, v_recipient_id, '1970-01-01T00:00:00Z'::timestamptz, '1970-01-01T00:00:00Z'::timestamptz)
      on conflict (conversation_id, user_id) do nothing;

      insert into public.messages (
        conversation_id,
        sender_id,
        body,
        message_type,
        media_path,
        media_mime,
        media_size,
        is_announcement,
        announcement_id
      )
      values (
        v_conv_id,
        v_caller,
        v_ann.body,
        v_ann.message_type,
        v_ann.media_path,
        v_ann.media_mime,
        v_ann.media_size,
        true,
        v_ann.id
      )
      returning id into v_msg_id;

      insert into public.official_announcement_deliveries (
        announcement_id,
        recipient_id,
        conversation_id,
        message_id,
        status,
        error_message
      )
      values (
        v_ann.id,
        v_recipient_id,
        v_conv_id,
        v_msg_id,
        'sent',
        null
      )
      on conflict (announcement_id, recipient_id) do update
        set
          conversation_id = excluded.conversation_id,
          message_id = excluded.message_id,
          status = 'sent',
          error_message = null;

      v_sent_batch := v_sent_batch + 1;
    exception when others then
      v_err_msg := left(coalesce(sqlerrm, 'Teslimat hatası.'), 300);

      insert into public.official_announcement_deliveries (
        announcement_id,
        recipient_id,
        conversation_id,
        message_id,
        status,
        error_message
      )
      values (
        v_ann.id,
        v_recipient_id,
        null,
        null,
        'failed',
        v_err_msg
      )
      on conflict (announcement_id, recipient_id) do update
        set
          status = case
            when public.official_announcement_deliveries.status = 'sent' then 'sent'
            else 'failed'
          end,
          error_message = case
            when public.official_announcement_deliveries.status = 'sent' then public.official_announcement_deliveries.error_message
            else excluded.error_message
          end;

      v_failed_batch := v_failed_batch + 1;
      v_failures := v_failures || jsonb_build_array(
        jsonb_build_object(
          'recipient_id', v_recipient_id,
          'username', coalesce(v_recipient_username, ''),
          'display_name', coalesce(v_recipient_display_name, 'Kullanıcı'),
          'error', v_err_msg
        )
      );
    end;
  end loop;

  select
    count(*) filter (where d.status = 'sent')::integer,
    count(*) filter (where d.status = 'failed')::integer,
    count(*)::integer
  into v_total_sent, v_total_failed, v_processed_count
  from public.official_announcement_deliveries d
  where d.announcement_id = v_ann.id;

  if v_processed_count >= v_ann.total_recipients then
    if v_total_failed = 0 and v_total_sent > 0 then
      v_next_status := 'completed';
    elsif v_total_sent > 0 and v_total_failed > 0 then
      v_next_status := 'partial_failed';
    else
      v_next_status := 'failed';
    end if;
  else
    v_next_status := 'sending';
  end if;

  update public.official_announcements
  set
    sent_count = v_total_sent,
    failed_count = v_total_failed,
    status = v_next_status,
    completed_at = case
      when v_next_status in ('completed', 'partial_failed', 'failed') then now()
      else completed_at
    end
  where id = v_ann.id;

  return jsonb_build_object(
    'announcement_id', v_ann.id,
    'sent_in_batch', v_sent_batch,
    'failed_in_batch', v_failed_batch,
    'total_sent', v_total_sent,
    'total_failed', v_total_failed,
    'total_recipients', v_ann.total_recipients,
    'status', v_next_status,
    'failures', v_failures
  );
end;
$$;

revoke all on function public.official_send_announcement_chunk(uuid, uuid[]) from public;
grant execute on function public.official_send_announcement_chunk(uuid, uuid[]) to authenticated;

-- =====================================================================
-- 12. ❄️ KAR SÜRPRİZİ 🎁 HEDİYE VE KULLANICI ENVANTERİ SİSTEMİ
-- =====================================================================

create table if not exists public.official_gift_campaigns (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles (id) on delete cascade,
  idempotency_key text not null unique,
  gift_code text not null default 'snow_surprise' check (gift_code in ('snow_surprise')),
  audience_mode text not null check (audience_mode in ('all', 'selected')),
  custom_message text not null default '' check (char_length(custom_message) <= 1000),
  recipient_ids uuid[] not null default array[]::uuid[],
  total_recipients integer not null default 0,
  sent_count integer not null default 0,
  failed_count integer not null default 0,
  status text not null default 'pending' check (
    status in ('pending', 'sending', 'completed', 'partial_failed', 'failed')
  ),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists idx_official_gift_campaigns_created_at
  on public.official_gift_campaigns (created_at desc);

create table if not exists public.official_gift_deliveries (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.official_gift_campaigns (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete set null,
  message_id uuid,
  gift_code text not null default 'snow_surprise' check (gift_code in ('snow_surprise')),
  custom_message text not null default '',
  delivery_status text not null check (delivery_status in ('sent', 'failed')),
  is_opened boolean not null default false,
  opened_at timestamptz,
  reward_code text check (
    reward_code is null
    or reward_code in ('ice_crystal', 'mini_snowman', 'legendary_ice_crown')
  ),
  reward_name text,
  reward_rarity text check (
    reward_rarity is null
    or reward_rarity in ('Ender', 'Nadir', 'Efsanevi')
  ),
  error_message text,
  created_at timestamptz not null default now(),
  unique (campaign_id, recipient_id)
);

create index if not exists idx_official_gift_deliveries_recipient
  on public.official_gift_deliveries (recipient_id, created_at desc);

create table if not exists public.user_reward_inventory (
  user_id uuid not null references public.profiles (id) on delete cascade,
  reward_code text not null check (
    reward_code in ('ice_crystal', 'mini_snowman', 'legendary_ice_crown')
  ),
  reward_name text not null,
  reward_rarity text not null check (
    reward_rarity in ('Ender', 'Nadir', 'Efsanevi')
  ),
  quantity integer not null default 0 check (quantity >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, reward_code)
);

create table if not exists public.user_reward_shares (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  message_id uuid,
  reward_code text not null check (
    reward_code in ('ice_crystal', 'mini_snowman', 'legendary_ice_crown')
  ),
  reward_name text not null,
  reward_rarity text not null check (
    reward_rarity in ('Ender', 'Nadir', 'Efsanevi')
  ),
  created_at timestamptz not null default now()
);

create index if not exists idx_user_reward_shares_conversation
  on public.user_reward_shares (conversation_id, created_at desc);

alter table public.official_gift_campaigns enable row level security;
alter table public.official_gift_deliveries enable row level security;
alter table public.user_reward_inventory enable row level security;
alter table public.user_reward_shares enable row level security;

revoke all on public.official_gift_campaigns from anon, authenticated, public;
revoke all on public.official_gift_deliveries from anon, authenticated, public;
revoke all on public.user_reward_inventory from anon, authenticated, public;
revoke all on public.user_reward_shares from anon, authenticated, public;

grant select on public.official_gift_campaigns to authenticated;
grant select on public.official_gift_deliveries to authenticated;
grant select on public.user_reward_inventory to authenticated;
grant select on public.user_reward_shares to authenticated;

drop policy if exists "Only verified official account can read gift campaigns" on public.official_gift_campaigns;
create policy "Only verified official account can read gift campaigns"
on public.official_gift_campaigns
for select
to authenticated
using (
  sender_id = auth.uid()
  and public.is_verified_official_caller(auth.uid())
);

drop policy if exists "Recipients and official caller can read gift deliveries" on public.official_gift_deliveries;
create policy "Recipients and official caller can read gift deliveries"
on public.official_gift_deliveries
for select
to authenticated
using (
  recipient_id = auth.uid()
  or public.is_verified_official_caller(auth.uid())
  or public.is_app_staff(auth.uid())
);

drop policy if exists "Users can read own reward inventory" on public.user_reward_inventory;
create policy "Users can read own reward inventory"
on public.user_reward_inventory
for select
to authenticated
using (
  user_id = auth.uid()
  and not public.is_user_banned(auth.uid())
);

drop policy if exists "Conversation participants can read reward shares" on public.user_reward_shares;
create policy "Conversation participants can read reward shares"
on public.user_reward_shares
for select
to authenticated
using (
  sender_id = auth.uid()
  or recipient_id = auth.uid()
  or public.is_app_staff(auth.uid())
);

alter table public.messages add column if not exists gift_delivery_id uuid references public.official_gift_deliveries (id) on delete set null;
alter table public.messages add column if not exists reward_share_id uuid references public.user_reward_shares (id) on delete set null;

create index if not exists idx_messages_gift_delivery_id
  on public.messages (gift_delivery_id)
  where gift_delivery_id is not null;

create index if not exists idx_messages_reward_share_id
  on public.messages (reward_share_id)
  where reward_share_id is not null;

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
  and is_announcement = false
  and announcement_id is null
  and gift_delivery_id is null
  and reward_share_id is null
  and edited_at is null
  and deleted_at is null
  and deleted_by is null
);

create or replace function public.handle_new_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_preview text;
begin
  if new.gift_delivery_id is not null then
    v_preview := '❄️ Kar Sürprizi 🎁';
  elsif new.reward_share_id is not null then
    v_preview := left('🎁 ' || coalesce(nullif(trim(new.body), ''), 'Hediye Ödül'), 200);
  elsif new.message_type = 'image' then
    if char_length(trim(coalesce(new.body, ''))) > 0 then
      v_preview := left('📷 ' || trim(new.body), 200);
    else
      v_preview := '📷 Fotoğraf';
    end if;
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

  update public.conversation_participants
  set
    last_delivered_at = greatest(last_delivered_at, new.created_at),
    last_read_at = greatest(last_read_at, new.created_at)
  where conversation_id = new.conversation_id
    and user_id = new.sender_id;

  return new;
end;
$$;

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

  if v_msg.gift_delivery_id is not null or v_msg.reward_share_id is not null then
    raise exception 'Hediye mesajları düzenlenemez.';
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

drop function if exists public.official_prepare_snow_surprise_gift(text, text, uuid[], text);
create or replace function public.official_prepare_snow_surprise_gift(
  p_idempotency_key text,
  p_audience_mode text default 'all',
  p_selected_recipient_ids uuid[] default null,
  p_custom_message text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid;
  v_key text;
  v_mode text;
  v_custom_message text;
  v_existing public.official_gift_campaigns;
  v_remaining_ids uuid[];
  v_recipient_ids uuid[];
  v_created public.official_gift_campaigns;
begin
  v_caller := auth.uid();
  if not public.is_verified_official_caller(v_caller) then
    raise exception 'Hediye gönderme yetkisi yalnızca doğrulanmış @talko resmî hesabına aittir.';
  end if;

  v_key := trim(coalesce(p_idempotency_key, ''));
  if char_length(v_key) < 8 or char_length(v_key) > 128 then
    raise exception 'Geçersiz hediye işlem anahtarı.';
  end if;

  select *
  into v_existing
  from public.official_gift_campaigns c
  where c.idempotency_key = v_key;

  if v_existing.id is not null then
    if v_existing.sender_id <> v_caller then
      raise exception 'Bu hediye işlem anahtarı başka bir hesaba ait.';
    end if;

    select coalesce(array_agg(r_id), array[]::uuid[])
    into v_remaining_ids
    from unnest(v_existing.recipient_ids) as r_id
    where not exists (
      select 1
      from public.official_gift_deliveries d
      where d.campaign_id = v_existing.id
        and d.recipient_id = r_id
        and d.delivery_status = 'sent'
    );

    return jsonb_build_object(
      'campaign_id', v_existing.id,
      'already_existed', true,
      'already_completed', (v_existing.status = 'completed' or coalesce(array_length(v_remaining_ids, 1), 0) = 0),
      'status', v_existing.status,
      'total_recipients', v_existing.total_recipients,
      'sent_count', v_existing.sent_count,
      'failed_count', v_existing.failed_count,
      'recipient_ids', to_jsonb(coalesce(v_remaining_ids, array[]::uuid[]))
    );
  end if;

  v_mode := coalesce(nullif(trim(p_audience_mode), ''), 'all');
  if v_mode not in ('all', 'selected') then
    raise exception 'Geçersiz alıcı seçimi.';
  end if;

  v_custom_message := trim(coalesce(p_custom_message, ''));
  if char_length(v_custom_message) > 1000 then
    raise exception 'Özel hediye mesajı en fazla 1000 karakter olabilir.';
  end if;

  if v_mode = 'all' then
    select coalesce(array_agg(p.id order by p.created_at asc, p.id asc), array[]::uuid[])
    into v_recipient_ids
    from public.profiles p
    left join auth.users u on u.id = p.id
    where p.id <> v_caller
      and not coalesce(p.is_official, false)
      and coalesce(p.account_type, 'standard') <> 'official'
      and lower(coalesce(u.email, '')) <> 'talko.helpdesk@outlook.com'
      and not public.is_user_banned(p.id);
  else
    select coalesce(array_agg(p.id order by p.created_at asc, p.id asc), array[]::uuid[])
    into v_recipient_ids
    from public.profiles p
    left join auth.users u on u.id = p.id
    where p.id = any(coalesce(p_selected_recipient_ids, array[]::uuid[]))
      and p.id <> v_caller
      and not coalesce(p.is_official, false)
      and coalesce(p.account_type, 'standard') <> 'official'
      and lower(coalesce(u.email, '')) <> 'talko.helpdesk@outlook.com'
      and not public.is_user_banned(p.id);
  end if;

  if coalesce(array_length(v_recipient_ids, 1), 0) = 0 then
    raise exception 'Hediye gönderilebilecek uygun kullanıcı bulunamadı.';
  end if;

  insert into public.official_gift_campaigns (
    sender_id,
    idempotency_key,
    gift_code,
    audience_mode,
    custom_message,
    recipient_ids,
    total_recipients,
    status
  )
  values (
    v_caller,
    v_key,
    'snow_surprise',
    v_mode,
    v_custom_message,
    v_recipient_ids,
    array_length(v_recipient_ids, 1),
    'pending'
  )
  returning * into v_created;

  return jsonb_build_object(
    'campaign_id', v_created.id,
    'already_existed', false,
    'already_completed', false,
    'status', v_created.status,
    'total_recipients', v_created.total_recipients,
    'sent_count', 0,
    'failed_count', 0,
    'recipient_ids', to_jsonb(v_created.recipient_ids)
  );
end;
$$;

revoke all on function public.official_prepare_snow_surprise_gift(text, text, uuid[], text) from public;
grant execute on function public.official_prepare_snow_surprise_gift(text, text, uuid[], text) to authenticated;

drop function if exists public.official_send_snow_surprise_chunk(uuid, uuid[]);
create or replace function public.official_send_snow_surprise_chunk(
  p_campaign_id uuid,
  p_recipient_ids uuid[]
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid;
  v_campaign public.official_gift_campaigns;
  v_batch_ids uuid[];
  v_recipient_id uuid;
  v_recipient_username text;
  v_recipient_display_name text;
  v_recipient_email text;
  v_recipient_official boolean;
  v_recipient_account_type text;
  v_direct_key text;
  v_conv_id uuid;
  v_delivery_id uuid;
  v_msg_id uuid;
  v_message_body text;
  v_sent_batch integer := 0;
  v_failed_batch integer := 0;
  v_failures jsonb := '[]'::jsonb;
  v_total_sent integer := 0;
  v_total_failed integer := 0;
  v_processed_count integer := 0;
  v_next_status text := 'sending';
  v_err_msg text;
begin
  v_caller := auth.uid();
  if not public.is_verified_official_caller(v_caller) then
    raise exception 'Hediye gönderme yetkisi yalnızca doğrulanmış @talko resmî hesabına aittir.';
  end if;

  if p_campaign_id is null then
    raise exception 'Geçersiz hediye kampanyası kimliği.';
  end if;

  select *
  into v_campaign
  from public.official_gift_campaigns c
  where c.id = p_campaign_id
    and c.sender_id = v_caller
  for update;

  if v_campaign.id is null then
    raise exception 'Hediye kampanyası bulunamadı.';
  end if;

  v_batch_ids := coalesce(p_recipient_ids, array[]::uuid[]);
  if coalesce(array_length(v_batch_ids, 1), 0) > 100 then
    raise exception 'Tek seferde en fazla 100 alıcıya hediye gönderilebilir.';
  end if;

  update public.official_gift_campaigns
  set status = 'sending'
  where id = v_campaign.id
    and status = 'pending';

  v_message_body := case
    when char_length(trim(coalesce(v_campaign.custom_message, ''))) > 0
      then left('❄️ Kar Sürprizi: ' || trim(v_campaign.custom_message), 4000)
    else '❄️ Kar Sürprizi'
  end;

  foreach v_recipient_id in array v_batch_ids loop
    if v_recipient_id is null or v_recipient_id = v_caller then
      continue;
    end if;

    if not (v_recipient_id = any(v_campaign.recipient_ids)) then
      continue;
    end if;

    if exists (
      select 1
      from public.official_gift_deliveries d
      where d.campaign_id = v_campaign.id
        and d.recipient_id = v_recipient_id
        and d.delivery_status = 'sent'
    ) then
      continue;
    end if;

    v_recipient_username := null;
    v_recipient_display_name := null;
    v_recipient_email := null;
    v_recipient_official := false;
    v_recipient_account_type := 'standard';

    select
      p.username,
      p.display_name,
      u.email,
      coalesce(p.is_official, false),
      coalesce(p.account_type, 'standard')
    into
      v_recipient_username,
      v_recipient_display_name,
      v_recipient_email,
      v_recipient_official,
      v_recipient_account_type
    from public.profiles p
    left join auth.users u on u.id = p.id
    where p.id = v_recipient_id;

    begin
      if v_recipient_username is null then
        raise exception 'Alıcı profili bulunamadı.';
      end if;

      if v_recipient_official
         or v_recipient_account_type = 'official'
         or lower(coalesce(v_recipient_email, '')) = 'talko.helpdesk@outlook.com' then
        raise exception 'Resmî hesap hediye alıcısı olamaz.';
      end if;

      if public.is_user_banned(v_recipient_id) then
        raise exception 'Banlı kullanıcıya hediye gönderilemez.';
      end if;

      v_direct_key := least(v_caller::text, v_recipient_id::text)
        || ':' ||
        greatest(v_caller::text, v_recipient_id::text);

      insert into public.conversations (is_group, direct_key, created_by)
      values (false, v_direct_key, v_caller)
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
        (v_conv_id, v_caller, now(), now()),
        (v_conv_id, v_recipient_id, '1970-01-01T00:00:00Z'::timestamptz, '1970-01-01T00:00:00Z'::timestamptz)
      on conflict (conversation_id, user_id) do nothing;

      insert into public.official_gift_deliveries (
        campaign_id,
        sender_id,
        recipient_id,
        conversation_id,
        gift_code,
        custom_message,
        delivery_status,
        is_opened,
        error_message
      )
      values (
        v_campaign.id,
        v_caller,
        v_recipient_id,
        v_conv_id,
        'snow_surprise',
        v_campaign.custom_message,
        'sent',
        false,
        null
      )
      on conflict (campaign_id, recipient_id) do update
        set
          conversation_id = excluded.conversation_id,
          custom_message = excluded.custom_message,
          delivery_status = 'sent',
          error_message = null
      returning id into v_delivery_id;

      insert into public.messages (
        conversation_id,
        sender_id,
        body,
        message_type,
        is_announcement,
        gift_delivery_id
      )
      values (
        v_conv_id,
        v_caller,
        v_message_body,
        'text',
        true,
        v_delivery_id
      )
      returning id into v_msg_id;

      update public.official_gift_deliveries
      set message_id = v_msg_id
      where id = v_delivery_id;

      v_sent_batch := v_sent_batch + 1;
    exception when others then
      v_err_msg := left(coalesce(sqlerrm, 'Hediye teslimat hatası.'), 300);

      insert into public.official_gift_deliveries (
        campaign_id,
        sender_id,
        recipient_id,
        conversation_id,
        gift_code,
        custom_message,
        delivery_status,
        is_opened,
        error_message
      )
      values (
        v_campaign.id,
        v_caller,
        v_recipient_id,
        null,
        'snow_surprise',
        v_campaign.custom_message,
        'failed',
        false,
        v_err_msg
      )
      on conflict (campaign_id, recipient_id) do update
        set
          delivery_status = case
            when public.official_gift_deliveries.delivery_status = 'sent' then 'sent'
            else 'failed'
          end,
          error_message = case
            when public.official_gift_deliveries.delivery_status = 'sent' then public.official_gift_deliveries.error_message
            else excluded.error_message
          end;

      v_failed_batch := v_failed_batch + 1;
      v_failures := v_failures || jsonb_build_array(
        jsonb_build_object(
          'recipient_id', v_recipient_id,
          'username', coalesce(v_recipient_username, ''),
          'display_name', coalesce(v_recipient_display_name, 'Kullanıcı'),
          'error', v_err_msg
        )
      );
    end;
  end loop;

  select
    count(*) filter (where d.delivery_status = 'sent')::integer,
    count(*) filter (where d.delivery_status = 'failed')::integer,
    count(*)::integer
  into v_total_sent, v_total_failed, v_processed_count
  from public.official_gift_deliveries d
  where d.campaign_id = v_campaign.id;

  if v_processed_count >= v_campaign.total_recipients then
    if v_total_failed = 0 and v_total_sent > 0 then
      v_next_status := 'completed';
    elsif v_total_sent > 0 and v_total_failed > 0 then
      v_next_status := 'partial_failed';
    else
      v_next_status := 'failed';
    end if;
  else
    v_next_status := 'sending';
  end if;

  update public.official_gift_campaigns
  set
    sent_count = v_total_sent,
    failed_count = v_total_failed,
    status = v_next_status,
    completed_at = case
      when v_next_status in ('completed', 'partial_failed', 'failed') then now()
      else completed_at
    end
  where id = v_campaign.id;

  return jsonb_build_object(
    'campaign_id', v_campaign.id,
    'sent_in_batch', v_sent_batch,
    'failed_in_batch', v_failed_batch,
    'total_sent', v_total_sent,
    'total_failed', v_total_failed,
    'total_recipients', v_campaign.total_recipients,
    'status', v_next_status,
    'failures', v_failures
  );
end;
$$;

revoke all on function public.official_send_snow_surprise_chunk(uuid, uuid[]) from public;
grant execute on function public.official_send_snow_surprise_chunk(uuid, uuid[]) to authenticated;

drop function if exists public.open_official_gift(uuid);
create or replace function public.open_official_gift(
  p_gift_delivery_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_delivery public.official_gift_deliveries;
  v_roll integer;
  v_reward_code text;
  v_reward_name text;
  v_reward_rarity text;
  v_opened_at timestamptz;
  v_inventory_qty integer := 0;
begin
  v_user := auth.uid();
  if v_user is null then
    raise exception 'Oturum doğrulanamadı.';
  end if;

  if public.is_user_banned(v_user) then
    raise exception 'Hesabınız banlandığı için hediye açamazsınız.';
  end if;

  if p_gift_delivery_id is null then
    raise exception 'Geçersiz hediye kimliği.';
  end if;

  select *
  into v_delivery
  from public.official_gift_deliveries d
  where d.id = p_gift_delivery_id
  for update;

  if v_delivery.id is null or v_delivery.recipient_id <> v_user then
    raise exception 'Hediye bulunamadı veya bu hediyeyi açma yetkiniz yok.';
  end if;

  if v_delivery.delivery_status <> 'sent' then
    raise exception 'Bu hediye teslimatı açılamaz.';
  end if;

  if v_delivery.is_opened then
    select coalesce(i.quantity, 0)
    into v_inventory_qty
    from public.user_reward_inventory i
    where i.user_id = v_user
      and i.reward_code = v_delivery.reward_code;

    return jsonb_build_object(
      'gift_delivery_id', v_delivery.id,
      'already_opened', true,
      'is_opened', true,
      'opened_at', v_delivery.opened_at,
      'reward_code', v_delivery.reward_code,
      'reward_name', v_delivery.reward_name,
      'reward_rarity', v_delivery.reward_rarity,
      'inventory_quantity', coalesce(v_inventory_qty, 0)
    );
  end if;

  v_roll := (
    (('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint & 2147483647) % 100
  )::integer;

  if v_roll < 70 then
    v_reward_code := 'ice_crystal';
    v_reward_name := 'Buz Kristali';
    v_reward_rarity := 'Ender';
  elsif v_roll < 95 then
    v_reward_code := 'mini_snowman';
    v_reward_name := 'Mini Kardan Adam';
    v_reward_rarity := 'Nadir';
  else
    v_reward_code := 'legendary_ice_crown';
    v_reward_name := 'Efsanevi Buz Tacı';
    v_reward_rarity := 'Efsanevi';
  end if;

  v_opened_at := now();

  update public.official_gift_deliveries
  set
    is_opened = true,
    opened_at = v_opened_at,
    reward_code = v_reward_code,
    reward_name = v_reward_name,
    reward_rarity = v_reward_rarity
  where id = v_delivery.id;

  insert into public.user_reward_inventory (
    user_id,
    reward_code,
    reward_name,
    reward_rarity,
    quantity,
    updated_at
  )
  values (
    v_user,
    v_reward_code,
    v_reward_name,
    v_reward_rarity,
    1,
    v_opened_at
  )
  on conflict (user_id, reward_code) do update
    set
      quantity = public.user_reward_inventory.quantity + 1,
      reward_name = excluded.reward_name,
      reward_rarity = excluded.reward_rarity,
      updated_at = v_opened_at
  returning quantity into v_inventory_qty;

  return jsonb_build_object(
    'gift_delivery_id', v_delivery.id,
    'already_opened', false,
    'is_opened', true,
    'opened_at', v_opened_at,
    'reward_code', v_reward_code,
    'reward_name', v_reward_name,
    'reward_rarity', v_reward_rarity,
    'inventory_quantity', v_inventory_qty
  );
end;
$$;

revoke all on function public.open_official_gift(uuid) from public;
grant execute on function public.open_official_gift(uuid) to authenticated;

drop function if exists public.get_my_reward_inventory();
create or replace function public.get_my_reward_inventory()
returns table (
  reward_code text,
  reward_name text,
  reward_rarity text,
  quantity integer,
  updated_at timestamptz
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
    i.reward_code,
    i.reward_name,
    i.reward_rarity,
    i.quantity,
    i.updated_at
  from public.user_reward_inventory i
  where i.user_id = v_user
    and i.quantity > 0
  order by
    case i.reward_code
      when 'legendary_ice_crown' then 1
      when 'mini_snowman' then 2
      else 3
    end asc,
    i.updated_at desc;
end;
$$;

revoke all on function public.get_my_reward_inventory() from public;
grant execute on function public.get_my_reward_inventory() to authenticated;

drop function if exists public.send_inventory_reward_to_friend(uuid, text);
create or replace function public.send_inventory_reward_to_friend(
  p_recipient_id uuid,
  p_reward_code text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sender uuid;
  v_clean_code text;
  v_reward_name text;
  v_reward_rarity text;
  v_current_qty integer := 0;
  v_remaining_qty integer := 0;
  v_direct_key text;
  v_conv_id uuid;
  v_share public.user_reward_shares;
  v_message public.messages;
begin
  v_sender := auth.uid();
  if v_sender is null then
    raise exception 'Oturum doğrulanamadı.';
  end if;

  if public.is_user_banned(v_sender) then
    raise exception 'Hesabınız banlandığı için hediye gönderemezsiniz.';
  end if;

  if public.is_user_muted(v_sender) then
    raise exception 'Hesabınız susturulduğu için hediye gönderemezsiniz.';
  end if;

  if p_recipient_id is null or p_recipient_id = v_sender then
    raise exception 'Geçersiz alıcı kullanıcı.';
  end if;

  if not exists (select 1 from public.profiles where id = p_recipient_id) then
    raise exception 'Alıcı kullanıcı bulunamadı.';
  end if;

  if public.is_user_banned(p_recipient_id) then
    raise exception 'Banlı kullanıcıya ödül gönderilemez.';
  end if;

  if public.is_official_account(p_recipient_id) and not public.is_official_account(v_sender) then
    raise exception 'Resmî Talko hesabına hediye veya mesaj gönderilemez.';
  end if;

  v_clean_code := trim(coalesce(p_reward_code, ''));
  if v_clean_code = 'ice_crystal' then
    v_reward_name := 'Buz Kristali';
    v_reward_rarity := 'Ender';
  elsif v_clean_code = 'mini_snowman' then
    v_reward_name := 'Mini Kardan Adam';
    v_reward_rarity := 'Nadir';
  elsif v_clean_code = 'legendary_ice_crown' then
    v_reward_name := 'Efsanevi Buz Tacı';
    v_reward_rarity := 'Efsanevi';
  else
    raise exception 'Geçersiz ödül türü.';
  end if;

  select i.quantity
  into v_current_qty
  from public.user_reward_inventory i
  where i.user_id = v_sender
    and i.reward_code = v_clean_code
  for update;

  if coalesce(v_current_qty, 0) < 1 then
    raise exception 'Envanterinizde bu ödülden yeterli adet bulunmuyor.';
  end if;

  update public.user_reward_inventory
  set
    quantity = quantity - 1,
    updated_at = now()
  where user_id = v_sender
    and reward_code = v_clean_code
  returning quantity into v_remaining_qty;

  insert into public.user_reward_inventory (
    user_id,
    reward_code,
    reward_name,
    reward_rarity,
    quantity,
    updated_at
  )
  values (
    p_recipient_id,
    v_clean_code,
    v_reward_name,
    v_reward_rarity,
    1,
    now()
  )
  on conflict (user_id, reward_code) do update
    set
      quantity = public.user_reward_inventory.quantity + 1,
      reward_name = excluded.reward_name,
      reward_rarity = excluded.reward_rarity,
      updated_at = now();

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

  insert into public.user_reward_shares (
    sender_id,
    recipient_id,
    conversation_id,
    reward_code,
    reward_name,
    reward_rarity
  )
  values (
    v_sender,
    p_recipient_id,
    v_conv_id,
    v_clean_code,
    v_reward_name,
    v_reward_rarity
  )
  returning * into v_share;

  insert into public.messages (
    conversation_id,
    sender_id,
    body,
    message_type,
    reward_share_id
  )
  values (
    v_conv_id,
    v_sender,
    v_reward_name || ' hediyesi gönderdi',
    'text',
    v_share.id
  )
  returning * into v_message;

  update public.user_reward_shares
  set message_id = v_message.id
  where id = v_share.id;

  return jsonb_build_object(
    'share_id', v_share.id,
    'conversation_id', v_conv_id,
    'message_id', v_message.id,
    'reward_code', v_clean_code,
    'reward_name', v_reward_name,
    'reward_rarity', v_reward_rarity,
    'remaining_quantity', coalesce(v_remaining_qty, 0),
    'message', row_to_json(v_message)
  );
end;
$$;

revoke all on function public.send_inventory_reward_to_friend(uuid, text) from public;
grant execute on function public.send_inventory_reward_to_friend(uuid, text) to authenticated;

do $$
begin
  if exists (
    select 1
    from pg_publication
    where pubname = 'supabase_realtime'
      and not puballtables
  ) then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'official_gift_deliveries'
    ) then
      alter publication supabase_realtime add table public.official_gift_deliveries;
    end if;

    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'user_reward_inventory'
    ) then
      alter publication supabase_realtime add table public.user_reward_inventory;
    end if;
  end if;
end $$;

