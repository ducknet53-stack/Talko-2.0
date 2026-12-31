-- =====================================================================
-- TALKO — BANLI / SİLİNMİŞ KULLANICI PROFİL KARTI VE DM ENGELİ
--
-- Özellikler:
-- 1. Eski migration dosyalarına dokunulmaz; tamamen yeni ve idempotent bir
--    migration olarak çalışır.
-- 2. Silinmiş veya profili bulunmayan kullanıcıları tespit eden
--    public.is_profile_deleted(uuid) yardımcısı eklenir.
-- 3. DM alıcısının banlı veya silinmiş (ya da DM'de karşı katılımcının
--    kalmamış) olup olmadığını kontrol eden
--    public.is_dm_recipient_unavailable(uuid, uuid) fonksiyonu eklenir.
-- 4. Profil kartından (grup üye listesi dahil) banlı/silinmiş durumunu
--    hassas veri (ban sebebi vb.) sızdırmadan döndüren
--    public.get_profile_card_status(uuid) RPC'si eklenir.
-- 5. get_or_create_direct_conversation, send_direct_message,
--    public.messages INSERT RLS politikası ve chat-media / voice-messages
--    Storage INSERT politikaları hem banlı hem silinmiş DM alıcılarını
--    sunucu tarafında engeller (resmî hesap, susturma ve sistem mesajı
--    kuralları korunur).
-- 6. Mevcut sohbet geçmişleri, grup içi mesajlaşma, yardımcı yönetici,
--    sistem duyuruları, moderatör ban/susturma ve Talko Spark bozulmaz.
-- =====================================================================

-- 1. Kullanıcının silinmiş veya profilinin eksik olup olmadığını kontrol et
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

-- 2. DM alıcısı banlı mı veya silinmiş/ayrılmış mı?
create or replace function public.is_dm_recipient_unavailable(
  check_conversation_id uuid,
  sender_user_id uuid default auth.uid()
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_is_group boolean;
  v_other_count integer;
  v_has_unavailable boolean;
begin
  if check_conversation_id is null or sender_user_id is null then
    return false;
  end if;

  select c.is_group
  into v_is_group
  from public.conversations c
  where c.id = check_conversation_id;

  -- Grup sohbetlerinde tek bir üyenin banlı/silinmiş olması grubu kilitlemez.
  if v_is_group is distinct from false then
    return false;
  end if;

  select
    count(*)::integer,
    coalesce(
      bool_or(
        public.is_user_banned(cp.user_id)
        or public.is_profile_deleted(cp.user_id)
      ),
      false
    )
  into v_other_count, v_has_unavailable
  from public.conversation_participants cp
  where cp.conversation_id = check_conversation_id
    and cp.user_id <> sender_user_id;

  return v_other_count < 1 or v_has_unavailable;
end;
$$;

revoke all on function public.is_dm_recipient_unavailable(uuid, uuid) from public, anon;
grant execute on function public.is_dm_recipient_unavailable(uuid, uuid) to authenticated;

-- 3. Profil kartı durum RPC'si (ban sebebi veya e-posta gibi hassas veri döndürmez)
create or replace function public.get_profile_card_status(
  p_profile_id uuid
)
returns table (
  profile_exists boolean,
  is_banned boolean,
  is_deleted boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_caller uuid;
  v_deleted boolean;
  v_exists boolean;
  v_banned boolean;
begin
  v_caller := auth.uid();
  if v_caller is null then
    raise exception 'Oturum doğrulanamadı.';
  end if;

  if public.is_user_banned(v_caller) then
    raise exception 'Hesabınız banlandığı için bu işlem kullanılamaz.';
  end if;

  if p_profile_id is null then
    return query select false, false, true;
    return;
  end if;

  select exists (
    select 1
    from public.profiles p
    where p.id = p_profile_id
  )
  into v_exists;

  v_deleted := public.is_profile_deleted(p_profile_id);
  v_banned := public.is_user_banned(p_profile_id);

  return query
  select
    (v_exists and not v_deleted),
    coalesce(v_banned, false),
    coalesce(v_deleted, true);
end;
$$;

revoke all on function public.get_profile_card_status(uuid) from public, anon;
grant execute on function public.get_profile_card_status(uuid) to authenticated;

-- 4. DM oluşturma / açma RPC'si (banlı + silinmiş + resmî hesap korumaları)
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

  if public.is_profile_deleted(p_recipient_id) then
    raise exception 'Bu kullanıcı hesabı silinmiş veya artık kullanılamıyor. Özel sohbet başlatılamaz.';
  end if;

  if public.is_user_banned(p_recipient_id) then
    raise exception 'Bu kullanıcı banlandığı için özel sohbet başlatılamaz ve mesaj gönderilemez.';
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

revoke all on function public.get_or_create_direct_conversation(uuid) from public, anon;
grant execute on function public.get_or_create_direct_conversation(uuid) to authenticated;

-- 5. DM gönderme RPC'si (banlı + silinmiş + susturma + resmî hesap korumaları)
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

  if p_recipient_id is null or p_recipient_id = v_sender then
    raise exception 'Geçersiz alıcı kullanıcı.';
  end if;

  if public.is_profile_deleted(p_recipient_id) then
    raise exception 'Bu kullanıcı hesabı silinmiş veya artık kullanılamıyor. Mesaj gönderilemez.';
  end if;

  if public.is_user_banned(p_recipient_id) then
    raise exception 'Bu kullanıcı banlandığı için mesaj gönderilemez.';
  end if;

  if public.is_official_account(p_recipient_id)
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

  if public.is_dm_recipient_unavailable(v_conv_id, v_sender) then
    raise exception 'Bu kullanıcı banlandığı veya hesabı silindiği için mesaj gönderilemez.';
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

revoke all on function public.send_direct_message(uuid, text, text, text, text, bigint, text) from public, anon;
grant execute on function public.send_direct_message(uuid, text, text, text, text, bigint, text) to authenticated;

-- 6. Messages INSERT RLS politikası (tüm mevcut kurallar korunur + silinmiş/banlı DM engeli)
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
  and not public.is_dm_recipient_unavailable(conversation_id, auth.uid())
  and not public.is_dm_recipient_official(conversation_id, auth.uid())
  and edited_at is null
  and deleted_at is null
  and deleted_by is null
);

-- 7. Storage chat-media INSERT politikası (silinmiş/banlı DM'ye medya yükleme engeli)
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
  and not public.is_dm_recipient_unavailable(((storage.foldername(name))[1])::uuid, auth.uid())
  and not public.is_dm_recipient_official(((storage.foldername(name))[1])::uuid, auth.uid())
);

-- 8. Storage voice-messages INSERT politikası (silinmiş/banlı DM'ye sesli mesaj yükleme engeli)
drop policy if exists "Talko voice messages member insert" on storage.objects;
create policy "Talko voice messages member insert"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'voice-messages'
  and auth.uid() is not null
  and not public.is_user_banned(auth.uid())
  and not public.is_user_muted(auth.uid())
  and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and (storage.foldername(name))[2] = auth.uid()::text
  and public.is_conversation_member(((storage.foldername(name))[1])::uuid, auth.uid())
  and not public.is_dm_recipient_banned(((storage.foldername(name))[1])::uuid, auth.uid())
  and not public.is_dm_recipient_unavailable(((storage.foldername(name))[1])::uuid, auth.uid())
  and not public.is_dm_recipient_official(((storage.foldername(name))[1])::uuid, auth.uid())
);
