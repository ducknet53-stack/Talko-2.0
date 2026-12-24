-- =====================================================================
-- Talko AI 2.0 — Veritabanı, RLS ve Depolama Migration
-- =====================================================================
-- DİKKAT: Bu dosyayı Supabase SQL Editor üzerinden manuel çalıştırın.
-- Mevcut conversations, profiles, messages, temalar, duvar kâğıtları,
-- sesli mesajlar ve Muse sistemleri korunur; hiçbir mevcut tablo
-- yeniden oluşturulmaz.
--
-- TEK KURUCU DOĞRULAMASI:
-- Aşağıdaki is_talko_ai_founder() fonksiyonundaki e-posta adresini
-- (veya isterseniz doğrudan kurucu auth.users UUID'sini) çalıştırmadan
-- önce doğrulayın. Varsayılan: 'yapayzekaatolyesi4@gmail.com'
-- =====================================================================

-- 1. TEK KURUCU YETKİ YARDIMCISI (e-posta / UUID doğrulaması)
create or replace function public.is_talko_ai_founder(
  check_user_id uuid default auth.uid()
)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select check_user_id is not null
    and not public.is_user_banned(check_user_id)
    and exists (
      select 1
      from auth.users u
      where u.id = check_user_id
        and lower(coalesce(u.email, '')) = lower('yapayzekaatolyesi4@gmail.com')
    );
$$;

revoke all on function public.is_talko_ai_founder(uuid) from public;
grant execute on function public.is_talko_ai_founder(uuid) to authenticated;

-- 2. MEVCUT public.messages TABLOSUNA EK AI ALANLARI (nullable / varsayılanlı)
alter table public.messages
  add column if not exists is_ai_message boolean not null default false;

alter table public.messages
  add column if not exists ai_request_id uuid;

alter table public.messages
  add column if not exists ai_model text;

alter table public.messages
  add column if not exists ai_metadata jsonb;

create index if not exists idx_messages_ai_request_id
  on public.messages (ai_request_id)
  where ai_request_id is not null;

-- 3. Mesaj içerik kısıtını AI Markdown uzunluğu (12000 karakter) ve mevcut
--    text/image/voice kurallarını koruyarak güncelle
alter table public.messages drop constraint if exists messages_body_length;
alter table public.messages drop constraint if exists messages_body_content_check;
alter table public.messages add constraint messages_body_content_check check (
  (
    (is_ai_message = true and char_length(body) <= 12000)
    or (is_ai_message = false and char_length(body) <= 4000)
  )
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

-- 4. sohbet son mesaj önizlemesi ve AI düzenleme koruması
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
  if coalesce(new.is_ai_message, false) then
    v_preview := left('Talko AI: ' || trim(coalesce(new.body, '')), 200);
  elsif new.message_type = 'image' then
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

  if not coalesce(new.is_ai_message, false) then
    update public.conversation_participants
    set
      last_delivered_at = greatest(last_delivered_at, new.created_at),
      last_read_at = greatest(last_read_at, new.created_at)
    where conversation_id = new.conversation_id
      and user_id = new.sender_id;
  end if;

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
  v_trimmed_body text;
  v_updated public.messages;
  v_latest_id uuid;
  v_preview text;
begin
  v_user := auth.uid();
  if v_user is null then
    raise exception 'Oturum doğrulanamadı.';
  end if;

  select * into v_msg
  from public.messages
  where id = p_message_id
  for update;

  if v_msg.id is null or not public.is_conversation_member(v_msg.conversation_id, v_user) then
    raise exception 'Mesaj bulunamadı veya bu sohbete erişim yetkiniz yok.';
  end if;

  if coalesce(v_msg.is_ai_message, false) then
    raise exception 'Talko AI yanıtları düzenlenemez.';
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
  set body = v_trimmed_body, edited_at = now()
  where id = p_message_id
  returning * into v_updated;

  select m.id into v_latest_id
  from public.messages m
  where m.conversation_id = v_updated.conversation_id
  order by m.created_at desc, m.id desc
  limit 1;

  if v_latest_id = v_updated.id then
    if v_updated.message_type = 'image' then
      v_preview := case
        when char_length(v_updated.body) > 0 then left('📷 ' || v_updated.body, 200)
        else '📷 Fotoğraf'
      end;
    else
      v_preview := left(v_updated.body, 200);
    end if;

    update public.conversations
    set last_message_text = v_preview, updated_at = now()
    where id = v_updated.conversation_id;
  end if;

  return v_updated;
end;
$$;

-- 5. TALKO AI YAPILANDIRMASI (aktif profil fotoğrafı - tek satır)
create table if not exists public.talko_ai_config (
  id smallint primary key default 1 check (id = 1),
  avatar_url text,
  avatar_path text,
  avatar_version integer not null default 1,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.talko_ai_config (id, avatar_url, avatar_path, avatar_version)
values (1, null, null, 1)
on conflict (id) do nothing;

alter table public.talko_ai_config enable row level security;

drop policy if exists "Talko AI config read all authenticated" on public.talko_ai_config;
create policy "Talko AI config read all authenticated"
  on public.talko_ai_config for select
  to authenticated
  using (true);

drop policy if exists "Talko AI config founder insert" on public.talko_ai_config;
create policy "Talko AI config founder insert"
  on public.talko_ai_config for insert
  to authenticated
  with check (public.is_talko_ai_founder(auth.uid()));

drop policy if exists "Talko AI config founder update" on public.talko_ai_config;
create policy "Talko AI config founder update"
  on public.talko_ai_config for update
  to authenticated
  using (public.is_talko_ai_founder(auth.uid()))
  with check (public.is_talko_ai_founder(auth.uid()));

-- 6. TALKO AI İSTEK / KOTA / İDEMPOTENCY TABLOSU
create table if not exists public.talko_ai_requests (
  id uuid primary key default gen_random_uuid(),
  idempotency_key text not null unique,
  scope text not null check (scope in ('dm', 'group')),
  conversation_id uuid references public.conversations (id) on delete cascade,
  requester_id uuid not null references public.profiles (id) on delete cascade,
  trigger_message_id uuid references public.messages (id) on delete set null,
  response_message_id uuid,
  model text not null default 'gemini-helium',
  status text not null default 'preparing' check (status in ('preparing', 'streaming', 'completed', 'failed')),
  error_message text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists idx_talko_ai_requests_requester_created
  on public.talko_ai_requests (requester_id, created_at desc);

create index if not exists idx_talko_ai_requests_conversation_created
  on public.talko_ai_requests (conversation_id, created_at desc)
  where conversation_id is not null;

alter table public.talko_ai_requests enable row level security;

drop policy if exists "Talko AI requests read permitted" on public.talko_ai_requests;
create policy "Talko AI requests read permitted"
  on public.talko_ai_requests for select
  to authenticated
  using (
    requester_id = auth.uid()
    or (
      scope = 'group'
      and conversation_id is not null
      and public.is_conversation_member(conversation_id, auth.uid())
    )
  );

-- 7. TALKO AI ÖZEL DM MESAJLARI (sahte hesap olmadan kullanıcıya özel)
create table if not exists public.talko_ai_dm_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  body text not null default '' check (char_length(body) <= 12000),
  media_path text,
  media_mime text,
  ai_request_id uuid references public.talko_ai_requests (id) on delete set null,
  ai_model text,
  ai_metadata jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_talko_ai_dm_messages_user_created
  on public.talko_ai_dm_messages (user_id, created_at asc);

alter table public.talko_ai_dm_messages enable row level security;

drop policy if exists "Talko AI DM messages owner select" on public.talko_ai_dm_messages;
create policy "Talko AI DM messages owner select"
  on public.talko_ai_dm_messages for select
  to authenticated
  using (user_id = auth.uid() and not public.is_user_banned(auth.uid()));

drop policy if exists "Talko AI DM messages owner delete" on public.talko_ai_dm_messages;
create policy "Talko AI DM messages owner delete"
  on public.talko_ai_dm_messages for delete
  to authenticated
  using (user_id = auth.uid() and not public.is_user_banned(auth.uid()));

-- 8. KULLANICI AI AYARLARI (kişisel hafıza varsayılan kapalı)
create table if not exists public.talko_ai_user_settings (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  memory_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.talko_ai_user_settings enable row level security;

drop policy if exists "Talko AI user settings owner all" on public.talko_ai_user_settings;
create policy "Talko AI user settings owner all"
  on public.talko_ai_user_settings for all
  to authenticated
  using (user_id = auth.uid() and not public.is_user_banned(auth.uid()))
  with check (user_id = auth.uid() and not public.is_user_banned(auth.uid()));

-- 9. GRUP AI AYARLARI (grup hafızası varsayılan kapalı)
create table if not exists public.talko_ai_group_settings (
  conversation_id uuid primary key references public.conversations (id) on delete cascade,
  group_memory_enabled boolean not null default false,
  ai_enabled boolean not null default true,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.talko_ai_group_settings enable row level security;

drop policy if exists "Talko AI group settings member select" on public.talko_ai_group_settings;
create policy "Talko AI group settings member select"
  on public.talko_ai_group_settings for select
  to authenticated
  using (
    not public.is_user_banned(auth.uid())
    and public.is_conversation_member(conversation_id, auth.uid())
  );

drop policy if exists "Talko AI group settings member upsert" on public.talko_ai_group_settings;
create policy "Talko AI group settings member upsert"
  on public.talko_ai_group_settings for insert
  to authenticated
  with check (
    not public.is_user_banned(auth.uid())
    and public.is_conversation_member(conversation_id, auth.uid())
  );

drop policy if exists "Talko AI group settings member update" on public.talko_ai_group_settings;
create policy "Talko AI group settings member update"
  on public.talko_ai_group_settings for update
  to authenticated
  using (
    not public.is_user_banned(auth.uid())
    and public.is_conversation_member(conversation_id, auth.uid())
  )
  with check (
    not public.is_user_banned(auth.uid())
    and public.is_conversation_member(conversation_id, auth.uid())
  );

-- 10. İZİNLİ HAFIZA TABLOSU (kişisel ve grup kesinlikle ayrık)
create table if not exists public.talko_ai_memories (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('personal', 'group')),
  user_id uuid references public.profiles (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete cascade,
  content text not null check (char_length(trim(content)) between 1 and 400),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint talko_ai_memories_scope_check check (
    (scope = 'personal' and user_id is not null and conversation_id is null)
    or (scope = 'group' and conversation_id is not null and user_id is null)
  )
);

create index if not exists idx_talko_ai_memories_personal
  on public.talko_ai_memories (user_id, created_at desc)
  where scope = 'personal';

create index if not exists idx_talko_ai_memories_group
  on public.talko_ai_memories (conversation_id, created_at desc)
  where scope = 'group';

alter table public.talko_ai_memories enable row level security;

drop policy if exists "Talko AI personal memory owner select" on public.talko_ai_memories;
create policy "Talko AI personal memory owner select"
  on public.talko_ai_memories for select
  to authenticated
  using (
    not public.is_user_banned(auth.uid())
    and (
      (scope = 'personal' and user_id = auth.uid())
      or (
        scope = 'group'
        and conversation_id is not null
        and public.is_conversation_member(conversation_id, auth.uid())
      )
    )
  );

drop policy if exists "Talko AI memories permitted insert" on public.talko_ai_memories;
create policy "Talko AI memories permitted insert"
  on public.talko_ai_memories for insert
  to authenticated
  with check (
    not public.is_user_banned(auth.uid())
    and (
      (scope = 'personal' and user_id = auth.uid())
      or (
        scope = 'group'
        and conversation_id is not null
        and public.is_conversation_member(conversation_id, auth.uid())
        and exists (
          select 1 from public.talko_ai_group_settings gs
          where gs.conversation_id = talko_ai_memories.conversation_id
            and gs.group_memory_enabled = true
        )
      )
    )
  );

drop policy if exists "Talko AI memories permitted delete" on public.talko_ai_memories;
create policy "Talko AI memories permitted delete"
  on public.talko_ai_memories for delete
  to authenticated
  using (
    not public.is_user_banned(auth.uid())
    and (
      (scope = 'personal' and user_id = auth.uid())
      or (
        scope = 'group'
        and conversation_id is not null
        and public.is_conversation_member(conversation_id, auth.uid())
      )
    )
  );

-- 11. GERÇEK ANKETLER (asistan önerisi onaylandıktan sonra sohbete eklenir)
create table if not exists public.talko_ai_polls (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  created_by uuid not null references public.profiles (id) on delete cascade,
  question text not null check (char_length(trim(question)) between 1 and 240),
  options jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists public.talko_ai_poll_votes (
  poll_id uuid not null references public.talko_ai_polls (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  option_index integer not null check (option_index between 0 and 9),
  created_at timestamptz not null default now(),
  primary key (poll_id, user_id)
);

alter table public.talko_ai_polls enable row level security;
alter table public.talko_ai_poll_votes enable row level security;

drop policy if exists "Talko AI polls member select" on public.talko_ai_polls;
create policy "Talko AI polls member select"
  on public.talko_ai_polls for select
  to authenticated
  using (
    not public.is_user_banned(auth.uid())
    and public.is_conversation_member(conversation_id, auth.uid())
  );

drop policy if exists "Talko AI polls member insert" on public.talko_ai_polls;
create policy "Talko AI polls member insert"
  on public.talko_ai_polls for insert
  to authenticated
  with check (
    not public.is_user_banned(auth.uid())
    and created_by = auth.uid()
    and public.is_conversation_member(conversation_id, auth.uid())
  );

drop policy if exists "Talko AI poll votes member select" on public.talko_ai_poll_votes;
create policy "Talko AI poll votes member select"
  on public.talko_ai_poll_votes for select
  to authenticated
  using (
    not public.is_user_banned(auth.uid())
    and exists (
      select 1 from public.talko_ai_polls p
      where p.id = talko_ai_poll_votes.poll_id
        and public.is_conversation_member(p.conversation_id, auth.uid())
    )
  );

drop policy if exists "Talko AI poll votes member upsert" on public.talko_ai_poll_votes;
create policy "Talko AI poll votes member upsert"
  on public.talko_ai_poll_votes for insert
  to authenticated
  with check (
    not public.is_user_banned(auth.uid())
    and user_id = auth.uid()
    and exists (
      select 1 from public.talko_ai_polls p
      where p.id = talko_ai_poll_votes.poll_id
        and public.is_conversation_member(p.conversation_id, auth.uid())
    )
  );

drop policy if exists "Talko AI poll votes member update" on public.talko_ai_poll_votes;
create policy "Talko AI poll votes member update"
  on public.talko_ai_poll_votes for update
  to authenticated
  using (user_id = auth.uid() and not public.is_user_banned(auth.uid()))
  with check (user_id = auth.uid() and not public.is_user_banned(auth.uid()));

-- 12. STORAGE BUCKET: talko-ai-assets (AI avatar - PNG/JPG/WebP, max 2 MB)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'talko-ai-assets',
  'talko-ai-assets',
  true,
  2097152,
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
set
  public = true,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Talko AI assets public read" on storage.objects;
create policy "Talko AI assets public read"
  on storage.objects for select
  to public
  using (bucket_id = 'talko-ai-assets');

drop policy if exists "Talko AI assets founder insert" on storage.objects;
create policy "Talko AI assets founder insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'talko-ai-assets'
    and public.is_talko_ai_founder(auth.uid())
  );

drop policy if exists "Talko AI assets founder update" on storage.objects;
create policy "Talko AI assets founder update"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'talko-ai-assets'
    and public.is_talko_ai_founder(auth.uid())
  )
  with check (
    bucket_id = 'talko-ai-assets'
    and public.is_talko_ai_founder(auth.uid())
  );

drop policy if exists "Talko AI assets founder delete" on storage.objects;
create policy "Talko AI assets founder delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'talko-ai-assets'
    and public.is_talko_ai_founder(auth.uid())
  );

-- 13. REALTIME YAYINI (canlı avatar değişimi ve anket oyları)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'talko_ai_config'
    ) then
      alter publication supabase_realtime add table public.talko_ai_config;
    end if;

    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'talko_ai_poll_votes'
    ) then
      alter publication supabase_realtime add table public.talko_ai_poll_votes;
    end if;
  end if;
end $$;

notify pgrst, 'reload schema';
