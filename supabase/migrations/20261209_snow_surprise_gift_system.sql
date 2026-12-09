-- =====================================================================
-- Talko ❄️ Kar Sürprizi 🎁 Hediye ve Envanter Sistemi
-- =====================================================================
-- 1. Yalnızca doğrulanmış @talko (talko.helpdesk@outlook.com) resmî
--    hesabı üzerinden Kar Sürprizi kampanyası başlatma & parça bazlı teslimat
-- 2. Kullanıcı başına atomik, tek seferlik sunucu tarafı ödül açma
--    (%70 Buz Kristali / Ender, %25 Mini Kardan Adam / Nadir, %5 Efsanevi Buz Tacı / Efsanevi)
-- 3. Kullanıcı envanteri (miktar artırma) ve arkadaşa atomik ödül transferi
-- 4. Doğrudan istemci mesajlarında sahte hediye/ödül bağlantısı engeli
-- =====================================================================

-- 1. Resmî hediye kampanyaları ve alıcı bazlı açılış/teslimat kayıtları
create table if not exists public.official_gift_campaigns (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles (id) on delete cascade,
  idempotency_key text not null unique,
  gift_code text not null default 'snow_surprise' check (gift_code in ('snow_surprise')),
  audience_mode text not null check (audience_mode in ('all', 'selected')),
  custom_message text not null default '' check (char_length(custom_message) <= 1000),
  recipient_ids uuid[] not null default array[]::uuid[],
  total_recipients integer not null default 0,
  sent_count integer not null default 0,
  failed_count integer not null default 0,
  status text not null default 'pending' check (
    status in ('pending', 'sending', 'completed', 'partial_failed', 'failed')
  ),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists idx_official_gift_campaigns_created_at
  on public.official_gift_campaigns (created_at desc);

create table if not exists public.official_gift_deliveries (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.official_gift_campaigns (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete set null,
  message_id uuid,
  gift_code text not null default 'snow_surprise' check (gift_code in ('snow_surprise')),
  custom_message text not null default '',
  delivery_status text not null check (delivery_status in ('sent', 'failed')),
  is_opened boolean not null default false,
  opened_at timestamptz,
  reward_code text check (
    reward_code is null
    or reward_code in ('ice_crystal', 'mini_snowman', 'legendary_ice_crown')
  ),
  reward_name text,
  reward_rarity text check (
    reward_rarity is null
    or reward_rarity in ('Ender', 'Nadir', 'Efsanevi')
  ),
  error_message text,
  created_at timestamptz not null default now(),
  unique (campaign_id, recipient_id)
);

create index if not exists idx_official_gift_deliveries_recipient
  on public.official_gift_deliveries (recipient_id, created_at desc);

create table if not exists public.user_reward_inventory (
  user_id uuid not null references public.profiles (id) on delete cascade,
  reward_code text not null check (
    reward_code in ('ice_crystal', 'mini_snowman', 'legendary_ice_crown')
  ),
  reward_name text not null,
  reward_rarity text not null check (
    reward_rarity in ('Ender', 'Nadir', 'Efsanevi')
  ),
  quantity integer not null default 0 check (quantity >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, reward_code)
);

create table if not exists public.user_reward_shares (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  message_id uuid,
  reward_code text not null check (
    reward_code in ('ice_crystal', 'mini_snowman', 'legendary_ice_crown')
  ),
  reward_name text not null,
  reward_rarity text not null check (
    reward_rarity in ('Ender', 'Nadir', 'Efsanevi')
  ),
  created_at timestamptz not null default now()
);

create index if not exists idx_user_reward_shares_conversation
  on public.user_reward_shares (conversation_id, created_at desc);

alter table public.official_gift_campaigns enable row level security;
alter table public.official_gift_deliveries enable row level security;
alter table public.user_reward_inventory enable row level security;
alter table public.user_reward_shares enable row level security;

revoke all on public.official_gift_campaigns from anon, authenticated, public;
revoke all on public.official_gift_deliveries from anon, authenticated, public;
revoke all on public.user_reward_inventory from anon, authenticated, public;
revoke all on public.user_reward_shares from anon, authenticated, public;

grant select on public.official_gift_campaigns to authenticated;
grant select on public.official_gift_deliveries to authenticated;
grant select on public.user_reward_inventory to authenticated;
grant select on public.user_reward_shares to authenticated;

drop policy if exists "Only verified official account can read gift campaigns" on public.official_gift_campaigns;
create policy "Only verified official account can read gift campaigns"
on public.official_gift_campaigns
for select
to authenticated
using (
  sender_id = auth.uid()
  and public.is_verified_official_caller(auth.uid())
);

drop policy if exists "Recipients and official caller can read gift deliveries" on public.official_gift_deliveries;
create policy "Recipients and official caller can read gift deliveries"
on public.official_gift_deliveries
for select
to authenticated
using (
  recipient_id = auth.uid()
  or public.is_verified_official_caller(auth.uid())
  or public.is_app_staff(auth.uid())
);

drop policy if exists "Users can read own reward inventory" on public.user_reward_inventory;
create policy "Users can read own reward inventory"
on public.user_reward_inventory
for select
to authenticated
using (
  user_id = auth.uid()
  and not public.is_user_banned(auth.uid())
);

drop policy if exists "Conversation participants can read reward shares" on public.user_reward_shares;
create policy "Conversation participants can read reward shares"
on public.user_reward_shares
for select
to authenticated
using (
  sender_id = auth.uid()
  or recipient_id = auth.uid()
  or public.is_app_staff(auth.uid())
);

-- 2. messages tablosuna hediye ve ödül paylaşım bağları ekle
alter table public.messages add column if not exists gift_delivery_id uuid references public.official_gift_deliveries (id) on delete set null;
alter table public.messages add column if not exists reward_share_id uuid references public.user_reward_shares (id) on delete set null;

create index if not exists idx_messages_gift_delivery_id
  on public.messages (gift_delivery_id)
  where gift_delivery_id is not null;

create index if not exists idx_messages_reward_share_id
  on public.messages (reward_share_id)
  where reward_share_id is not null;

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
  and edited_at is null
  and deleted_at is null
  and deleted_by is null
);

-- 3. Sohbet son mesaj önizlemesi ve düzenleme korumasını hediye mesajlarıyla uyumlu hale getir
create or replace function public.handle_new_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_preview text;
begin
  if new.gift_delivery_id is not null then
    v_preview := '❄️ Kar Sürprizi 🎁';
  elsif new.reward_share_id is not null then
    v_preview := left('🎁 ' || coalesce(nullif(trim(new.body), ''), 'Hediye Ödül'), 200);
  elsif new.message_type = 'image' then
    if char_length(trim(coalesce(new.body, ''))) > 0 then
      v_preview := left('📷 ' || trim(new.body), 200);
    else
      v_preview := '📷 Fotoğraf';
    end if;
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
  v_updated public.messages;
  v_trimmed_body text;
  v_latest_id uuid;
  v_preview text;
begin
  v_user := auth.uid();
  if v_user is null then
    raise exception 'Oturum doğrulanamadı.';
  end if;

  if public.is_user_banned(v_user) then
    raise exception 'Hesabınız banlandığı için mesaj düzenleyemezsiniz.';
  end if;

  if public.is_user_muted(v_user) then
    raise exception 'Hesabınız susturulduğu için mesaj düzenleyemezsiniz.';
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

  if public.is_dm_recipient_banned(v_msg.conversation_id, v_user) then
    raise exception 'Karşı taraf banlandığı için bu sohbette mesaj düzenlenemez.';
  end if;

  if v_msg.sender_id <> v_user then
    raise exception 'Yalnızca kendi gönderdiğiniz mesajları düzenleyebilirsiniz.';
  end if;

  if v_msg.deleted_at is not null then
    raise exception 'Silinmiş mesaj düzenlenemez.';
  end if;

  if v_msg.gift_delivery_id is not null or v_msg.reward_share_id is not null then
    raise exception 'Hediye mesajları düzenlenemez.';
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

-- 4. Resmî hesap Kar Sürprizi kampanyasını idempotent olarak hazırla
drop function if exists public.official_prepare_snow_surprise_gift(text, text, uuid[], text);
create or replace function public.official_prepare_snow_surprise_gift(
  p_idempotency_key text,
  p_audience_mode text default 'all',
  p_selected_recipient_ids uuid[] default null,
  p_custom_message text default ''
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
  v_custom_message text;
  v_existing public.official_gift_campaigns;
  v_remaining_ids uuid[];
  v_recipient_ids uuid[];
  v_created public.official_gift_campaigns;
begin
  v_caller := auth.uid();
  if not public.is_verified_official_caller(v_caller) then
    raise exception 'Hediye gönderme yetkisi yalnızca doğrulanmış @talko resmî hesabına aittir.';
  end if;

  v_key := trim(coalesce(p_idempotency_key, ''));
  if char_length(v_key) < 8 or char_length(v_key) > 128 then
    raise exception 'Geçersiz hediye işlem anahtarı.';
  end if;

  select *
  into v_existing
  from public.official_gift_campaigns c
  where c.idempotency_key = v_key;

  if v_existing.id is not null then
    if v_existing.sender_id <> v_caller then
      raise exception 'Bu hediye işlem anahtarı başka bir hesaba ait.';
    end if;

    select coalesce(array_agg(r_id), array[]::uuid[])
    into v_remaining_ids
    from unnest(v_existing.recipient_ids) as r_id
    where not exists (
      select 1
      from public.official_gift_deliveries d
      where d.campaign_id = v_existing.id
        and d.recipient_id = r_id
        and d.delivery_status = 'sent'
    );

    return jsonb_build_object(
      'campaign_id', v_existing.id,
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

  v_custom_message := trim(coalesce(p_custom_message, ''));
  if char_length(v_custom_message) > 1000 then
    raise exception 'Özel hediye mesajı en fazla 1000 karakter olabilir.';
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
    raise exception 'Hediye gönderilebilecek uygun kullanıcı bulunamadı.';
  end if;

  insert into public.official_gift_campaigns (
    sender_id,
    idempotency_key,
    gift_code,
    audience_mode,
    custom_message,
    recipient_ids,
    total_recipients,
    status
  )
  values (
    v_caller,
    v_key,
    'snow_surprise',
    v_mode,
    v_custom_message,
    v_recipient_ids,
    array_length(v_recipient_ids, 1),
    'pending'
  )
  returning * into v_created;

  return jsonb_build_object(
    'campaign_id', v_created.id,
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

revoke all on function public.official_prepare_snow_surprise_gift(text, text, uuid[], text) from public;
grant execute on function public.official_prepare_snow_surprise_gift(text, text, uuid[], text) to authenticated;

-- 5. Parça bazlı Kar Sürprizi hediye teslimat RPC'si
drop function if exists public.official_send_snow_surprise_chunk(uuid, uuid[]);
create or replace function public.official_send_snow_surprise_chunk(
  p_campaign_id uuid,
  p_recipient_ids uuid[]
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid;
  v_campaign public.official_gift_campaigns;
  v_batch_ids uuid[];
  v_recipient_id uuid;
  v_recipient_username text;
  v_recipient_display_name text;
  v_recipient_email text;
  v_recipient_official boolean;
  v_recipient_account_type text;
  v_direct_key text;
  v_conv_id uuid;
  v_delivery_id uuid;
  v_msg_id uuid;
  v_message_body text;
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
    raise exception 'Hediye gönderme yetkisi yalnızca doğrulanmış @talko resmî hesabına aittir.';
  end if;

  if p_campaign_id is null then
    raise exception 'Geçersiz hediye kampanyası kimliği.';
  end if;

  select *
  into v_campaign
  from public.official_gift_campaigns c
  where c.id = p_campaign_id
    and c.sender_id = v_caller
  for update;

  if v_campaign.id is null then
    raise exception 'Hediye kampanyası bulunamadı.';
  end if;

  v_batch_ids := coalesce(p_recipient_ids, array[]::uuid[]);
  if coalesce(array_length(v_batch_ids, 1), 0) > 100 then
    raise exception 'Tek seferde en fazla 100 alıcıya hediye gönderilebilir.';
  end if;

  update public.official_gift_campaigns
  set status = 'sending'
  where id = v_campaign.id
    and status = 'pending';

  v_message_body := case
    when char_length(trim(coalesce(v_campaign.custom_message, ''))) > 0
      then left('❄️ Kar Sürprizi: ' || trim(v_campaign.custom_message), 4000)
    else '❄️ Kar Sürprizi'
  end;

  foreach v_recipient_id in array v_batch_ids loop
    if v_recipient_id is null or v_recipient_id = v_caller then
      continue;
    end if;

    if not (v_recipient_id = any(v_campaign.recipient_ids)) then
      continue;
    end if;

    if exists (
      select 1
      from public.official_gift_deliveries d
      where d.campaign_id = v_campaign.id
        and d.recipient_id = v_recipient_id
        and d.delivery_status = 'sent'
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
        raise exception 'Resmî hesap hediye alıcısı olamaz.';
      end if;

      if public.is_user_banned(v_recipient_id) then
        raise exception 'Banlı kullanıcıya hediye gönderilemez.';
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

      insert into public.official_gift_deliveries (
        campaign_id,
        sender_id,
        recipient_id,
        conversation_id,
        gift_code,
        custom_message,
        delivery_status,
        is_opened,
        error_message
      )
      values (
        v_campaign.id,
        v_caller,
        v_recipient_id,
        v_conv_id,
        'snow_surprise',
        v_campaign.custom_message,
        'sent',
        false,
        null
      )
      on conflict (campaign_id, recipient_id) do update
        set
          conversation_id = excluded.conversation_id,
          custom_message = excluded.custom_message,
          delivery_status = 'sent',
          error_message = null
      returning id into v_delivery_id;

      insert into public.messages (
        conversation_id,
        sender_id,
        body,
        message_type,
        is_announcement,
        gift_delivery_id
      )
      values (
        v_conv_id,
        v_caller,
        v_message_body,
        'text',
        true,
        v_delivery_id
      )
      returning id into v_msg_id;

      update public.official_gift_deliveries
      set message_id = v_msg_id
      where id = v_delivery_id;

      v_sent_batch := v_sent_batch + 1;
    exception when others then
      v_err_msg := left(coalesce(sqlerrm, 'Hediye teslimat hatası.'), 300);

      insert into public.official_gift_deliveries (
        campaign_id,
        sender_id,
        recipient_id,
        conversation_id,
        gift_code,
        custom_message,
        delivery_status,
        is_opened,
        error_message
      )
      values (
        v_campaign.id,
        v_caller,
        v_recipient_id,
        null,
        'snow_surprise',
        v_campaign.custom_message,
        'failed',
        false,
        v_err_msg
      )
      on conflict (campaign_id, recipient_id) do update
        set
          delivery_status = case
            when public.official_gift_deliveries.delivery_status = 'sent' then 'sent'
            else 'failed'
          end,
          error_message = case
            when public.official_gift_deliveries.delivery_status = 'sent' then public.official_gift_deliveries.error_message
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
    count(*) filter (where d.delivery_status = 'sent')::integer,
    count(*) filter (where d.delivery_status = 'failed')::integer,
    count(*)::integer
  into v_total_sent, v_total_failed, v_processed_count
  from public.official_gift_deliveries d
  where d.campaign_id = v_campaign.id;

  if v_processed_count >= v_campaign.total_recipients then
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

  update public.official_gift_campaigns
  set
    sent_count = v_total_sent,
    failed_count = v_total_failed,
    status = v_next_status,
    completed_at = case
      when v_next_status in ('completed', 'partial_failed', 'failed') then now()
      else completed_at
    end
  where id = v_campaign.id;

  return jsonb_build_object(
    'campaign_id', v_campaign.id,
    'sent_in_batch', v_sent_batch,
    'failed_in_batch', v_failed_batch,
    'total_sent', v_total_sent,
    'total_failed', v_total_failed,
    'total_recipients', v_campaign.total_recipients,
    'status', v_next_status,
    'failures', v_failures
  );
end;
$$;

revoke all on function public.official_send_snow_surprise_chunk(uuid, uuid[]) from public;
grant execute on function public.official_send_snow_surprise_chunk(uuid, uuid[]) to authenticated;

-- 6. Kullanıcı başına tek seferlik, sunucu tarafı olasılıklı hediye açma RPC'si
drop function if exists public.open_official_gift(uuid);
create or replace function public.open_official_gift(
  p_gift_delivery_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_delivery public.official_gift_deliveries;
  v_roll integer;
  v_reward_code text;
  v_reward_name text;
  v_reward_rarity text;
  v_opened_at timestamptz;
  v_inventory_qty integer := 0;
begin
  v_user := auth.uid();
  if v_user is null then
    raise exception 'Oturum doğrulanamadı.';
  end if;

  if public.is_user_banned(v_user) then
    raise exception 'Hesabınız banlandığı için hediye açamazsınız.';
  end if;

  if p_gift_delivery_id is null then
    raise exception 'Geçersiz hediye kimliği.';
  end if;

  select *
  into v_delivery
  from public.official_gift_deliveries d
  where d.id = p_gift_delivery_id
  for update;

  if v_delivery.id is null or v_delivery.recipient_id <> v_user then
    raise exception 'Hediye bulunamadı veya bu hediyeyi açma yetkiniz yok.';
  end if;

  if v_delivery.delivery_status <> 'sent' then
    raise exception 'Bu hediye teslimatı açılamaz.';
  end if;

  -- Çift tıklama / yenileme / istek tekrarında ikinci ödül kesinlikle verilmez
  if v_delivery.is_opened then
    select coalesce(i.quantity, 0)
    into v_inventory_qty
    from public.user_reward_inventory i
    where i.user_id = v_user
      and i.reward_code = v_delivery.reward_code;

    return jsonb_build_object(
      'gift_delivery_id', v_delivery.id,
      'already_opened', true,
      'is_opened', true,
      'opened_at', v_delivery.opened_at,
      'reward_code', v_delivery.reward_code,
      'reward_name', v_delivery.reward_name,
      'reward_rarity', v_delivery.reward_rarity,
      'inventory_quantity', coalesce(v_inventory_qty, 0)
    );
  end if;

  -- Sunucu tarafında kriptografik rastgele çekiliş (0..99):
  -- %70 (0..69)  -> Buz Kristali (Ender)
  -- %25 (70..94) -> Mini Kardan Adam (Nadir)
  -- %5  (95..99) -> Efsanevi Buz Tacı (Efsanevi)
  v_roll := (
    (('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint & 2147483647) % 100
  )::integer;

  if v_roll < 70 then
    v_reward_code := 'ice_crystal';
    v_reward_name := 'Buz Kristali';
    v_reward_rarity := 'Ender';
  elsif v_roll < 95 then
    v_reward_code := 'mini_snowman';
    v_reward_name := 'Mini Kardan Adam';
    v_reward_rarity := 'Nadir';
  else
    v_reward_code := 'legendary_ice_crown';
    v_reward_name := 'Efsanevi Buz Tacı';
    v_reward_rarity := 'Efsanevi';
  end if;

  v_opened_at := now();

  update public.official_gift_deliveries
  set
    is_opened = true,
    opened_at = v_opened_at,
    reward_code = v_reward_code,
    reward_name = v_reward_name,
    reward_rarity = v_reward_rarity
  where id = v_delivery.id;

  insert into public.user_reward_inventory (
    user_id,
    reward_code,
    reward_name,
    reward_rarity,
    quantity,
    updated_at
  )
  values (
    v_user,
    v_reward_code,
    v_reward_name,
    v_reward_rarity,
    1,
    v_opened_at
  )
  on conflict (user_id, reward_code) do update
    set
      quantity = public.user_reward_inventory.quantity + 1,
      reward_name = excluded.reward_name,
      reward_rarity = excluded.reward_rarity,
      updated_at = v_opened_at
  returning quantity into v_inventory_qty;

  return jsonb_build_object(
    'gift_delivery_id', v_delivery.id,
    'already_opened', false,
    'is_opened', true,
    'opened_at', v_opened_at,
    'reward_code', v_reward_code,
    'reward_name', v_reward_name,
    'reward_rarity', v_reward_rarity,
    'inventory_quantity', v_inventory_qty
  );
end;
$$;

revoke all on function public.open_official_gift(uuid) from public;
grant execute on function public.open_official_gift(uuid) to authenticated;

-- 7. Kullanıcının envanterini getir
drop function if exists public.get_my_reward_inventory();
create or replace function public.get_my_reward_inventory()
returns table (
  reward_code text,
  reward_name text,
  reward_rarity text,
  quantity integer,
  updated_at timestamptz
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
    i.reward_code,
    i.reward_name,
    i.reward_rarity,
    i.quantity,
    i.updated_at
  from public.user_reward_inventory i
  where i.user_id = v_user
    and i.quantity > 0
  order by
    case i.reward_code
      when 'legendary_ice_crown' then 1
      when 'mini_snowman' then 2
      else 3
    end asc,
    i.updated_at desc;
end;
$$;

revoke all on function public.get_my_reward_inventory() from public;
grant execute on function public.get_my_reward_inventory() to authenticated;

-- 8. Envanterdeki ödülü atomik olarak arkadaşa gönder (-1 gönderen, +1 alıcı, DM kartı)
drop function if exists public.send_inventory_reward_to_friend(uuid, text);
create or replace function public.send_inventory_reward_to_friend(
  p_recipient_id uuid,
  p_reward_code text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sender uuid;
  v_clean_code text;
  v_reward_name text;
  v_reward_rarity text;
  v_current_qty integer := 0;
  v_remaining_qty integer := 0;
  v_direct_key text;
  v_conv_id uuid;
  v_share public.user_reward_shares;
  v_message public.messages;
begin
  v_sender := auth.uid();
  if v_sender is null then
    raise exception 'Oturum doğrulanamadı.';
  end if;

  if public.is_user_banned(v_sender) then
    raise exception 'Hesabınız banlandığı için hediye gönderemezsiniz.';
  end if;

  if public.is_user_muted(v_sender) then
    raise exception 'Hesabınız susturulduğu için hediye gönderemezsiniz.';
  end if;

  if p_recipient_id is null or p_recipient_id = v_sender then
    raise exception 'Geçersiz alıcı kullanıcı.';
  end if;

  if not exists (select 1 from public.profiles where id = p_recipient_id) then
    raise exception 'Alıcı kullanıcı bulunamadı.';
  end if;

  if public.is_user_banned(p_recipient_id) then
    raise exception 'Banlı kullanıcıya ödül gönderilemez.';
  end if;

  if public.is_official_account(p_recipient_id) and not public.is_official_account(v_sender) then
    raise exception 'Resmî Talko hesabına hediye veya mesaj gönderilemez.';
  end if;

  v_clean_code := trim(coalesce(p_reward_code, ''));
  if v_clean_code = 'ice_crystal' then
    v_reward_name := 'Buz Kristali';
    v_reward_rarity := 'Ender';
  elsif v_clean_code = 'mini_snowman' then
    v_reward_name := 'Mini Kardan Adam';
    v_reward_rarity := 'Nadir';
  elsif v_clean_code = 'legendary_ice_crown' then
    v_reward_name := 'Efsanevi Buz Tacı';
    v_reward_rarity := 'Efsanevi';
  else
    raise exception 'Geçersiz ödül türü.';
  end if;

  -- Gönderen envanter satırını kilitle
  select i.quantity
  into v_current_qty
  from public.user_reward_inventory i
  where i.user_id = v_sender
    and i.reward_code = v_clean_code
  for update;

  if coalesce(v_current_qty, 0) < 1 then
    raise exception 'Envanterinizde bu ödülden yeterli adet bulunmuyor.';
  end if;

  update public.user_reward_inventory
  set
    quantity = quantity - 1,
    updated_at = now()
  where user_id = v_sender
    and reward_code = v_clean_code
  returning quantity into v_remaining_qty;

  insert into public.user_reward_inventory (
    user_id,
    reward_code,
    reward_name,
    reward_rarity,
    quantity,
    updated_at
  )
  values (
    p_recipient_id,
    v_clean_code,
    v_reward_name,
    v_reward_rarity,
    1,
    now()
  )
  on conflict (user_id, reward_code) do update
    set
      quantity = public.user_reward_inventory.quantity + 1,
      reward_name = excluded.reward_name,
      reward_rarity = excluded.reward_rarity,
      updated_at = now();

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

  insert into public.user_reward_shares (
    sender_id,
    recipient_id,
    conversation_id,
    reward_code,
    reward_name,
    reward_rarity
  )
  values (
    v_sender,
    p_recipient_id,
    v_conv_id,
    v_clean_code,
    v_reward_name,
    v_reward_rarity
  )
  returning * into v_share;

  insert into public.messages (
    conversation_id,
    sender_id,
    body,
    message_type,
    reward_share_id
  )
  values (
    v_conv_id,
    v_sender,
    v_reward_name || ' hediyesi gönderdi',
    'text',
    v_share.id
  )
  returning * into v_message;

  update public.user_reward_shares
  set message_id = v_message.id
  where id = v_share.id;

  return jsonb_build_object(
    'share_id', v_share.id,
    'conversation_id', v_conv_id,
    'message_id', v_message.id,
    'reward_code', v_clean_code,
    'reward_name', v_reward_name,
    'reward_rarity', v_reward_rarity,
    'remaining_quantity', coalesce(v_remaining_qty, 0),
    'message', row_to_json(v_message)
  );
end;
$$;

revoke all on function public.send_inventory_reward_to_friend(uuid, text) from public;
grant execute on function public.send_inventory_reward_to_friend(uuid, text) to authenticated;

-- 9. Realtime yayınına hediye ve envanter tablolarını güvenli şekilde ekle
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
        and tablename = 'official_gift_deliveries'
    ) then
      alter publication supabase_realtime add table public.official_gift_deliveries;
    end if;

    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'user_reward_inventory'
    ) then
      alter publication supabase_realtime add table public.user_reward_inventory;
    end if;
  end if;
end $$;
