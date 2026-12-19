-- =====================================================================
-- Talko: Sohbet Bazlı Ortak Fotoğraf Arka Planı Senkronizasyonu (Realtime)
-- =====================================================================
-- Güvenlik ve Mimari İlkeler:
-- 1. Yeni tablo veya yeni kolon oluşturulmaz; mevcut
--    public.conversation_participants.chat_wallpaper_path ve
--    chat_wallpaper_settings kolonları kullanılır.
-- 2. chat-wallpapers Supabase Storage kovası PRIVATE (public = false)
--    olarak kalır.
-- 3. Okuma (SELECT) yetkisi yalnızca yasaklanmamış ilgili sohbet
--    katılımcılarına verilir; sohbet üyesi olmayanlar erişemez.
-- 4. Yükleme (INSERT) dosyaları yalnızca yükleyen kullanıcının kendi
--    klasörü altına ({auth.uid()}/{conversation_id}/{filename}) yazılır.
-- 5. Silme (DELETE) yalnızca dosya sahibi veya artık aktif olarak
--    hiçbir katılımcı tarafından kullanılmayan eski sohbet dosyasını
--    temizleyen sohbet katılımcısı tarafından yapılabilir.
-- 6. Mevcut chat_theme ortak renk senkronizasyonu ve mesajlar korunur.
-- =====================================================================

-- 1. Kovanın private (public = false) ve kısıtlı olduğundan emin ol
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'chat-wallpapers',
  'chat-wallpapers',
  false,
  2097152, -- 2 MB
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- 2. Mevcut konuşmalarda tek bir fotoğraf arka planı varsa (diğer üyelerde
--    boş/null ise) tercihi kaybetmeden o sohbetin diğer üyelerine eşitle.
--    Birden fazla farklı fotoğraf seçilmiş sohbetlere dokunulmaz.
with single_wallpaper as (
  select
    cp.conversation_id,
    min(cp.chat_wallpaper_path) as shared_path,
    (
      array_agg(cp.chat_wallpaper_settings order by cp.joined_at asc, cp.user_id asc)
    )[1] as shared_settings
  from public.conversation_participants cp
  where cp.chat_wallpaper_path is not null
  group by cp.conversation_id
  having count(distinct cp.chat_wallpaper_path) = 1
)
update public.conversation_participants cp
set
  chat_wallpaper_path = sw.shared_path,
  chat_wallpaper_settings = coalesce(
    sw.shared_settings,
    '{"dim": 28, "zoom": 1, "posX": 50, "posY": 50}'::jsonb
  )
from single_wallpaper sw
where cp.conversation_id = sw.conversation_id
  and cp.chat_wallpaper_path is null;

-- 3. Yeni eklenen sohbet katılımcılarının sohbetin mevcut ortak renk temasını
--    ve ortak fotoğraf arka planını otomatik devralması
create or replace function public.trg_fn_conversation_participant_inherit_chat_theme()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing_theme text;
  v_existing_wp_path text;
  v_existing_wp_settings jsonb;
begin
  if new.chat_theme is null or new.chat_theme = 'default' then
    select cp.chat_theme
    into v_existing_theme
    from public.conversation_participants cp
    where cp.conversation_id = new.conversation_id
      and cp.chat_theme in (
        'ice_blue',
        'pine_night',
        'aurora_violet',
        'frost_amber'
      )
    order by cp.joined_at asc, cp.user_id asc
    limit 1;

    if v_existing_theme is not null then
      new.chat_theme := v_existing_theme;
    else
      new.chat_theme := 'default';
    end if;
  end if;

  if new.chat_wallpaper_path is null then
    select cp.chat_wallpaper_path, cp.chat_wallpaper_settings
    into v_existing_wp_path, v_existing_wp_settings
    from public.conversation_participants cp
    where cp.conversation_id = new.conversation_id
      and cp.chat_wallpaper_path is not null
    order by cp.joined_at asc, cp.user_id asc
    limit 1;

    if v_existing_wp_path is not null then
      new.chat_wallpaper_path := v_existing_wp_path;
      new.chat_wallpaper_settings := coalesce(
        v_existing_wp_settings,
        '{"dim": 28, "zoom": 1, "posX": 50, "posY": 50}'::jsonb
      );
    end if;
  end if;

  return new;
end;
$$;

