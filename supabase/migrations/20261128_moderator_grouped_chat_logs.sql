-- =====================================================================
-- Talko 2.0 - Moderatör Paneli Gruplandırılmış Sohbet Logları Migration
-- Supabase Dashboard -> SQL Editor üzerinde çalıştırın.
-- Güvenli ve tekrar çalıştırılabilir (idempotent) yapıdadır.
-- =====================================================================

-- 1. Yetkili (Yönetici / Moderatör): Sohbet loglarını DM / Grup bazında gruplayarak listeleme
-- Not: Moderatör yetkisi (is_app_staff) yalnızca izinli moderasyon loglarına erişir; admin yetkisi vermez.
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

-- 2. Yetkili (Yönetici / Moderatör): Seçili konuşmanın tüm mesaj geçmişini kronolojik getirme
-- (Silinmiş mesajların eski metin veya medya içeriği kesinlikle döndürülmez)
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

-- 3. Yetkili (Yönetici / Moderatör): Silinmemiş sohbet medyalarını (chat-media) moderasyon incelemesi amacıyla görüntüleyebilme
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
