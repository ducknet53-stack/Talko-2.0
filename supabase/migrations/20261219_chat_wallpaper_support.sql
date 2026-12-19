-- =====================================================================
-- Talko: Sohbet Bazlı Özel Fotoğraf Arka Planı (Chat Wallpaper)
-- Güvenli, özel (private) Supabase Storage + RLS + RPC desteği
-- =====================================================================
-- Mevcut veriler, mesajlar, sohbetler, tema renkleri ve kullanıcılar
-- korunur. Her kullanıcı yalnızca kendi katıldığı sohbet için kendi
-- arka planını görebilir, değiştirebilir veya kaldırabilir.
-- =====================================================================

-- 1. conversation_participants tablosuna kullanıcı + sohbet bazlı kolonlar
alter table public.conversation_participants
  add column if not exists chat_wallpaper_path text null;

alter table public.conversation_participants
  add column if not exists chat_wallpaper_settings jsonb not null
  default '{"dim": 28, "zoom": 1, "posX": 50, "posY": 50}'::jsonb;

alter table public.conversation_participants
  drop constraint if exists conversation_participants_wallpaper_path_check;

alter table public.conversation_participants
  add constraint conversation_participants_wallpaper_path_check
  check (
    chat_wallpaper_path is null
    or (
      length(chat_wallpaper_path) <= 320
      and chat_wallpaper_path not like '%..%'
      and chat_wallpaper_path ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[a-zA-Z0-9._-]+\.(jpg|jpeg|png|webp)$'
    )
  );

-- 2. Özel (public = false) chat-wallpapers depolama kovası
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'chat-wallpapers',
  'chat-wallpapers',
  false,
  2097152, -- 2 MB (istemci tarafında sıkıştırılmış görseller için)
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- 3. Katı Storage RLS politikaları (yalnızca sahibi + yetkili sohbet üyesi)
-- Dosya yolu formatı: {user_id}/{conversation_id}/{filename}
drop policy if exists "Talko chat wallpapers owner select" on storage.objects;
create policy "Talko chat wallpapers owner select"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'chat-wallpapers'
  and auth.uid() is not null
  and not public.is_user_banned(auth.uid())
  and (storage.foldername(name))[1] = auth.uid()::text
  and (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and public.is_conversation_member(((storage.foldername(name))[2])::uuid, auth.uid())
);

drop policy if exists "Talko chat wallpapers owner insert" on storage.objects;
create policy "Talko chat wallpapers owner insert"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'chat-wallpapers'
  and auth.uid() is not null
  and not public.is_user_banned(auth.uid())
  and (storage.foldername(name))[1] = auth.uid()::text
  and (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and public.is_conversation_member(((storage.foldername(name))[2])::uuid, auth.uid())
);

drop policy if exists "Talko chat wallpapers owner update" on storage.objects;
create policy "Talko chat wallpapers owner update"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'chat-wallpapers'
  and auth.uid() is not null
  and not public.is_user_banned(auth.uid())
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id = 'chat-wallpapers'
  and auth.uid() is not null
  and not public.is_user_banned(auth.uid())
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Talko chat wallpapers owner delete" on storage.objects;
create policy "Talko chat wallpapers owner delete"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'chat-wallpapers'
  and auth.uid() is not null
  and (storage.foldername(name))[1] = auth.uid()::text
);

-- 4. Kullanıcının kendi sohbet arka planlarını getir
drop function if exists public.get_my_conversation_wallpapers();
create or replace function public.get_my_conversation_wallpapers()
returns table (
  conversation_id uuid,
  chat_wallpaper_path text,
  chat_wallpaper_settings jsonb
)
language sql
stable
security definer
set search_path = public
as $$
  select
    cp.conversation_id,
    cp.chat_wallpaper_path,
    cp.chat_wallpaper_settings
  from public.conversation_participants cp
  where cp.user_id = auth.uid()
    and not public.is_user_banned(auth.uid())
    and cp.chat_wallpaper_path is not null;
$$;

revoke all on function public.get_my_conversation_wallpapers() from public;
grant execute on function public.get_my_conversation_wallpapers() to authenticated;

