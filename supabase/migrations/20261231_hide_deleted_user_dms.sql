-- =====================================================================
-- TALKO — SİLİNMİŞ KULLANICILARLA OLAN DM'LERİ SOHBET LİSTESİNDEN GİZLE
--
-- Özellikler:
-- 1. Eski migration dosyalarına dokunulmaz; tamamen yeni ve idempotenttir.
-- 2. Mesajlar ve sohbet kayıtları veritabanından silinmez; yalnızca
--    hesabı silinmiş (profili veya auth.users kaydı bulunmayan)
--    kullanıcılarla olan birebir sohbetler (DM) sohbet listesinden
--    gizlenir ("Kullanıcı" satırı oluşmaz).
-- 3. Grup sohbetleri ve banlı kullanıcılarla olan mevcut DM kayıtları
--    etkilenmez (mevcut resmi hesap ve ban kuralları korunur).
-- =====================================================================

create or replace function public.is_profile_deleted(
  check_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select
    check_user_id is null
    or not exists (
      select 1
      from public.profiles p
      where p.id = check_user_id
    )
    or not exists (
      select 1
      from auth.users u
      where u.id = check_user_id
    );
$$;

revoke all on function public.is_profile_deleted(uuid) from public, anon;
grant execute on function public.is_profile_deleted(uuid) to authenticated;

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
    and (
      c.is_group = true
      or (
        other_profile.id is not null
        and (
          other_profile.is_banned = true
          or (
            not public.is_profile_deleted(other_profile.id)
            and coalesce(
              nullif(trim(other_profile.display_name), ''),
              nullif(trim(other_profile.username), '')
            ) is not null
          )
        )
      )
    )
  order by
    coalesce(c.last_message_at, c.created_at) desc,
    c.updated_at desc,
    c.id desc;
$$;

revoke all on function public.list_my_conversations() from public, anon;
grant execute on function public.list_my_conversations() to authenticated;
