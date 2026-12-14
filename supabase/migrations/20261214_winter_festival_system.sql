-- =====================================================================
-- Talko ❄️ Kar Festivali Etkinlik, Görev, Kar Puanı ve Kozmetik Sistemi
-- =====================================================================
-- Güvenlik ve Mimari İlkeler:
-- 1. Taslak (draft) etkinlikler, görevleri, ödülleri ve katılımcıları
--    Supabase RLS ve RPC katmanında normal kullanıcılardan tamamen gizlenir.
-- 2. Yalnızca doğrulanmış @talko (talko.helpdesk@outlook.com) resmî hesabı
--    etkinlik oluşturabilir, düzenleyebilir, başlatabilir ve sonlandırabilir.
-- 3. Etkinlik başlatma işlemi atomiktir: etkinliği aktifleştirir, uygun
--    kullanıcılara rastgele 3 benzersiz görev dağıtır ve @talko duyurusunu
--    aynı veritabanı işleminde oluşturur.
-- 4. Görev ilerlemeleri ve puanlar yalnızca gerçek uygulama olayları ve
--    sunucu tarafı tekilleştirme (dedupe_key) ile kaydedilir.
-- 5. Kazanılan kozmetikler kalıcıdır; kullanıcı profilindeki kozmetik
--    yuvaları tetikleyici ile korunur ve sahiplik doğrulaması olmadan yazılamaz.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. SOHBET KİŞİSELLEŞTİRME & PROFİL KOZMETİK ALANLARI
-- ---------------------------------------------------------------------
alter table public.conversation_participants
  add column if not exists chat_theme text not null default 'default';

alter table public.conversation_participants
  drop constraint if exists conversation_participants_chat_theme_check;

alter table public.conversation_participants
  add constraint conversation_participants_chat_theme_check
  check (
    chat_theme in (
      'default',
      'ice_blue',
      'pine_night',
      'aurora_violet',
      'frost_amber'
    )
  );

alter table public.profiles
  add column if not exists equipped_avatar_frame text;

alter table public.profiles
  add column if not exists equipped_profile_badge text;

alter table public.profiles
  add column if not exists equipped_avatar_effect text;

alter table public.profiles
  add column if not exists equipped_profile_theme text;

alter table public.profiles
  drop constraint if exists profiles_equipped_cosmetics_check;

alter table public.profiles
  add constraint profiles_equipped_cosmetics_check
  check (
    (equipped_avatar_frame is null or equipped_avatar_frame in ('snowy_frame'))
    and (equipped_profile_badge is null or equipped_profile_badge in ('snowman_badge'))
    and (equipped_avatar_effect is null or equipped_avatar_effect in ('ice_crystal_effect'))
    and (equipped_profile_theme is null or equipped_profile_theme in ('legendary_winter_profile'))
  );

-- Profil ayrıcalıklı kolon korumasını yeni kozmetik slotlarını da kapsayacak şekilde güncelle
create or replace function public.protect_profile_privileged_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if coalesce(current_setting('talko.privileged_profile_write', true), '') <> 'on' then
    if tg_op = 'INSERT' then
      if coalesce(new.role, 'user') <> 'user' then
        raise exception 'Rol bilgisi yalnızca sistem veya yönetici tarafından atanabilir.';
      end if;

      if coalesce(new.is_verified, false)
         or new.verified_at is not null
         or new.verified_by is not null then
        raise exception 'Doğrulama rozeti yalnızca yönetici tarafından verilebilir.';
      end if;

      if coalesce(new.is_official, false)
         or coalesce(new.account_type, 'standard') <> 'standard' then
        raise exception 'Resmî hesap yetkisi yalnızca sunucu tarafı doğrulama ile tanımlanabilir.';
      end if;

      if new.equipped_avatar_frame is not null
         or new.equipped_profile_badge is not null
         or new.equipped_avatar_effect is not null
         or new.equipped_profile_theme is not null then
        raise exception 'Kozmetik ayarları yalnızca sunucu doğrulaması ile atanabilir.';
      end if;

      if lower(coalesce(new.username, '')) = 'talko' then
        raise exception 'Bu kullanıcı adı resmî hesap için ayrılmıştır.';
      end if;
    else
      if new.role is distinct from old.role then
        raise exception 'Rol bilgisi yalnızca yönetici tarafından değiştirilebilir.';
      end if;

      if new.is_verified is distinct from old.is_verified
         or new.verified_at is distinct from old.verified_at
         or new.verified_by is distinct from old.verified_by then
        raise exception 'Doğrulama rozeti yalnızca yönetici tarafından yönetilebilir.';
      end if;

      if new.is_official is distinct from old.is_official
         or new.account_type is distinct from old.account_type then
        raise exception 'Resmî hesap durumu kullanıcı tarafından değiştirilemez.';
      end if;

      if new.equipped_avatar_frame is distinct from old.equipped_avatar_frame
         or new.equipped_profile_badge is distinct from old.equipped_profile_badge
         or new.equipped_avatar_effect is distinct from old.equipped_avatar_effect
         or new.equipped_profile_theme is distinct from old.equipped_profile_theme then
        raise exception 'Kozmetik ayarları yalnızca sahiplik doğrulaması ile güncellenebilir.';
      end if;

      if lower(coalesce(new.username, '')) = 'talko'
         and not coalesce(old.is_official, false) then
        raise exception 'Bu kullanıcı adı resmî hesap için ayrılmıştır.';
      end if;

      if coalesce(old.is_official, false)
         and lower(coalesce(new.username, '')) <> 'talko' then
        raise exception 'Resmî hesabın kullanıcı adı değiştirilemez.';
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_profile_privileged_columns on public.profiles;
create trigger trg_protect_profile_privileged_columns
before insert or update on public.profiles
for each row
execute function public.protect_profile_privileged_columns();

-- Dizin RPC'si kozmetik bilgilerini de döndürsün (DROP -> CREATE zorunlu: OUT satır tipi değişiyor)
drop function if exists public.list_directory_profiles();
create or replace function public.list_directory_profiles()
returns table (
  id uuid,
  username text,
  display_name text,
  about text,
  avatar_url text,
  role text,
  is_verified boolean,
  is_official boolean,
  account_type text,
  equipped_avatar_frame text,
  equipped_profile_badge text,
  equipped_avatar_effect text,
  equipped_profile_theme text,
  last_seen_at timestamptz,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user uuid;
begin
  v_user := auth.uid();
  if v_user is null or public.is_user_banned(v_user) then
    return;
  end if;

  return query
  select
    p.id,
    p.username,
    p.display_name,
    p.about,
    p.avatar_url,
    p.role,
    p.is_verified,
    p.is_official,
    p.account_type,
    p.equipped_avatar_frame,
    p.equipped_profile_badge,
    p.equipped_avatar_effect,
    p.equipped_profile_theme,
    p.last_seen_at,
    p.created_at
  from public.profiles p
  where p.id <> v_user
    and not public.is_user_banned(p.id)
  order by p.is_official desc, p.display_name asc
  limit 100;
end;
$$;

revoke all on function public.list_directory_profiles() from public;
grant execute on function public.list_directory_profiles() to authenticated;

-- ---------------------------------------------------------------------
-- 2. KAR FESTİVALİ VERİTABANI TABLOLARI
-- ---------------------------------------------------------------------
create table if not exists public.winter_festival_events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 2 and 80),
  description text not null default '' check (char_length(description) <= 1000),
  status text not null default 'draft' check (status in ('draft', 'active', 'ended')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  created_by uuid not null references public.profiles (id) on delete cascade,
  announcement_id uuid references public.official_announcements (id) on delete set null,
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint winter_festival_events_date_order check (ends_at > starts_at)
);

-- Aynı anda yalnızca bir adet aktif festival bulunabilir
create unique index if not exists idx_winter_festival_single_active
  on public.winter_festival_events ((1))
  where status = 'active';

create index if not exists idx_winter_festival_events_status
  on public.winter_festival_events (status, created_at desc);

create table if not exists public.winter_festival_missions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.winter_festival_events (id) on delete cascade,
  mission_key text not null check (
    mission_key in (
      'send_dm_message',
      'send_group_message',
      'personalize_chat',
      'profile_personalization',
      'friend_conversation'
    )
  ),
  title text not null check (char_length(trim(title)) between 3 and 120),
  description text not null default '' check (char_length(description) <= 300),
  points integer not null check (points > 0 and points <= 5000),
  target_count integer not null default 1 check (target_count >= 1 and target_count <= 20),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_winter_festival_missions_event
  on public.winter_festival_missions (event_id, is_active, sort_order);