-- 4. Eski arka plan dosyasının güvenli temizlenmesi için yardımcı fonksiyon
--    (Aktif olarak kullanılan bir fotoğraf başka üye tarafından doğrudan silinemez;
--     önce RPC ile değiştirilir/kaldırılır, ardından eski dosya temizlenir.)
create or replace function public.can_delete_chat_wallpaper_object(
  p_object_name text,
  p_user_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_owner text;
  v_conv_text text;
  v_conv_id uuid;
begin
  if p_user_id is null or p_object_name is null then
    return false;
  end if;

  v_owner := (storage.foldername(p_object_name))[1];
  v_conv_text := (storage.foldername(p_object_name))[2];

  -- Dosya sahibi kendi yüklediği dosyayı (ör. RPC hatasında rollback) silebilir
  if v_owner = p_user_id::text then
    return true;
  end if;

  if public.is_user_banned(p_user_id) then
    return false;
  end if;

  if v_conv_text is null
     or v_conv_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  then
    return false;
  end if;

  v_conv_id := v_conv_text::uuid;

  if not public.is_conversation_member(v_conv_id, p_user_id) then
    return false;
  end if;

  -- Yalnızca sohbette artık aktif olmayan (değiştirilmiş/kaldırılmış) eski dosya silinebilir
  return not exists (
    select 1
    from public.conversation_participants cp
    where cp.conversation_id = v_conv_id
      and cp.chat_wallpaper_path = p_object_name
  );
end;
$$;

revoke all on function public.can_delete_chat_wallpaper_object(text, uuid) from public;
grant execute on function public.can_delete_chat_wallpaper_object(text, uuid) to authenticated;

-- 5. Storage RLS politikalarını ortak sohbet erişimine göre güncelle
drop policy if exists "Talko chat wallpapers owner select" on storage.objects;
drop policy if exists "Talko chat wallpapers member select" on storage.objects;
create policy "Talko chat wallpapers member select"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'chat-wallpapers'
  and auth.uid() is not null
  and not public.is_user_banned(auth.uid())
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
  and (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and public.is_conversation_member(((storage.foldername(name))[2])::uuid, auth.uid())
)
with check (
  bucket_id = 'chat-wallpapers'
  and auth.uid() is not null
  and not public.is_user_banned(auth.uid())
  and (storage.foldername(name))[1] = auth.uid()::text
  and (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and public.is_conversation_member(((storage.foldername(name))[2])::uuid, auth.uid())
);

drop policy if exists "Talko chat wallpapers owner delete" on storage.objects;
drop policy if exists "Talko chat wallpapers member delete" on storage.objects;
create policy "Talko chat wallpapers member delete"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'chat-wallpapers'
  and auth.uid() is not null
  and public.can_delete_chat_wallpaper_object(name, auth.uid())
);

-- 6. Ortak sohbet arka planı kaydetme/güncelleme/kaldırma RPC'si
--    Mevcut imza ve dönüş tipi korunur; chat_theme alanına dokunulmaz.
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
  v_any_prev_path text;
  v_is_existing_conv_path boolean := false;
  v_dim integer;
  v_zoom numeric;
  v_pos_x numeric;
  v_pos_y numeric;
  v_next_settings jsonb;
  v_expected_prefix text;
  v_day_key text;
  v_safe_pattern text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[a-zA-Z0-9._-]+\.(jpg|jpeg|png|webp)$';
begin
  v_user := auth.uid();
  if v_user is null or public.is_user_banned(v_user) then
    raise exception 'Bu işlem için yetkiniz yok.';
  end if;

  if p_conversation_id is null or not public.is_conversation_member(p_conversation_id, v_user) then
    raise exception 'Bu sohbete erişim yetkiniz yok.';
  end if;

  -- Eşzamanlı güncellemede deadlock önlemek için deterministik satır kilidi
  perform 1
  from public.conversation_participants cp
  where cp.conversation_id = p_conversation_id
  order by cp.user_id
  for update;

  select cp.chat_wallpaper_path
  into v_prev_path
  from public.conversation_participants cp
  where cp.conversation_id = p_conversation_id
    and cp.user_id = v_user;

  if not found then
    raise exception 'Sohbet üyeliği bulunamadı.';
  end if;

  select cp.chat_wallpaper_path
  into v_any_prev_path
  from public.conversation_participants cp
  where cp.conversation_id = p_conversation_id
    and cp.chat_wallpaper_path is not null
  order by case when cp.user_id = v_user then 0 else 1 end, cp.user_id asc
  limit 1;

  v_clean_path := nullif(trim(coalesce(p_wallpaper_path, '')), '');
  v_expected_prefix := v_user::text || '/' || p_conversation_id::text || '/';

  if v_clean_path is not null then
    -- Başka bir katılımcının yüklediği mevcut ortak fotoğrafın ayarlarını (karartma/yakınlaştırma/konum)
    -- değiştirmeye izin ver; yeni fotoğraf ise mutlaka yükleyenin kendi klasöründen olmalı.
    select exists (
      select 1
      from public.conversation_participants cp
      where cp.conversation_id = p_conversation_id
        and cp.chat_wallpaper_path = v_clean_path
    )
    into v_is_existing_conv_path;

    if length(v_clean_path) > 320
       or v_clean_path like '%..%'
       or v_clean_path !~* v_safe_pattern
       or (
         not v_is_existing_conv_path
         and left(v_clean_path, length(v_expected_prefix)) <> v_expected_prefix
       )
    then
      raise exception 'Geçersiz arka plan dosya yolu.';
    end if;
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

  -- Yalnızca bu sohbetin tüm katılımcılarında ortak arka planı güncelle
  -- (chat_theme alanına dokunulmaz, diğer sohbetler etkilenmez)
  update public.conversation_participants
  set
    chat_wallpaper_path = v_clean_path,
    chat_wallpaper_settings = v_next_settings
  where conversation_id = p_conversation_id
    and (
      chat_wallpaper_path is distinct from v_clean_path
      or chat_wallpaper_settings is distinct from v_next_settings
    );

  -- Kar Festivali 'personalize_chat' görev ilerlemesi yalnızca işlemi yapan kullanıcıya yazılır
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

  return query select coalesce(v_prev_path, v_any_prev_path), v_clean_path, v_next_settings;
end;
$$;

revoke all on function public.set_conversation_chat_wallpaper(uuid, text, jsonb) from public;
grant execute on function public.set_conversation_chat_wallpaper(uuid, text, jsonb) to authenticated;

-- 7. Realtime güvence kontrolü (idempotent)
alter table public.conversation_participants replica identity full;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1
       from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'conversation_participants'
     )
  then
    alter publication supabase_realtime add table public.conversation_participants;
  end if;
end;
$$;
