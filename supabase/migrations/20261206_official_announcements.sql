-- =====================================================================
-- Talko Resmî Hesap Duyuru Gönderme Sistemi
-- =====================================================================
-- Bu migration yalnızca talko.helpdesk@outlook.com (@talko) resmî hesabı
-- tarafından kullanılabilen Duyuru Gönderme Paneli altyapısını ekler.
--
-- Özellikler:
-- 1. Sunucu tarafında e-posta + is_official + account_type üçlü doğrulaması
-- 2. public.official_announcements & public.official_announcement_deliveries
-- 3. public.messages üzerinde is_announcement / announcement_id takibi
--    (normal kullanıcıların veya normal sohbetlerin sahte duyuru göndermesi engellenir)
-- 4. Tek görsel yüklemesiyle tüm alıcılara güvenli imzalı URL erişimi (chat-media RLS)
-- 5. Idempotency key + benzersiz teslimat anahtarı ile çift gönderim koruması
-- 6. Büyük kullanıcı listeleri için kontrollü toplu (chunked) gönderim RPC'leri
-- =====================================================================

-- 1. Yalnızca gerçek talko.helpdesk@outlook.com (@talko) hesabını doğrulayan yardımcı fonksiyon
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

-- 2. Duyuru kampanyaları ve alıcı bazlı teslimat kayıtları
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

-- 3. messages tablosuna duyuru işareti ekle ve doğrudan istemci eklemelerinde sahte işareti engelle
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

-- 4. chat-media depolama politikaları (resmî duyuru görseli yükleme ve alıcıların okuma yetkisi)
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

-- 5. Duyuru alıcılarını ve toplam uygun kullanıcı sayısını getir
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

-- 6. Duyuruyu idempotent olarak hazırla ve uygun alıcı kimliklerini sabitle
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

  -- Aynı idempotency_key ile daha önce başlatılmışsa çift gönderimi engelle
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

-- 7. Kontrollü parça (chunk) gönderim RPC'si (her alıcı izole işlenir, hata raporlanır, çift kayıt oluşmaz)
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

    -- Daha önce başarıyla gönderildiyse atla (çift gönderim koruması)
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