create table if not exists public.winter_festival_rewards (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.winter_festival_events (id) on delete cascade,
  cosmetic_code text not null check (
    cosmetic_code in (
      'snowy_frame',
      'snowman_badge',
      'ice_crystal_effect',
      'legendary_winter_profile'
    )
  ),
  cosmetic_slot text not null check (
    cosmetic_slot in (
      'avatar_frame',
      'profile_badge',
      'avatar_effect',
      'profile_theme'
    )
  ),
  title text not null check (char_length(trim(title)) between 2 and 80),
  description text not null default '' check (char_length(description) <= 300),
  points_required integer not null check (points_required > 0 and points_required <= 50000),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (event_id, cosmetic_code)
);

create index if not exists idx_winter_festival_rewards_event
  on public.winter_festival_rewards (event_id, points_required asc, sort_order asc);

create table if not exists public.winter_festival_participants (
  event_id uuid not null references public.winter_festival_events (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  total_points integer not null default 0 check (total_points >= 0),
  missions_assigned_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

create index if not exists idx_winter_festival_participants_user
  on public.winter_festival_participants (user_id, event_id);

create table if not exists public.winter_festival_user_missions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.winter_festival_events (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  mission_id uuid not null references public.winter_festival_missions (id) on delete cascade,
  progress_count integer not null default 0 check (progress_count >= 0),
  target_count integer not null check (target_count >= 1),
  points_reward integer not null check (points_reward > 0),
  is_completed boolean not null default false,
  completed_at timestamptz,
  points_awarded boolean not null default false,
  assigned_at timestamptz not null default now(),
  unique (event_id, user_id, mission_id)
);

create index if not exists idx_winter_festival_user_missions_lookup
  on public.winter_festival_user_missions (event_id, user_id, assigned_at);

create table if not exists public.winter_festival_action_ledger (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.winter_festival_events (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  mission_id uuid not null references public.winter_festival_missions (id) on delete cascade,
  dedupe_key text not null,
  created_at timestamptz not null default now(),
  unique (event_id, user_id, mission_id, dedupe_key)
);

create table if not exists public.winter_festival_reward_claims (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.winter_festival_events (id) on delete cascade,
  reward_id uuid not null references public.winter_festival_rewards (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  cosmetic_code text not null,
  points_at_claim integer not null,
  claimed_at timestamptz not null default now(),
  unique (event_id, user_id, reward_id)
);

create index if not exists idx_winter_festival_reward_claims_user
  on public.winter_festival_reward_claims (event_id, user_id);

create table if not exists public.user_winter_cosmetics (
  user_id uuid not null references public.profiles (id) on delete cascade,
  cosmetic_code text not null check (
    cosmetic_code in (
      'snowy_frame',
      'snowman_badge',
      'ice_crystal_effect',
      'legendary_winter_profile'
    )
  ),
  cosmetic_slot text not null check (
    cosmetic_slot in (
      'avatar_frame',
      'profile_badge',
      'avatar_effect',
      'profile_theme'
    )
  ),
  source_event_id uuid references public.winter_festival_events (id) on delete set null,
  unlocked_at timestamptz not null default now(),
  primary key (user_id, cosmetic_code)
);

-- Duyurular ve mesajlar tablosunda Kar Festivali bağlantısı
alter table public.official_announcements
  add column if not exists festival_event_id uuid references public.winter_festival_events (id) on delete set null;

alter table public.messages
  add column if not exists festival_event_id uuid references public.winter_festival_events (id) on delete set null;

create index if not exists idx_messages_festival_event_id
  on public.messages (festival_event_id)
  where festival_event_id is not null;

-- Normal kullanıcılar doğrudan sahte festival duyurusu gönderemesin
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
  and gift_delivery_id is null
  and reward_share_id is null
  and festival_event_id is null
  and edited_at is null
  and deleted_at is null
  and deleted_by is null
);

-- ---------------------------------------------------------------------
-- 3. SIKI RLS POLİTİKALARI (TASLAK GİZLİLİĞİ VE KULLANICI İZOLASYONU)
-- ---------------------------------------------------------------------
alter table public.winter_festival_events enable row level security;
alter table public.winter_festival_missions enable row level security;
alter table public.winter_festival_rewards enable row level security;
alter table public.winter_festival_participants enable row level security;
alter table public.winter_festival_user_missions enable row level security;
alter table public.winter_festival_action_ledger enable row level security;
alter table public.winter_festival_reward_claims enable row level security;
alter table public.user_winter_cosmetics enable row level security;

revoke all on public.winter_festival_events from anon, authenticated, public;
revoke all on public.winter_festival_missions from anon, authenticated, public;
revoke all on public.winter_festival_rewards from anon, authenticated, public;
revoke all on public.winter_festival_participants from anon, authenticated, public;
revoke all on public.winter_festival_user_missions from anon, authenticated, public;
revoke all on public.winter_festival_action_ledger from anon, authenticated, public;
revoke all on public.winter_festival_reward_claims from anon, authenticated, public;
revoke all on public.user_winter_cosmetics from anon, authenticated, public;

grant select on public.winter_festival_events to authenticated;
grant select on public.winter_festival_missions to authenticated;
grant select on public.winter_festival_rewards to authenticated;
grant select on public.winter_festival_participants to authenticated;
grant select on public.winter_festival_user_missions to authenticated;
grant select on public.winter_festival_reward_claims to authenticated;
grant select on public.user_winter_cosmetics to authenticated;

drop policy if exists "Festival events non-draft select" on public.winter_festival_events;
create policy "Festival events non-draft select"
on public.winter_festival_events
for select
to authenticated
using (
  public.is_verified_official_caller(auth.uid())
  or (
    status in ('active', 'ended')
    and not public.is_user_banned(auth.uid())
  )
);

drop policy if exists "Festival missions non-draft select" on public.winter_festival_missions;
create policy "Festival missions non-draft select"
on public.winter_festival_missions
for select
to authenticated
using (
  public.is_verified_official_caller(auth.uid())
  or (
    not public.is_user_banned(auth.uid())
    and exists (
      select 1
      from public.winter_festival_events e
      where e.id = event_id
        and e.status in ('active', 'ended')
    )
  )
);

drop policy if exists "Festival rewards non-draft select" on public.winter_festival_rewards;
create policy "Festival rewards non-draft select"
on public.winter_festival_rewards
for select
to authenticated
using (
  public.is_verified_official_caller(auth.uid())
  or (
    not public.is_user_banned(auth.uid())
    and exists (
      select 1
      from public.winter_festival_events e
      where e.id = event_id
        and e.status in ('active', 'ended')
    )
  )
);

drop policy if exists "Festival participants read own or official" on public.winter_festival_participants;
create policy "Festival participants read own or official"
on public.winter_festival_participants
for select
to authenticated
using (
  public.is_verified_official_caller(auth.uid())
  or (
    user_id = auth.uid()
    and not public.is_user_banned(auth.uid())
    and exists (
      select 1
      from public.winter_festival_events e
      where e.id = event_id
        and e.status in ('active', 'ended')
    )
  )
);

drop policy if exists "Festival user missions read own or official" on public.winter_festival_user_missions;
create policy "Festival user missions read own or official"
on public.winter_festival_user_missions
for select
to authenticated
using (
  public.is_verified_official_caller(auth.uid())
  or (
    user_id = auth.uid()
    and not public.is_user_banned(auth.uid())
    and exists (
      select 1
      from public.winter_festival_events e
      where e.id = event_id
        and e.status in ('active', 'ended')
    )
  )
);

drop policy if exists "Festival reward claims read own or official" on public.winter_festival_reward_claims;
create policy "Festival reward claims read own or official"
on public.winter_festival_reward_claims
for select
to authenticated
using (
  public.is_verified_official_caller(auth.uid())
  or (
    user_id = auth.uid()
    and not public.is_user_banned(auth.uid())
    and exists (
      select 1
      from public.winter_festival_events e
      where e.id = event_id
        and e.status in ('active', 'ended')
    )
  )
);

drop policy if exists "Own winter cosmetics select" on public.user_winter_cosmetics;
create policy "Own winter cosmetics select"
on public.user_winter_cosmetics
for select
to authenticated
using (
  (user_id = auth.uid() or public.is_verified_official_caller(auth.uid()))
  and not public.is_user_banned(auth.uid())
);

-- ---------------------------------------------------------------------
-- 4. İÇ YARDIMCI FONKSİYONLAR: RASTGELE GÖREV DAĞITIMI VE İLERLEME
-- ---------------------------------------------------------------------
create or replace function public.internal_assign_winter_festival_missions(
  p_event_id uuid,
  p_user_id uuid
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event public.winter_festival_events;
  v_existing_count integer := 0;
  v_needed integer := 0;
  v_inserted integer := 0;
begin
  if p_event_id is null or p_user_id is null then
    return 0;
  end if;

  select *
  into v_event
  from public.winter_festival_events e
  where e.id = p_event_id;

  if v_event.id is null or v_event.status <> 'active' then
    return 0;
  end if;

  if public.is_official_account(p_user_id) or public.is_user_banned(p_user_id) then
    return 0;
  end if;

  insert into public.winter_festival_participants (event_id, user_id)
  values (p_event_id, p_user_id)
  on conflict (event_id, user_id) do nothing;

  select count(*)::integer
  into v_existing_count
  from public.winter_festival_user_missions um
  where um.event_id = p_event_id
    and um.user_id = p_user_id;

  v_needed := greatest(0, 3 - coalesce(v_existing_count, 0));
  if v_needed = 0 then
    return 0;
  end if;

  insert into public.winter_festival_user_missions (
    event_id,
    user_id,
    mission_id,
    progress_count,
    target_count,
    points_reward
  )
  select
    p_event_id,
    p_user_id,
    m.id,
    0,
    m.target_count,
    m.points
  from public.winter_festival_missions m
  where m.event_id = p_event_id
    and m.is_active = true
    and not exists (
      select 1
      from public.winter_festival_user_missions um2
      where um2.event_id = p_event_id
        and um2.user_id = p_user_id
        and um2.mission_id = m.id
    )
  order by random()
  limit v_needed
  on conflict (event_id, user_id, mission_id) do nothing;

  get diagnostics v_inserted = row_count;
  return coalesce(v_inserted, 0);
end;
$$;

revoke all on function public.internal_assign_winter_festival_missions(uuid, uuid) from public, anon, authenticated;

create or replace function public.internal_record_winter_festival_progress(
  p_user_id uuid,
  p_mission_key text,
  p_dedupe_key text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event public.winter_festival_events;
  v_um record;
  v_ledger_id uuid;
  v_next_progress integer;
begin
  if p_user_id is null
     or nullif(trim(coalesce(p_mission_key, '')), '') is null
     or nullif(trim(coalesce(p_dedupe_key, '')), '') is null then
    return;
  end if;

  if public.is_official_account(p_user_id) or public.is_user_banned(p_user_id) then
    return;
  end if;

  select *
  into v_event
  from public.winter_festival_events e
  where e.status = 'active'
    and now() >= e.starts_at
    and now() <= e.ends_at
  limit 1;

  if v_event.id is null then
    return;
  end if;

  perform public.internal_assign_winter_festival_missions(v_event.id, p_user_id);

  for v_um in
    select
      um.id,
      um.mission_id,
      um.progress_count,
      um.target_count,
      um.points_reward,
      um.is_completed,
      um.points_awarded
    from public.winter_festival_user_missions um
    join public.winter_festival_missions m
      on m.id = um.mission_id
    where um.event_id = v_event.id
      and um.user_id = p_user_id
      and m.mission_key = p_mission_key
      and um.is_completed = false
    for update of um
  loop
    v_ledger_id := null;
    insert into public.winter_festival_action_ledger (
      event_id,
      user_id,
      mission_id,
      dedupe_key
    )
    values (
      v_event.id,
      p_user_id,
      v_um.mission_id,
      p_dedupe_key
    )
    on conflict (event_id, user_id, mission_id, dedupe_key) do nothing
    returning id into v_ledger_id;

    if v_ledger_id is null then
      continue;
    end if;

    v_next_progress := least(v_um.target_count, v_um.progress_count + 1);

    if v_next_progress >= v_um.target_count then
      update public.winter_festival_user_missions
      set
        progress_count = v_next_progress,
        is_completed = true,
        completed_at = coalesce(completed_at, now()),
        points_awarded = true
      where id = v_um.id
        and is_completed = false;

      if found and not v_um.points_awarded then
        update public.winter_festival_participants
        set
          total_points = total_points + v_um.points_reward,
          updated_at = now()
        where event_id = v_event.id
          and user_id = p_user_id;
      end if;
    else
      update public.winter_festival_user_missions
      set progress_count = v_next_progress
      where id = v_um.id;
    end if;
  end loop;
end;
$$;

revoke all on function public.internal_record_winter_festival_progress(uuid, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 5. GERÇEK UYGULAMA OLAYLARI İÇİN TETİKLEYİCİLER
-- ---------------------------------------------------------------------
create or replace function public.trg_fn_winter_festival_on_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_group boolean;
  v_other_user_id uuid;
  v_day_key text;
begin
  if new.deleted_at is not null
     or coalesce(new.is_announcement, false)
     or new.gift_delivery_id is not null
     or new.reward_share_id is not null
     or new.festival_event_id is not null then
    return new;
  end if;

  if new.message_type = 'text' and char_length(trim(coalesce(new.body, ''))) < 1 then
    return new;
  end if;

  if public.is_official_account(new.sender_id) or public.is_user_banned(new.sender_id) then
    return new;
  end if;

  select c.is_group
  into v_is_group
  from public.conversations c
  where c.id = new.conversation_id;

  if v_is_group is null then
    return new;
  end if;

  v_day_key := to_char(coalesce(new.created_at, now()) at time zone 'UTC', 'YYYY-MM-DD');

  if v_is_group then
    perform public.internal_record_winter_festival_progress(
      new.sender_id,
      'send_group_message',
      'group:' || new.conversation_id::text || ':' || v_day_key
    );
    return new;
  end if;

  select cp.user_id
  into v_other_user_id
  from public.conversation_participants cp
  where cp.conversation_id = new.conversation_id
    and cp.user_id <> new.sender_id
  limit 1;

  if v_other_user_id is null
     or public.is_official_account(v_other_user_id)
     or public.is_user_banned(v_other_user_id) then
    return new;
  end if;

  -- Arkadaşa normal DM mesajı (aynı gün aynı kişiye spam ile tekrar puan alınmaz)
  perform public.internal_record_winter_festival_progress(
    new.sender_id,
    'send_dm_message',
    'dm:' || v_other_user_id::text || ':' || v_day_key
  );

  -- Karşılıklı normal sohbet (her iki tarafın da sohbete en az bir gerçek mesaj göndermiş olması gerekir)
  if exists (
    select 1
    from public.messages m2
    where m2.conversation_id = new.conversation_id
      and m2.sender_id = v_other_user_id
      and m2.deleted_at is null
      and coalesce(m2.is_announcement, false) = false
      and m2.gift_delivery_id is null
      and m2.reward_share_id is null
  ) then
    perform public.internal_record_winter_festival_progress(
      new.sender_id,
      'friend_conversation',
      'conv:' || new.conversation_id::text || ':' || v_day_key
    );
    perform public.internal_record_winter_festival_progress(
      v_other_user_id,
      'friend_conversation',
      'conv:' || new.conversation_id::text || ':' || v_day_key
    );
  end if;

  return new;
end;
$$;

drop trigger if exists trg_winter_festival_on_message on public.messages;
create trigger trg_winter_festival_on_message
after insert on public.messages
for each row
execute function public.trg_fn_winter_festival_on_message();

create or replace function public.trg_fn_winter_festival_on_profile_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_day_key text;
begin
  if public.is_official_account(new.id) or public.is_user_banned(new.id) then
    return new;
  end if;

  v_day_key := to_char(now() at time zone 'UTC', 'YYYY-MM-DD');

  if new.display_name is distinct from old.display_name then
    perform public.internal_record_winter_festival_progress(
      new.id,
      'profile_personalization',
      'profile:display_name:' || v_day_key
    );
  end if;

  if new.about is distinct from old.about then
    perform public.internal_record_winter_festival_progress(
      new.id,
      'profile_personalization',
      'profile:about:' || v_day_key
    );
  end if;

  if new.avatar_url is distinct from old.avatar_url then
    perform public.internal_record_winter_festival_progress(
      new.id,
      'profile_personalization',
      'profile:avatar:' || v_day_key
    );
  end if;

  if new.equipped_avatar_frame is distinct from old.equipped_avatar_frame
     or new.equipped_profile_badge is distinct from old.equipped_profile_badge
     or new.equipped_avatar_effect is distinct from old.equipped_avatar_effect
     or new.equipped_profile_theme is distinct from old.equipped_profile_theme then
    perform public.internal_record_winter_festival_progress(
      new.id,
      'profile_personalization',
      'profile:cosmetic:' || v_day_key
    );
  end if;

  return new;
end;
$$;

drop trigger if exists trg_winter_festival_on_profile_update on public.profiles;
create trigger trg_winter_festival_on_profile_update
after update on public.profiles
for each row
execute function public.trg_fn_winter_festival_on_profile_update();

-- ---------------------------------------------------------------------
-- 6. SOHBET TEMASI & PROFİL AYARI RPC'LERİ
-- ---------------------------------------------------------------------
drop function if exists public.get_my_conversation_themes();
create or replace function public.get_my_conversation_themes()
returns table (
  conversation_id uuid,
  chat_theme text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    cp.conversation_id,
    cp.chat_theme
  from public.conversation_participants cp
  where cp.user_id = auth.uid()
    and not public.is_user_banned(auth.uid());
$$;

revoke all on function public.get_my_conversation_themes() from public;
grant execute on function public.get_my_conversation_themes() to authenticated;

drop function if exists public.set_conversation_chat_theme(uuid, text);
create or replace function public.set_conversation_chat_theme(
  p_conversation_id uuid,
  p_chat_theme text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_clean_theme text;
  v_prev_theme text;
  v_day_key text;
begin
  v_user := auth.uid();
  if v_user is null or public.is_user_banned(v_user) then
    raise exception 'Bu işlem için yetkiniz yok.';
  end if;

  if p_conversation_id is null or not public.is_conversation_member(p_conversation_id, v_user) then
    raise exception 'Bu sohbete erişim yetkiniz yok.';
  end if;

  v_clean_theme := trim(coalesce(p_chat_theme, 'default'));
  if v_clean_theme not in ('default', 'ice_blue', 'pine_night', 'aurora_violet', 'frost_amber') then
    raise exception 'Geçersiz sohbet teması seçimi.';
  end if;

  select cp.chat_theme
  into v_prev_theme
  from public.conversation_participants cp
  where cp.conversation_id = p_conversation_id
    and cp.user_id = v_user
  for update;

  if v_prev_theme is null then
    raise exception 'Sohbet üyeliği bulunamadı.';
  end if;

  if v_prev_theme <> v_clean_theme then
    update public.conversation_participants
    set chat_theme = v_clean_theme
    where conversation_id = p_conversation_id
      and user_id = v_user;

    v_day_key := to_char(now() at time zone 'UTC', 'YYYY-MM-DD');
    perform public.internal_record_winter_festival_progress(
      v_user,
      'personalize_chat',
      'chat_theme:' || p_conversation_id::text || ':' || v_day_key
    );
  end if;

  return v_clean_theme;
end;
$$;

revoke all on function public.set_conversation_chat_theme(uuid, text) from public;
grant execute on function public.set_conversation_chat_theme(uuid, text) to authenticated;

drop function if exists public.record_profile_preference_personalization(text);
create or replace function public.record_profile_preference_personalization(
  p_setting_key text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_clean_key text;
  v_day_key text;
begin
  v_user := auth.uid();
  if v_user is null or public.is_user_banned(v_user) or public.is_official_account(v_user) then
    return;
  end if;

  v_clean_key := trim(coalesce(p_setting_key, ''));
  if v_clean_key not in ('theme_mode', 'sent_sound', 'received_sound') then
    raise exception 'Geçersiz profil ayarı anahtarı.';
  end if;

  v_day_key := to_char(now() at time zone 'UTC', 'YYYY-MM-DD');
  perform public.internal_record_winter_festival_progress(
    v_user,
    'profile_personalization',
    'pref:' || v_clean_key || ':' || v_day_key
  );
end;
$$;

revoke all on function public.record_profile_preference_personalization(text) from public;
grant execute on function public.record_profile_preference_personalization(text) to authenticated;

-- ---------------------------------------------------------------------
-- 7. RESMÎ DUYURU PARÇA GÖNDERİMİNİ FESTİVAL BAĞLANTISIYLA GÜNCELLE
-- ---------------------------------------------------------------------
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
        announcement_id,
        festival_event_id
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
        v_ann.id,
        v_ann.festival_event_id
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

-- ---------------------------------------------------------------------
-- 8. RESMÎ @talko KAR FESTİVALİ YÖNETİM RPC'LERİ
-- ---------------------------------------------------------------------
drop function if exists public.official_get_winter_festival_dashboard();
create or replace function public.official_get_winter_festival_dashboard()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_caller uuid;
  v_events jsonb;
begin
  v_caller := auth.uid();
  if not public.is_verified_official_caller(v_caller) then
    raise exception 'Kar Festivali yönetimi yalnızca doğrulanmış @talko resmî hesabına aittir.';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', e.id,
        'title', e.title,
        'description', e.description,
        'status', e.status,
        'starts_at', e.starts_at,
        'ends_at', e.ends_at,
        'started_at', e.started_at,
        'ended_at', e.ended_at,
        'announcement_id', e.announcement_id,
        'created_at', e.created_at,
        'updated_at', e.updated_at,
        'stats', jsonb_build_object(
          'participant_count', (
            select count(*)::integer
            from public.winter_festival_participants p
            where p.event_id = e.id
          ),
          'assigned_missions_count', (
            select count(*)::integer
            from public.winter_festival_user_missions um
            where um.event_id = e.id
          ),
          'completed_missions_count', (
            select count(*)::integer
            from public.winter_festival_user_missions um
            where um.event_id = e.id
              and um.is_completed = true
          ),
          'total_points_awarded', (
            select coalesce(sum(p.total_points), 0)::integer
            from public.winter_festival_participants p
            where p.event_id = e.id
          ),
          'total_claims_count', (
            select count(*)::integer
            from public.winter_festival_reward_claims rc
            where rc.event_id = e.id
          )
        ),
        'missions', coalesce((
          select jsonb_agg(
            jsonb_build_object(
              'id', m.id,
              'event_id', m.event_id,
              'mission_key', m.mission_key,
              'title', m.title,
              'description', m.description,
              'points', m.points,
              'target_count', m.target_count,
              'is_active', m.is_active,
              'sort_order', m.sort_order,
              'assigned_count', (
                select count(*)::integer
                from public.winter_festival_user_missions um
                where um.mission_id = m.id
              ),
              'completed_count', (
                select count(*)::integer
                from public.winter_festival_user_missions um
                where um.mission_id = m.id
                  and um.is_completed = true
              )
            )
            order by m.sort_order asc, m.created_at asc
          )
          from public.winter_festival_missions m
          where m.event_id = e.id
        ), '[]'::jsonb),
        'rewards', coalesce((
          select jsonb_agg(
            jsonb_build_object(
              'id', r.id,
              'event_id', r.event_id,
              'cosmetic_code', r.cosmetic_code,
              'cosmetic_slot', r.cosmetic_slot,
              'title', r.title,
              'description', r.description,
              'points_required', r.points_required,
              'sort_order', r.sort_order,
              'claims_count', (
                select count(*)::integer
                from public.winter_festival_reward_claims rc
                where rc.reward_id = r.id
              )
            )
            order by r.points_required asc, r.sort_order asc
          )
          from public.winter_festival_rewards r
          where r.event_id = e.id
        ), '[]'::jsonb)
      )
      order by
        case e.status when 'active' then 0 when 'draft' then 1 else 2 end asc,
        e.created_at desc
    ),
    '[]'::jsonb
  )
  into v_events
  from public.winter_festival_events e;

  return jsonb_build_object('events', v_events);
end;
$$;

revoke all on function public.official_get_winter_festival_dashboard() from public;
grant execute on function public.official_get_winter_festival_dashboard() to authenticated;

drop function if exists public.official_upsert_winter_festival_event(uuid, text, text, timestamptz, timestamptz);
create or replace function public.official_upsert_winter_festival_event(
  p_event_id uuid default null,
  p_title text default 'Talko Kar Festivali',
  p_description text default '',
  p_starts_at timestamptz default now(),
  p_ends_at timestamptz default (now() + interval '14 days')
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid;
  v_title text;
  v_desc text;
  v_event public.winter_festival_events;
  v_new_id uuid;
begin
  v_caller := auth.uid();
  if not public.is_verified_official_caller(v_caller) then
    raise exception 'Etkinlik oluşturma veya düzenleme yetkisi yalnızca doğrulanmış @talko hesabına aittir.';
  end if;

  v_title := trim(coalesce(p_title, ''));
  if char_length(v_title) < 2 or char_length(v_title) > 80 then
    raise exception 'Etkinlik adı 2 ile 80 karakter arasında olmalıdır.';
  end if;

  v_desc := trim(coalesce(p_description, ''));
  if char_length(v_desc) > 1000 then
    raise exception 'Etkinlik açıklaması en fazla 1000 karakter olabilir.';
  end if;

  if p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at then
    raise exception 'Bitiş tarihi başlangıç tarihinden sonra olmalıdır.';
  end if;

  if p_event_id is not null then
    select *
    into v_event
    from public.winter_festival_events e
    where e.id = p_event_id
    for update;

    if v_event.id is null then
      raise exception 'Etkinlik bulunamadı.';
    end if;

    if v_event.status = 'ended' then
      raise exception 'Tamamlanmış etkinlik düzenlenemez.';
    end if;

    update public.winter_festival_events
    set
      title = v_title,
      description = v_desc,
      starts_at = p_starts_at,
      ends_at = p_ends_at,
      updated_at = now()
    where id = v_event.id;

    return v_event.id;
  end if;

  insert into public.winter_festival_events (
    title,
    description,
    status,
    starts_at,
    ends_at,
    created_by
  )
  values (
    v_title,
    v_desc,
    'draft',
    p_starts_at,
    p_ends_at,
    v_caller
  )
  returning id into v_new_id;

  -- Varsayılan gerçek uygulama olaylarına bağlı görev havuzu
  insert into public.winter_festival_missions (
    event_id,
    mission_key,
    title,
    description,
    points,
    target_count,
    is_active,
    sort_order
  )
  values
    (v_new_id, 'send_dm_message', 'Arkadaşına Mesaj Gönder', 'Bir arkadaşına normal bir sohbet mesajı veya fotoğraf gönder.', 50, 1, true, 1),
    (v_new_id, 'send_group_message', 'Grup Sohbetine Katıl', 'Üyesi olduğun bir grup sohbetinde normal bir mesaj paylaş.', 75, 1, true, 2),
    (v_new_id, 'personalize_chat', 'Bir Sohbeti Kişiselleştir', 'Herhangi bir sohbetinin tema rengini kendi tarzına göre değiştir.', 75, 1, true, 3),
    (v_new_id, 'profile_personalization', 'Profilini Kişiselleştir', 'Profilinde isim, biyografi, fotoğraf, tema veya ses ayarını güncelle.', 50, 1, true, 4),
    (v_new_id, 'friend_conversation', 'Arkadaşınla Sohbet Et', 'Bir arkadaşınla karşılıklı gerçek bir sohbet mesajlaşması gerçekleştir.', 100, 1, true, 5);

  -- Varsayılan 4 ödül eşiği (resmî panelden değiştirilebilir)
  insert into public.winter_festival_rewards (
    event_id,
    cosmetic_code,
    cosmetic_slot,
    title,
    description,
    points_required,
    sort_order
  )
  values
    (v_new_id, 'snowy_frame', 'avatar_frame', 'Karlı Profil Çerçevesi', 'Profil fotoğrafının çevresinde buzlu kar temalı özel çerçeve.', 50, 1),
    (v_new_id, 'snowman_badge', 'profile_badge', 'Kardan Adam Rozeti', 'Profil kartında ve sohbetlerde görünen özel kardan adam rozeti.', 100, 2),
    (v_new_id, 'ice_crystal_effect', 'avatar_effect', 'Buz Kristali Avatar Efekti', 'Avatarının çevresinde parlayan mavi kristal ışık efekti.', 200, 3),
    (v_new_id, 'legendary_winter_profile', 'profile_theme', 'Efsanevi Kış Profili', 'Profil kapağında kuzey ışıkları ve özel kış temalı görünüm.', 350, 4);

  return v_new_id;
end;
$$;

revoke all on function public.official_upsert_winter_festival_event(uuid, text, text, timestamptz, timestamptz) from public;
grant execute on function public.official_upsert_winter_festival_event(uuid, text, text, timestamptz, timestamptz) to authenticated;

drop function if exists public.official_upsert_winter_festival_mission(uuid, uuid, text, text, text, integer, integer, boolean);
create or replace function public.official_upsert_winter_festival_mission(
  p_event_id uuid,
  p_mission_id uuid default null,
  p_mission_key text default 'send_dm_message',
  p_title text default '',
  p_description text default '',
  p_points integer default 50,
  p_target_count integer default 1,
  p_is_active boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid;
  v_event public.winter_festival_events;
  v_key text;
  v_title text;
  v_desc text;
  v_id uuid;
begin
  v_caller := auth.uid();
  if not public.is_verified_official_caller(v_caller) then
    raise exception 'Görev havuzu yalnızca doğrulanmış @talko resmî hesabı tarafından yönetilebilir.';
  end if;

  select *
  into v_event
  from public.winter_festival_events e
  where e.id = p_event_id
  for update;

  if v_event.id is null then
    raise exception 'Etkinlik bulunamadı.';
  end if;

  if v_event.status = 'ended' then
    raise exception 'Tamamlanmış etkinliğin görevleri değiştirilemez.';
  end if;

  v_key := trim(coalesce(p_mission_key, ''));
  if v_key not in ('send_dm_message', 'send_group_message', 'personalize_chat', 'profile_personalization', 'friend_conversation') then
    raise exception 'Geçersiz görev doğrulama türü.';
  end if;

  v_title := trim(coalesce(p_title, ''));
  if char_length(v_title) < 3 or char_length(v_title) > 120 then
    raise exception 'Görev başlığı 3 ile 120 karakter arasında olmalıdır.';
  end if;

  v_desc := trim(coalesce(p_description, ''));
  if char_length(v_desc) > 300 then
    raise exception 'Görev açıklaması en fazla 300 karakter olabilir.';
  end if;

  if coalesce(p_points, 0) < 1 or p_points > 5000 then
    raise exception 'Görev puanı 1 ile 5000 arasında olmalıdır.';
  end if;

  if coalesce(p_target_count, 0) < 1 or p_target_count > 20 then
    raise exception 'Hedef sayısı 1 ile 20 arasında olmalıdır.';
  end if;

  if p_mission_id is not null then
    update public.winter_festival_missions
    set
      mission_key = v_key,
      title = v_title,
      description = v_desc,
      points = p_points,
      target_count = p_target_count,
      is_active = coalesce(p_is_active, true),
      updated_at = now()
    where id = p_mission_id
      and event_id = p_event_id
    returning id into v_id;

    if v_id is null then
      raise exception 'Görev bulunamadı.';
    end if;
    return v_id;
  end if;

  insert into public.winter_festival_missions (
    event_id,
    mission_key,
    title,
    description,
    points,
    target_count,
    is_active,
    sort_order
  )
  values (
    p_event_id,
    v_key,
    v_title,
    v_desc,
    p_points,
    p_target_count,
    coalesce(p_is_active, true),
    coalesce((select max(sort_order) + 1 from public.winter_festival_missions where event_id = p_event_id), 1)
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.official_upsert_winter_festival_mission(uuid, uuid, text, text, text, integer, integer, boolean) from public;
grant execute on function public.official_upsert_winter_festival_mission(uuid, uuid, text, text, text, integer, integer, boolean) to authenticated;

drop function if exists public.official_delete_winter_festival_mission(uuid);
create or replace function public.official_delete_winter_festival_mission(
  p_mission_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid;
  v_mission public.winter_festival_missions;
  v_event public.winter_festival_events;
  v_remaining integer := 0;
begin
  v_caller := auth.uid();
  if not public.is_verified_official_caller(v_caller) then
    raise exception 'Görev silme yetkisi yalnızca doğrulanmış @talko hesabına aittir.';
  end if;

  select *
  into v_mission
  from public.winter_festival_missions m
  where m.id = p_mission_id
  for update;

  if v_mission.id is null then
    raise exception 'Görev bulunamadı.';
  end if;

  select *
  into v_event
  from public.winter_festival_events e
  where e.id = v_mission.event_id
  for update;

  if v_event.status = 'ended' then
    raise exception 'Tamamlanmış etkinlikte görev silinemez.';
  end if;

  select count(*)::integer
  into v_remaining
  from public.winter_festival_missions m
  where m.event_id = v_event.id
    and m.id <> v_mission.id
    and m.is_active = true;

  if v_event.status = 'active' and v_remaining < 3 then
    raise exception 'Aktif etkinlikte en az 3 aktif görev bulunmalıdır.';
  end if;

  if exists (
    select 1
    from public.winter_festival_user_missions um
    where um.mission_id = v_mission.id
  ) then
    update public.winter_festival_missions
    set is_active = false, updated_at = now()
    where id = v_mission.id;
  else
    delete from public.winter_festival_missions
    where id = v_mission.id;
  end if;
end;
$$;

revoke all on function public.official_delete_winter_festival_mission(uuid) from public;
grant execute on function public.official_delete_winter_festival_mission(uuid) to authenticated;

drop function if exists public.official_upsert_winter_festival_reward(uuid, text, text, integer);
create or replace function public.official_upsert_winter_festival_reward(
  p_reward_id uuid,
  p_title text,
  p_description text,
  p_points_required integer
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid;
  v_reward public.winter_festival_rewards;
  v_event public.winter_festival_events;
  v_title text;
  v_desc text;
begin
  v_caller := auth.uid();
  if not public.is_verified_official_caller(v_caller) then
    raise exception 'Ödül ayarları yalnızca doğrulanmış @talko resmî hesabı tarafından düzenlenebilir.';
  end if;

  select *
  into v_reward
  from public.winter_festival_rewards r
  where r.id = p_reward_id
  for update;

  if v_reward.id is null then
    raise exception 'Ödül kaydı bulunamadı.';
  end if;

  select *
  into v_event
  from public.winter_festival_events e
  where e.id = v_reward.event_id;

  if v_event.status = 'ended' then
    raise exception 'Tamamlanmış etkinliğin ödül eşikleri değiştirilemez.';
  end if;

  v_title := trim(coalesce(p_title, ''));
  if char_length(v_title) < 2 or char_length(v_title) > 80 then
    raise exception 'Ödül adı 2 ile 80 karakter arasında olmalıdır.';
  end if;

  v_desc := trim(coalesce(p_description, ''));
  if char_length(v_desc) > 300 then
    raise exception 'Ödül açıklaması en fazla 300 karakter olabilir.';
  end if;

  if coalesce(p_points_required, 0) < 1 or p_points_required > 50000 then
    raise exception 'Gerekli kar puanı 1 ile 50000 arasında olmalıdır.';
  end if;

  update public.winter_festival_rewards
  set
    title = v_title,
    description = v_desc,
    points_required = p_points_required,
    updated_at = now()
  where id = v_reward.id;

  return v_reward.id;
end;
$$;

revoke all on function public.official_upsert_winter_festival_reward(uuid, text, text, integer) from public;
grant execute on function public.official_upsert_winter_festival_reward(uuid, text, text, integer) to authenticated;

drop function if exists public.official_distribute_winter_festival_missions(uuid);
create or replace function public.official_distribute_winter_festival_missions(
  p_event_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid;
  v_event public.winter_festival_events;
  v_active_mission_count integer := 0;
  v_user_id uuid;
  v_assigned_users integer := 0;
  v_new_missions integer := 0;
  v_delta integer := 0;
begin
  v_caller := auth.uid();
  if not public.is_verified_official_caller(v_caller) then
    raise exception 'Görev dağıtımı yalnızca doğrulanmış @talko resmî hesabı tarafından yapılabilir.';
  end if;

  select *
  into v_event
  from public.winter_festival_events e
  where e.id = p_event_id
  for update;

  if v_event.id is null then
    raise exception 'Etkinlik bulunamadı.';
  end if;

  if v_event.status <> 'active' then
    raise exception 'Rastgele görev dağıtımı yalnızca başlatılmış (aktif) etkinlik için yapılabilir.';
  end if;

  select count(*)::integer
  into v_active_mission_count
  from public.winter_festival_missions m
  where m.event_id = v_event.id
    and m.is_active = true;

  if v_active_mission_count < 3 then
    raise exception 'Görev dağıtımı için havuzda en az 3 aktif görev olmalıdır.';
  end if;

  for v_user_id in
    select p.id
    from public.profiles p
    left join auth.users u on u.id = p.id
    where p.id <> v_caller
      and not coalesce(p.is_official, false)
      and coalesce(p.account_type, 'standard') <> 'official'
      and lower(coalesce(u.email, '')) <> 'talko.helpdesk@outlook.com'
      and not public.is_user_banned(p.id)
  loop
    v_delta := public.internal_assign_winter_festival_missions(v_event.id, v_user_id);
    if v_delta > 0 then
      v_assigned_users := v_assigned_users + 1;
      v_new_missions := v_new_missions + v_delta;
    end if;
  end loop;

  return jsonb_build_object(
    'event_id', v_event.id,
    'newly_assigned_users', v_assigned_users,
    'newly_assigned_missions', v_new_missions
  );
end;
$$;

revoke all on function public.official_distribute_winter_festival_missions(uuid) from public;
grant execute on function public.official_distribute_winter_festival_missions(uuid) to authenticated;

-- Atomik etkinlik başlatma: durumu active yapar, rastgele 3 görev dağıtır ve @talko duyurusunu aynı veritabanı işleminde (tek transaction) herkese teslim eder
drop function if exists public.official_launch_winter_festival(uuid, text, text);
create or replace function public.official_launch_winter_festival(
  p_event_id uuid,
  p_idempotency_key text,
  p_announcement_body text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid;
  v_event public.winter_festival_events;
  v_key text;
  v_body text;
  v_active_mission_count integer := 0;
  v_existing_ann public.official_announcements;
  v_remaining_ids uuid[];
  v_recipient_ids uuid[];
  v_ann_id uuid;
  v_user_id uuid;
  v_direct_key text;
  v_conv_id uuid;
  v_msg_id uuid;
  v_sent_count integer := 0;
  v_assigned_missions integer := 0;
begin
  v_caller := auth.uid();
  if not public.is_verified_official_caller(v_caller) then
    raise exception 'Etkinliği başlatma yetkisi yalnızca doğrulanmış @talko resmî hesabına aittir.';
  end if;

  v_key := trim(coalesce(p_idempotency_key, ''));
  if char_length(v_key) < 8 or char_length(v_key) > 128 then
    raise exception 'Geçersiz başlatma işlem anahtarı.';
  end if;

  select *
  into v_existing_ann
  from public.official_announcements a
  where a.idempotency_key = v_key;

  if v_existing_ann.id is not null then
    if v_existing_ann.sender_id <> v_caller then
      raise exception 'Bu duyuru işlem anahtarı başka bir hesaba ait.';
    end if;

    select coalesce(array_agg(r_id), array[]::uuid[])
    into v_remaining_ids
    from unnest(v_existing_ann.recipient_ids) as r_id
    where not exists (
      select 1
      from public.official_announcement_deliveries d
      where d.announcement_id = v_existing_ann.id
        and d.recipient_id = r_id
        and d.status = 'sent'
    );

    return jsonb_build_object(
      'event_id', coalesce(v_existing_ann.festival_event_id, p_event_id),
      'announcement_id', v_existing_ann.id,
      'already_existed', true,
      'already_completed', (v_existing_ann.status = 'completed' or coalesce(array_length(v_remaining_ids, 1), 0) = 0),
      'status', v_existing_ann.status,
      'total_recipients', v_existing_ann.total_recipients,
      'sent_count', v_existing_ann.sent_count,
      'failed_count', v_existing_ann.failed_count,
      'recipient_ids', to_jsonb(coalesce(v_remaining_ids, array[]::uuid[]))
    );
  end if;

  select *
  into v_event
  from public.winter_festival_events e
  where e.id = p_event_id
  for update;

  if v_event.id is null then
    raise exception 'Başlatılacak etkinlik bulunamadı.';
  end if;

  if v_event.status <> 'draft' then
    raise exception 'Yalnızca taslak durumundaki etkinlik başlatılabilir.';
  end if;

  if exists (
    select 1
    from public.winter_festival_events e2
    where e2.status = 'active'
      and e2.id <> v_event.id
  ) then
    raise exception 'Zaten devam eden bir Kar Festivali etkinliği var. Önce mevcut etkinliği bitirin.';
  end if;

  if v_event.ends_at <= now() then
    raise exception 'Etkinlik bitiş tarihi geçmişte olamaz. Lütfen bitiş tarihini güncelleyin.';
  end if;

  select count(*)::integer
  into v_active_mission_count
  from public.winter_festival_missions m
  where m.event_id = v_event.id
    and m.is_active = true;

  if v_active_mission_count < 3 then
    raise exception 'Etkinliği başlatmak için havuzda en az 3 aktif görev bulunmalıdır.';
  end if;

  v_body := trim(coalesce(p_announcement_body, ''));
  if char_length(v_body) < 1 or char_length(v_body) > 4000 then
    raise exception 'Resmî duyuru metni 1 ile 4000 karakter arasında olmalıdır.';
  end if;

  select coalesce(array_agg(p.id order by p.created_at asc, p.id asc), array[]::uuid[])
  into v_recipient_ids
  from public.profiles p
  left join auth.users u on u.id = p.id
  where p.id <> v_caller
    and not coalesce(p.is_official, false)
    and coalesce(p.account_type, 'standard') <> 'official'
    and lower(coalesce(u.email, '')) <> 'talko.helpdesk@outlook.com'
    and not public.is_user_banned(p.id);

  -- 1) Etkinliği aktifleştir (aynı transaction içinde)
  update public.winter_festival_events
  set
    status = 'active',
    starts_at = least(starts_at, now()),
    started_at = now(),
    updated_at = now()
  where id = v_event.id;

  -- 2) Uygun tüm kullanıcılara görev dağıt ve @talko duyurusunu atomik olarak teslim et
  if coalesce(array_length(v_recipient_ids, 1), 0) > 0 then
    insert into public.official_announcements (
      sender_id,
      idempotency_key,
      audience_mode,
      body,
      message_type,
      recipient_ids,
      total_recipients,
      status,
      festival_event_id
    )
    values (
      v_caller,
      v_key,
      'all',
      v_body,
      'text',
      v_recipient_ids,
      array_length(v_recipient_ids, 1),
      'sending',
      v_event.id
    )
    returning id into v_ann_id;

    update public.winter_festival_events
    set announcement_id = v_ann_id
    where id = v_event.id;

    foreach v_user_id in array v_recipient_ids loop
      v_assigned_missions := v_assigned_missions + public.internal_assign_winter_festival_missions(v_event.id, v_user_id);

      v_direct_key := least(v_caller::text, v_user_id::text)
        || ':' ||
        greatest(v_caller::text, v_user_id::text);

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
        (v_conv_id, v_user_id, '1970-01-01T00:00:00Z'::timestamptz, '1970-01-01T00:00:00Z'::timestamptz)
      on conflict (conversation_id, user_id) do nothing;

      insert into public.messages (
        conversation_id,
        sender_id,
        body,
        message_type,
        is_announcement,
        announcement_id,
        festival_event_id
      )
      values (
        v_conv_id,
        v_caller,
        v_body,
        'text',
        true,
        v_ann_id,
        v_event.id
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
        v_ann_id,
        v_user_id,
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

      v_sent_count := v_sent_count + 1;
    end loop;

    update public.official_announcements
    set
      sent_count = v_sent_count,
      failed_count = 0,
      status = 'completed',
      completed_at = now()
    where id = v_ann_id;
  end if;

  return jsonb_build_object(
    'event_id', v_event.id,
    'announcement_id', v_ann_id,
    'already_existed', false,
    'already_completed', true,
    'status', 'completed',
    'total_recipients', coalesce(array_length(v_recipient_ids, 1), 0),
    'sent_count', v_sent_count,
    'failed_count', 0,
    'assigned_missions_count', v_assigned_missions,
    'recipient_ids', '[]'::jsonb
  );
end;
$$;

revoke all on function public.official_launch_winter_festival(uuid, text, text) from public, anon;
grant execute on function public.official_launch_winter_festival(uuid, text, text) to authenticated;

drop function if exists public.official_end_winter_festival(uuid);
create or replace function public.official_end_winter_festival(
  p_event_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid;
  v_event public.winter_festival_events;
begin
  v_caller := auth.uid();
  if not public.is_verified_official_caller(v_caller) then
    raise exception 'Etkinliği sonlandırma yetkisi yalnızca doğrulanmış @talko resmî hesabına aittir.';
  end if;

  select *
  into v_event
  from public.winter_festival_events e
  where e.id = p_event_id
  for update;

  if v_event.id is null then
    raise exception 'Etkinlik bulunamadı.';
  end if;

  if v_event.status <> 'active' then
    raise exception 'Yalnızca aktif olan etkinlik sonlandırılabilir.';
  end if;

  update public.winter_festival_events
  set
    status = 'ended',
    ended_at = now(),
    updated_at = now()
  where id = v_event.id;
end;
$$;

revoke all on function public.official_end_winter_festival(uuid) from public;
grant execute on function public.official_end_winter_festival(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 9. KULLANICI KAR FESTİVALİ & KOZMETİK RPC'LERİ (TASLAK ASLA GÖRÜNMEZ)
-- ---------------------------------------------------------------------
drop function if exists public.get_my_winter_festival_state(uuid);
create or replace function public.get_my_winter_festival_state(
  p_event_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_event public.winter_festival_events;
  v_participant public.winter_festival_participants;
  v_missions jsonb;
  v_rewards jsonb;
  v_owned jsonb;
begin
  v_user := auth.uid();
  if v_user is null or public.is_user_banned(v_user) then
    return jsonb_build_object('event', null);
  end if;

  -- Taslak (draft) etkinlikler normal kullanıcılar için kesinlikle görünmez
  if p_event_id is not null then
    select *
    into v_event
    from public.winter_festival_events e
    where e.id = p_event_id
      and e.status in ('active', 'ended');
  else
    select *
    into v_event
    from public.winter_festival_events e
    where e.status = 'active'
    order by e.started_at desc nulls last, e.created_at desc
    limit 1;

    if v_event.id is null then
      select *
      into v_event
      from public.winter_festival_events e
      where e.status = 'ended'
      order by e.ended_at desc nulls last, e.created_at desc
      limit 1;
    end if;
  end if;

  if v_event.id is null then
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'cosmetic_code', c.cosmetic_code,
          'cosmetic_slot', c.cosmetic_slot,
          'unlocked_at', c.unlocked_at
        )
        order by c.unlocked_at asc
      ),
      '[]'::jsonb
    )
    into v_owned
    from public.user_winter_cosmetics c
    where c.user_id = v_user;

    return jsonb_build_object(
      'event', null,
      'owned_cosmetics', v_owned
    );
  end if;

  -- Etkinlik aktifse kullanıcıya henüz atanmamışsa 3 benzersiz görev ata
  if v_event.status = 'active'
     and now() <= v_event.ends_at
     and not public.is_official_account(v_user) then
    perform public.internal_assign_winter_festival_missions(v_event.id, v_user);
  end if;

  select *
  into v_participant
  from public.winter_festival_participants p
  where p.event_id = v_event.id
    and p.user_id = v_user;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', um.id,
        'mission_id', um.mission_id,
        'mission_key', m.mission_key,
        'title', m.title,
        'description', m.description,
        'progress_count', um.progress_count,
        'target_count', um.target_count,
        'points_reward', um.points_reward,
        'is_completed', um.is_completed,
        'completed_at', um.completed_at,
        'assigned_at', um.assigned_at
      )
      order by um.assigned_at asc, um.id asc
    ),
    '[]'::jsonb
  )
  into v_missions
  from public.winter_festival_user_missions um
  join public.winter_festival_missions m
    on m.id = um.mission_id
  where um.event_id = v_event.id
    and um.user_id = v_user;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'cosmetic_code', r.cosmetic_code,
        'cosmetic_slot', r.cosmetic_slot,
        'title', r.title,
        'description', r.description,
        'points_required', r.points_required,
        'sort_order', r.sort_order,
        'is_claimed', exists (
          select 1
          from public.winter_festival_reward_claims rc
          where rc.event_id = v_event.id
            and rc.reward_id = r.id
            and rc.user_id = v_user
        ),
        'claimed_at', (
          select rc.claimed_at
          from public.winter_festival_reward_claims rc
          where rc.event_id = v_event.id
            and rc.reward_id = r.id
            and rc.user_id = v_user
          limit 1
        ),
        'is_owned', exists (
          select 1
          from public.user_winter_cosmetics c
          where c.user_id = v_user
            and c.cosmetic_code = r.cosmetic_code
        )
      )
      order by r.points_required asc, r.sort_order asc
    ),
    '[]'::jsonb
  )
  into v_rewards
  from public.winter_festival_rewards r
  where r.event_id = v_event.id;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'cosmetic_code', c.cosmetic_code,
        'cosmetic_slot', c.cosmetic_slot,
        'unlocked_at', c.unlocked_at
      )
      order by c.unlocked_at asc
    ),
    '[]'::jsonb
  )
  into v_owned
  from public.user_winter_cosmetics c
  where c.user_id = v_user;

  return jsonb_build_object(
    'event', jsonb_build_object(
      'id', v_event.id,
      'title', v_event.title,
      'description', v_event.description,
      'status', case
        when v_event.status = 'active' and now() > v_event.ends_at then 'ended'
        else v_event.status
      end,
      'starts_at', v_event.starts_at,
      'ends_at', v_event.ends_at,
      'started_at', v_event.started_at,
      'ended_at', v_event.ended_at
    ),
    'total_points', coalesce(v_participant.total_points, 0),
    'missions', v_missions,
    'rewards', v_rewards,
    'owned_cosmetics', v_owned
  );
end;
$$;

revoke all on function public.get_my_winter_festival_state(uuid) from public;
grant execute on function public.get_my_winter_festival_state(uuid) to authenticated;

drop function if exists public.claim_winter_festival_reward(uuid, uuid);
create or replace function public.claim_winter_festival_reward(
  p_event_id uuid,
  p_reward_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_event public.winter_festival_events;
  v_reward public.winter_festival_rewards;
  v_participant public.winter_festival_participants;
  v_claim_id uuid;
begin
  v_user := auth.uid();
  if v_user is null or public.is_user_banned(v_user) then
    raise exception 'Bu işlem için oturumunuz doğrulanamadı.';
  end if;

  if public.is_official_account(v_user) then
    raise exception 'Resmî hesap etkinlik ödülü talep edemez.';
  end if;

  select *
  into v_event
  from public.winter_festival_events e
  where e.id = p_event_id
    and e.status in ('active', 'ended');

  if v_event.id is null then
    raise exception 'Etkinlik bulunamadı veya henüz başlatılmadı.';
  end if;

  select *
  into v_reward
  from public.winter_festival_rewards r
  where r.id = p_reward_id
    and r.event_id = v_event.id;

  if v_reward.id is null then
    raise exception 'Ödül bulunamadı.';
  end if;

  select *
  into v_participant
  from public.winter_festival_participants p
  where p.event_id = v_event.id
    and p.user_id = v_user
  for update;

  if v_participant.user_id is null or v_participant.total_points < v_reward.points_required then
    raise exception 'Bu ödülü talep etmek için yeterli kar puanınız henüz yok.';
  end if;

  insert into public.winter_festival_reward_claims (
    event_id,
    reward_id,
    user_id,
    cosmetic_code,
    points_at_claim
  )
  values (
    v_event.id,
    v_reward.id,
    v_user,
    v_reward.cosmetic_code,
    v_participant.total_points
  )
  on conflict (event_id, user_id, reward_id) do nothing
  returning id into v_claim_id;

  if v_claim_id is null then
    raise exception 'Bu ödül daha önce talep edilmiş.';
  end if;

  insert into public.user_winter_cosmetics (
    user_id,
    cosmetic_code,
    cosmetic_slot,
    source_event_id
  )
  values (
    v_user,
    v_reward.cosmetic_code,
    v_reward.cosmetic_slot,
    v_event.id
  )
  on conflict (user_id, cosmetic_code) do nothing;

  return jsonb_build_object(
    'claimed', true,
    'claim_id', v_claim_id,
    'cosmetic_code', v_reward.cosmetic_code,
    'cosmetic_slot', v_reward.cosmetic_slot,
    'reward_title', v_reward.title,
    'total_points', v_participant.total_points
  );
end;
$$;

revoke all on function public.claim_winter_festival_reward(uuid, uuid) from public;
grant execute on function public.claim_winter_festival_reward(uuid, uuid) to authenticated;

drop function if exists public.get_my_winter_cosmetics();
create or replace function public.get_my_winter_cosmetics()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_profile public.profiles;
  v_owned jsonb;
begin
  v_user := auth.uid();
  if v_user is null or public.is_user_banned(v_user) then
    return jsonb_build_object('owned', '[]'::jsonb, 'equipped', '{}'::jsonb);
  end if;

  select *
  into v_profile
  from public.profiles p
  where p.id = v_user;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'cosmetic_code', c.cosmetic_code,
        'cosmetic_slot', c.cosmetic_slot,
        'unlocked_at', c.unlocked_at
      )
      order by c.unlocked_at asc
    ),
    '[]'::jsonb
  )
  into v_owned
  from public.user_winter_cosmetics c
  where c.user_id = v_user;

  return jsonb_build_object(
    'owned', v_owned,
    'equipped', jsonb_build_object(
      'avatar_frame', v_profile.equipped_avatar_frame,
      'profile_badge', v_profile.equipped_profile_badge,
      'avatar_effect', v_profile.equipped_avatar_effect,
      'profile_theme', v_profile.equipped_profile_theme
    )
  );
end;
$$;

revoke all on function public.get_my_winter_cosmetics() from public;
grant execute on function public.get_my_winter_cosmetics() to authenticated;

drop function if exists public.equip_winter_cosmetic(text, text);
create or replace function public.equip_winter_cosmetic(
  p_slot text,
  p_cosmetic_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_slot text;
  v_code text;
  v_profile public.profiles;
begin
  v_user := auth.uid();
  if v_user is null or public.is_user_banned(v_user) then
    raise exception 'Bu işlem için yetkiniz yok.';
  end if;

  v_slot := trim(coalesce(p_slot, ''));
  if v_slot not in ('avatar_frame', 'profile_badge', 'avatar_effect', 'profile_theme') then
    raise exception 'Geçersiz kozmetik yuvası.';
  end if;

  v_code := nullif(trim(coalesce(p_cosmetic_code, '')), '');

  if v_code is not null then
    if not exists (
      select 1
      from public.user_winter_cosmetics c
      where c.user_id = v_user
        and c.cosmetic_code = v_code
        and c.cosmetic_slot = v_slot
    ) then
      raise exception 'Bu kozmetiğe sahip değilsiniz.';
    end if;
  end if;

  perform set_config('talko.privileged_profile_write', 'on', true);

  if v_slot = 'avatar_frame' then
    update public.profiles
    set equipped_avatar_frame = v_code
    where id = v_user
    returning * into v_profile;
  elsif v_slot = 'profile_badge' then
    update public.profiles
    set equipped_profile_badge = v_code
    where id = v_user
    returning * into v_profile;
  elsif v_slot = 'avatar_effect' then
    update public.profiles
    set equipped_avatar_effect = v_code
    where id = v_user
    returning * into v_profile;
  else
    update public.profiles
    set equipped_profile_theme = v_code
    where id = v_user
    returning * into v_profile;
  end if;

  return jsonb_build_object(
    'slot', v_slot,
    'cosmetic_code', v_code,
    'equipped', jsonb_build_object(
      'avatar_frame', v_profile.equipped_avatar_frame,
      'profile_badge', v_profile.equipped_profile_badge,
      'avatar_effect', v_profile.equipped_avatar_effect,
      'profile_theme', v_profile.equipped_profile_theme
    )
  );
end;
$$;

revoke all on function public.equip_winter_cosmetic(text, text) from public;
grant execute on function public.equip_winter_cosmetic(text, text) to authenticated;

-- ---------------------------------------------------------------------
-- 10. REALTIME YAYINI (GÜVENLİ KANAL ABONELİKLERİ)
-- ---------------------------------------------------------------------
do $$
begin
  if exists (
    select 1
    from pg_publication
    where pubname = 'supabase_realtime'
      and not puballtables
  ) then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'winter_festival_events'
    ) then
      alter publication supabase_realtime add table public.winter_festival_events;
    end if;

    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'winter_festival_participants'
    ) then
      alter publication supabase_realtime add table public.winter_festival_participants;
    end if;

    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'winter_festival_user_missions'
    ) then
      alter publication supabase_realtime add table public.winter_festival_user_missions;
    end if;

    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'user_winter_cosmetics'
    ) then
      alter publication supabase_realtime add table public.user_winter_cosmetics;
    end if;
  end if;
end $$;
