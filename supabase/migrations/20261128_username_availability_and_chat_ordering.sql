-- =====================================================================
-- Talko 2.0 - Kullanıcı Adı Kontrolü, Benzersizlik ve Sohbet Sıralaması
-- Supabase Dashboard -> SQL Editor üzerinde güvenli şekilde çalıştırılabilir.
-- Mevcut verileri silmez; idempotenttir.
-- =====================================================================

-- 1. Kayıt sırasında güvenli kullanıcı adı uygunluk kontrolü (anon + authenticated)
--    Yalnızca boolean döner; profil satırlarını veya e-postaları ifşa etmez.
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

-- 2. Eşzamanlı kayıtlarda aynı kullanıcı adının alınmasını önleyen benzersizlik kuralını doğrula
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and conname = 'profiles_username_lower_unique'
  ) then
    alter table public.profiles
      add constraint profiles_username_lower_unique unique (username_lower);
  end if;
end
$$;

-- 3. Sohbet sıralaması: en son mesaj gelen sohbet en üstte (deterministik tie-break ile)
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