-- 5. Sohbet arka planını güvenli şekilde kaydet / güncelle / kaldır
drop function if exists public.set_conversation_chat_wallpaper(uuid, text, jsonb);
create or replace function public.set_conversation_chat_wallpaper(
  p_conversation_id uuid,
  p_wallpaper_path text default null,
  p_settings jsonb default '{}'::jsonb
)
returns table (
  previous_path text,
  wallpaper_path text,
  settings jsonb
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_clean_path text;
  v_prev_path text;
  v_prev_settings jsonb;
  v_dim integer;
  v_zoom numeric;
  v_pos_x numeric;
  v_pos_y numeric;
  v_next_settings jsonb;
  v_expected_prefix text;
  v_day_key text;
begin
  v_user := auth.uid();
  if v_user is null or public.is_user_banned(v_user) then
    raise exception 'Bu işlem için yetkiniz yok.';
  end if;

  if p_conversation_id is null or not public.is_conversation_member(p_conversation_id, v_user) then
    raise exception 'Bu sohbete erişim yetkiniz yok.';
  end if;

  v_clean_path := nullif(trim(coalesce(p_wallpaper_path, '')), '');
  v_expected_prefix := v_user::text || '/' || p_conversation_id::text || '/';

  if v_clean_path is not null then
    if length(v_clean_path) > 320
       or v_clean_path like '%..%'
       or left(v_clean_path, length(v_expected_prefix)) <> v_expected_prefix
       or v_clean_path !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[a-zA-Z0-9._-]+\.(jpg|jpeg|png|webp)$'
    then
      raise exception 'Geçersiz arka plan dosya yolu.';
    end if;
  end if;

  select cp.chat_wallpaper_path, cp.chat_wallpaper_settings
  into v_prev_path, v_prev_settings
  from public.conversation_participants cp
  where cp.conversation_id = p_conversation_id
    and cp.user_id = v_user
  for update;

  if not found then
    raise exception 'Sohbet üyeliği bulunamadı.';
  end if;

  -- Sayısal ayarları güvenli aralıklara sınırla
  begin
    v_dim := coalesce((p_settings->>'dim')::numeric::integer, 28);
  exception when others then
    v_dim := 28;
  end;
  v_dim := greatest(0, least(80, v_dim));

  begin
    v_zoom := coalesce((p_settings->>'zoom')::numeric, 1);
  exception when others then
    v_zoom := 1;
  end;
  v_zoom := greatest(1, least(3, round(v_zoom, 2)));

  begin
    v_pos_x := coalesce((p_settings->>'posX')::numeric, 50);
  exception when others then
    v_pos_x := 50;
  end;
  v_pos_x := greatest(0, least(100, round(v_pos_x, 2)));

  begin
    v_pos_y := coalesce((p_settings->>'posY')::numeric, 50);
  exception when others then
    v_pos_y := 50;
  end;
  v_pos_y := greatest(0, least(100, round(v_pos_y, 2)));

  v_next_settings := jsonb_build_object(
    'dim', v_dim,
    'zoom', v_zoom,
    'posX', v_pos_x,
    'posY', v_pos_y
  );

  update public.conversation_participants
  set
    chat_wallpaper_path = v_clean_path,
    chat_wallpaper_settings = v_next_settings
  where conversation_id = p_conversation_id
    and user_id = v_user;

  -- Kar Festivali 'personalize_chat' görevi mevcutsa güvenli şekilde ilerlet
  if v_clean_path is not null
     and v_clean_path is distinct from v_prev_path
     and to_regprocedure('public.internal_record_winter_festival_progress(uuid,text,text)') is not null
  then
    v_day_key := to_char(now() at time zone 'UTC', 'YYYY-MM-DD');
    perform public.internal_record_winter_festival_progress(
      v_user,
      'personalize_chat',
      'chat_wallpaper:' || p_conversation_id::text || ':' || v_day_key
    );
  end if;

  return query select v_prev_path, v_clean_path, v_next_settings;
end;
$$;

revoke all on function public.set_conversation_chat_wallpaper(uuid, text, jsonb) from public;
grant execute on function public.set_conversation_chat_wallpaper(uuid, text, jsonb) to authenticated;
