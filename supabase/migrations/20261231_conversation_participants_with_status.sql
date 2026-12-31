-- =====================================================================
-- TALKO — GRUP / SOHBET KATILIMCILARI + BAN/SİLİNME DURUMU (TEK SORGU)
--
-- Özellikler:
-- 1. Eski migration dosyalarına dokunulmaz; tamamen yeni ve idempotenttir.
-- 2. public.list_conversation_participants(uuid) RPC'si katılımcıları,
--    grup rollerini, okundu/iletildi bilgilerini ve banlı/silinmiş
--    durumunu tek bir veritabanı sorgusunda döndürür.
-- 3. Böylece grup üye listesinde "Banlı" rozeti gecikmeden / flash
--    yapmadan doğrudan görünür.
-- 4. Yalnızca oturum açmış, banlı olmayan ve sohbetin üyesi olan
--    kullanıcılar çağırabilir. Ban sebebi veya e-posta gibi hassas
--    veriler döndürülmez.
-- =====================================================================

create or replace function public.list_conversation_participants(
  p_conversation_id uuid
)
returns table (
  user_id uuid,
  group_role text,
  joined_at timestamptz,
  last_delivered_at timestamptz,
  last_read_at timestamptz,
  username text,
  display_name text,
  about text,
  avatar_url text,
  role text,
  is_verified boolean,
  is_official boolean,
  account_type text,
  last_seen_at timestamptz,
  created_at timestamptz,
  is_banned boolean,
  is_deleted boolean
)
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  v_caller uuid;
begin
  v_caller := auth.uid();
  if v_caller is null then
    raise exception 'Oturum doğrulanamadı.';
  end if;

  if public.is_user_banned(v_caller) then
    raise exception 'Hesabınız banlandığı için bu işlem kullanılamaz.';
  end if;

  if p_conversation_id is null then
    raise exception 'Geçersiz sohbet kimliği.';
  end if;

  if not public.is_conversation_member(p_conversation_id, v_caller) then
    raise exception 'Bu sohbetin katılımcılarını görüntüleme yetkiniz yok.';
  end if;

  return query
  select
    cp.user_id,
    coalesce(nullif(cp.group_role, ''), 'member') as group_role,
    cp.joined_at,
    coalesce(cp.last_delivered_at, cp.last_read_at) as last_delivered_at,
    cp.last_read_at,
    p.username,
    p.display_name,
    p.about,
    p.avatar_url,
    p.role,
    coalesce(p.is_verified, false) as is_verified,
    coalesce(p.is_official, false) as is_official,
    coalesce(p.account_type, case when coalesce(p.is_official, false) then 'official' else 'standard' end) as account_type,
    p.last_seen_at,
    p.created_at,
    exists (
      select 1
      from public.user_bans b
      where b.user_id = cp.user_id
        and b.revoked_at is null
        and (b.expires_at is null or b.expires_at > now())
    ) as is_banned,
    (
      p.id is null
      or not exists (
        select 1
        from auth.users u
        where u.id = cp.user_id
      )
    ) as is_deleted
  from public.conversation_participants cp
  left join public.profiles p
    on p.id = cp.user_id
  where cp.conversation_id = p_conversation_id
  order by coalesce(p.display_name, p.username, '') asc;
end;
$$;

revoke all on function public.list_conversation_participants(uuid) from public, anon;
grant execute on function public.list_conversation_participants(uuid) to authenticated;
