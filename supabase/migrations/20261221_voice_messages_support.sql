-- =====================================================================
-- Talko: Kota Verimli ve Gizli Sesli Mesaj Sistemi (Voice Messages)
-- =====================================================================
-- Mevcut veriler, mesajlar, görseller, sohbet temaları ve duvar kâğıtları
-- korunur. Ses dosyaları veritabanında veya Base64 olarak tutulmaz;
-- yalnızca private 'voice-messages' Storage bucket içinde saklanır.
-- =====================================================================

-- 1. public.messages tablosuna yalnızca süre kolonu ekle (Base64 / blob yok)
alter table public.messages
  add column if not exists media_duration_ms integer;

-- 2. Mesaj içerik kısıtını 'voice' türünü kapsayacak şekilde güncelle
alter table public.messages drop constraint if exists messages_body_length;
alter table public.messages drop constraint if exists messages_body_content_check;
alter table public.messages add constraint messages_body_content_check check (
  char_length(body) <= 4000
  and message_type in ('text', 'image', 'voice')
  and (
    (
      deleted_at is not null
      and body = ''
      and media_path is null
      and media_url is null
      and media_duration_ms is null
    )
    or (
      deleted_at is null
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

-- 3. Özel (private) 'voice-messages' Storage bucket (max 2 MB, yalnızca ses)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'voice-messages',
  'voice-messages',
  false,
  2097152, -- 2 MB (2 dk 24 kbps konuşma ~360-420 KB için güvenli üst sınır)
  array['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/aac']
)
on conflict (id) do update
set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- 4. Katı Storage RLS politikaları (yalnızca yetkili sohbet katılımcıları)
-- Dosya yolu formatı: {conversation_id}/{sender_id}/voice-{timestamp}-{rand}.{ext}
drop policy if exists "Talko voice messages member select" on storage.objects;
create policy "Talko voice messages member select"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'voice-messages'
  and auth.uid() is not null
  and not public.is_user_banned(auth.uid())
  and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and public.is_conversation_member(((storage.foldername(name))[1])::uuid, auth.uid())
);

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
  and not public.is_dm_recipient_official(((storage.foldername(name))[1])::uuid, auth.uid())
);

-- Gönderen, başarısız yükleme geri alımında ve kendi sildiği mesajın
-- dosyasını temizlerken yalnızca kendi klasöründeki ses dosyasını silebilir.
drop policy if exists "Talko voice messages sender delete" on storage.objects;
create policy "Talko voice messages sender delete"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'voice-messages'
  and auth.uid() is not null
  and not public.is_user_banned(auth.uid())
  and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and (storage.foldername(name))[2] = auth.uid()::text
  and public.is_conversation_member(((storage.foldername(name))[1])::uuid, auth.uid())
);

-- 5. Sohbet son mesaj önizlemesi tetikleyicisi ('voice' desteği)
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
  if new.message_type = 'image' then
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

  update public.conversation_participants
  set
    last_delivered_at = greatest(last_delivered_at, new.created_at),
    last_read_at = greatest(last_read_at, new.created_at)
  where conversation_id = new.conversation_id
    and user_id = new.sender_id;

  return new;
end;
$$;

-- 6. Sesli mesajların düzenlenmesini engelle (mevcut text/image kuralları korunur)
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

-- 7. Herkesten silme fonksiyonunu media_duration_ms alanını temizleyecek şekilde güncelle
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

notify pgrst, 'reload schema';
