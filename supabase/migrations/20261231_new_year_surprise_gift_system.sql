-- =====================================================================
-- Talko Yılbaşı Sürprizi 2027 Hediye Sistemi (Additive Migration)
-- =====================================================================
-- Mevcut Kar Sürprizi (snow_surprise) tablolarını, kampanyalarını,
-- teslimatlarını, envanter kayıtlarını ve oranlarını koruyarak genişletir.
--
-- Özellikler:
-- 1. official_gift_campaigns / official_gift_deliveries tablolarına
--    unlock_at kolonu ekler (Yılbaşı Sürprizi varsayılan:
--    2027-01-01 00:00:00 Europe/Istanbul = 2026-12-31T21:00:00Z).
-- 2. Yeni gift_code ('new_year_surprise'), 4 yeni ödül kodu ve 'Yaygın'
--    nadirlik seviyesi için CHECK kısıtlarını güvenli biçimde günceller.
-- 3. Sunucu saati (get_server_time) ve güvenli profil vitrini
--    (get_user_public_gift_showcase) RPC'lerini ekler.
-- 4. official_prepare_gift_campaign & official_send_gift_chunk RPC'lerini
--    ekler; mevcut snow_surprise RPC'leri çalışmaya devam eder.
-- 5. open_official_gift RPC'sinde kilit kontrolünü (now() < unlock_at) ve
--    gift_code bazlı olasılık dağılımını uygular:
--      new_year_surprise: %50 Havai Fişek (Yaygın), %30 Yılbaşı Ağacı (Ender),
--                         %15 Altın Yıldız (Nadir), %5 2027 Tacı (Efsanevi)
--      snow_surprise:     %70 Buz Kristali (Ender), %25 Mini Kardan Adam (Nadir),
--                         %5 Efsanevi Buz Tacı (Efsanevi)
-- 6. send_inventory_reward_to_friend ve get_my_reward_inventory RPC'lerini
--    tüm 7 ödülü destekleyecek şekilde günceller.
-- 7. handle_new_message() tetikleyicisinde sistem mesajı, AI, görsel, ses,
--    Kar Sürprizi, Yılbaşı Sürprizi ve ödül paylaşım önizlemelerini korur.
-- =====================================================================

-- 1. unlock_at kolonları (eski snow_surprise kayıtlarında null kalır)
alter table public.official_gift_campaigns
  add column if not exists unlock_at timestamptz;

alter table public.official_gift_deliveries
  add column if not exists unlock_at timestamptz;

create index if not exists idx_official_gift_deliveries_gift_code
  on public.official_gift_deliveries (gift_code, recipient_id, created_at desc);

-- 2. Mevcut CHECK kısıtlarını dinamik olarak kaldır ve genişletilmiş kısıtları ekle
do $$
declare
  v_con record;
begin
  for v_con in
    select c.conname, c.conrelid::regclass as tbl
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and c.contype = 'c'
      and (
        (t.relname = 'official_gift_campaigns' and pg_get_constraintdef(c.oid) ilike '%gift_code%')
        or (t.relname = 'official_gift_deliveries' and (
          pg_get_constraintdef(c.oid) ilike '%gift_code%'
          or pg_get_constraintdef(c.oid) ilike '%reward_code%'
          or pg_get_constraintdef(c.oid) ilike '%reward_rarity%'
        ))
        or (t.relname = 'user_reward_inventory' and (
          pg_get_constraintdef(c.oid) ilike '%reward_code%'
          or pg_get_constraintdef(c.oid) ilike '%reward_rarity%'
        ))
        or (t.relname = 'user_reward_shares' and (
          pg_get_constraintdef(c.oid) ilike '%reward_code%'
          or pg_get_constraintdef(c.oid) ilike '%reward_rarity%'
        ))
      )
  loop
    execute format('alter table %s drop constraint if exists %I', v_con.tbl, v_con.conname);
  end loop;
end $$;

alter table public.official_gift_campaigns
  add constraint official_gift_campaigns_gift_code_check
  check (gift_code in ('snow_surprise', 'new_year_surprise'));

alter table public.official_gift_deliveries
  add constraint official_gift_deliveries_gift_code_check
  check (gift_code in ('snow_surprise', 'new_year_surprise'));

alter table public.official_gift_deliveries
  add constraint official_gift_deliveries_reward_code_check
  check (
    reward_code is null
    or reward_code in (
      'ice_crystal',
      'mini_snowman',
      'legendary_ice_crown',
      'fireworks',
      'new_year_tree',
      'golden_star',
      'crown_2027'
    )
  );

alter table public.official_gift_deliveries
  add constraint official_gift_deliveries_reward_rarity_check
  check (
    reward_rarity is null
    or reward_rarity in ('Yaygın', 'Ender', 'Nadir', 'Efsanevi')
  );

alter table public.user_reward_inventory
  add constraint user_reward_inventory_reward_code_check
  check (
    reward_code in (
      'ice_crystal',
      'mini_snowman',
      'legendary_ice_crown',
      'fireworks',
      'new_year_tree',
      'golden_star',
      'crown_2027'
    )
  );

alter table public.user_reward_inventory
  add constraint user_reward_inventory_reward_rarity_check
  check (reward_rarity in ('Yaygın', 'Ender', 'Nadir', 'Efsanevi'));

alter table public.user_reward_shares
  add constraint user_reward_shares_reward_code_check
  check (
    reward_code in (
      'ice_crystal',
      'mini_snowman',
      'legendary_ice_crown',
      'fireworks',
      'new_year_tree',
      'golden_star',
      'crown_2027'
    )
  );

alter table public.user_reward_shares
  add constraint user_reward_shares_reward_rarity_check
  check (reward_rarity in ('Yaygın', 'Ender', 'Nadir', 'Efsanevi'));

-- 3. Sohbet son mesaj önizlemesi tetikleyicisi (sistem + AI + medya + ses + hediyeler)
create or replace function public.handle_new_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_preview text;
  v_gift_code text;
  v_total_seconds integer;
  v_minutes integer;
  v_seconds integer;
begin
  if new.message_type = 'system' then
    v_preview := left(trim(coalesce(new.body, '')), 200);
  elsif new.gift_delivery_id is not null then
    select d.gift_code
    into v_gift_code
    from public.official_gift_deliveries d
    where d.id = new.gift_delivery_id;

    if v_gift_code = 'new_year_surprise' then
      v_preview := 'Yılbaşı Sürprizi';
    else
      v_preview := '❄️ Kar Sürprizi 🎁';
    end if;
  elsif new.reward_share_id is not null then
    v_preview := left('🎁 ' || coalesce(nullif(trim(new.body), ''), 'Hediye Ödül'), 200);
  elsif coalesce(new.is_ai_message, false) then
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

-- 4. Geri sayım için güvenilir sunucu zamanı RPC'si
create or replace function public.get_server_time()
returns timestamptz
language sql
stable
security definer
set search_path = public
as $$
  select now();
$$;

revoke all on function public.get_server_time() from public, anon;
grant execute on function public.get_server_time() to authenticated;

-- 5. Profil vitrini için güvenli hediye özeti RPC'si
--    Yalnızca ödül kodu, adı, nadirliği ve adedi döner; kampanya/teslimat/gönderen
--    bilgisi içermez. Banlı veya silinmiş profiller için boş sonuç döner.
drop function if exists public.get_user_public_gift_showcase(uuid);
create or replace function public.get_user_public_gift_showcase(
  p_user_id uuid
)
returns table (
  reward_code text,
  reward_name text,
  reward_rarity text,
  quantity integer
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_caller uuid;
begin
  v_caller := auth.uid();
  if v_caller is null or public.is_user_banned(v_caller) then
    return;
  end if;

  if p_user_id is null then
    return;
  end if;

  if public.is_profile_deleted(p_user_id) or public.is_user_banned(p_user_id) then
    return;
  end if;

  return query
  select
    i.reward_code,
    i.reward_name,
    i.reward_rarity,
    i.quantity
  from public.user_reward_inventory i
  where i.user_id = p_user_id
    and i.quantity > 0
  order by
    case i.reward_code
      when 'crown_2027' then 1
      when 'legendary_ice_crown' then 2
      when 'golden_star' then 3
      when 'mini_snowman' then 4
      when 'new_year_tree' then 5
      when 'ice_crystal' then 6
      when 'fireworks' then 7
      else 99
    end asc,
    i.updated_at desc;
end;
$$;

revoke all on function public.get_user_public_gift_showcase(uuid) from public, anon;
grant execute on function public.get_user_public_gift_showcase(uuid) to authenticated;

-- 6. Genel resmî hediye kampanyası hazırlama RPC'si (snow_surprise & new_year_surprise)
drop function if exists public.official_prepare_gift_campaign(text, text, text, uuid[], text, timestamptz);
create or replace function public.official_prepare_gift_campaign(
  p_idempotency_key text,
  p_gift_code text default 'snow_surprise',
  p_audience_mode text default 'all',
  p_selected_recipient_ids uuid[] default null,
  p_custom_message text default '',
  p_unlock_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid;
  v_key text;
  v_gift_code text;
  v_mode text;
  v_custom_message text;
  v_unlock_at timestamptz;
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

  v_gift_code := coalesce(nullif(trim(p_gift_code), ''), 'snow_surprise');
  if v_gift_code not in ('snow_surprise', 'new_year_surprise') then
    raise exception 'Geçersiz hediye türü.';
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
      'gift_code', v_existing.gift_code,
      'unlock_at', v_existing.unlock_at,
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

  if v_gift_code = 'new_year_surprise' then
    -- 2027-01-01 00:00:00 Europe/Istanbul (UTC+3) = 2026-12-31T21:00:00Z
    v_unlock_at := coalesce(p_unlock_at, '2026-12-31T21:00:00Z'::timestamptz);
  else
    v_unlock_at := p_unlock_at;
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
      and not public.is_user_banned(p.id)
      and not public.is_profile_deleted(p.id);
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
      and not public.is_user_banned(p.id)
      and not public.is_profile_deleted(p.id);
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
    status,
    unlock_at
  )
  values (
    v_caller,
    v_key,
    v_gift_code,
    v_mode,
    v_custom_message,
    v_recipient_ids,
    array_length(v_recipient_ids, 1),
    'pending',
    v_unlock_at
  )
  returning * into v_created;

  return jsonb_build_object(
    'campaign_id', v_created.id,
    'gift_code', v_created.gift_code,
    'unlock_at', v_created.unlock_at,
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

revoke all on function public.official_prepare_gift_campaign(text, text, text, uuid[], text, timestamptz) from public, anon;
grant execute on function public.official_prepare_gift_campaign(text, text, text, uuid[], text, timestamptz) to authenticated;

-- 7. Genel parça bazlı hediye teslimat RPC'si (snow_surprise & new_year_surprise)
drop function if exists public.official_send_gift_chunk(uuid, uuid[]);
create or replace function public.official_send_gift_chunk(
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
  v_gift_title text;
  v_effective_unlock_at timestamptz;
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

  if v_campaign.gift_code = 'new_year_surprise' then
    v_gift_title := 'Yılbaşı Sürprizi';
    v_effective_unlock_at := coalesce(v_campaign.unlock_at, '2026-12-31T21:00:00Z'::timestamptz);
  else
    v_gift_title := '❄️ Kar Sürprizi';
    v_effective_unlock_at := v_campaign.unlock_at;
  end if;

  v_message_body := case
    when char_length(trim(coalesce(v_campaign.custom_message, ''))) > 0
      then left(v_gift_title || ': ' || trim(v_campaign.custom_message), 4000)
    else v_gift_title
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
      if v_recipient_username is null or public.is_profile_deleted(v_recipient_id) then
        raise exception 'Alıcı profili bulunamadı veya silinmiş.';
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
        unlock_at,
        error_message
      )
      values (
        v_campaign.id,
        v_caller,
        v_recipient_id,
        v_conv_id,
        v_campaign.gift_code,
        v_campaign.custom_message,
        'sent',
        false,
        v_effective_unlock_at,
        null
      )
      on conflict (campaign_id, recipient_id) do update
        set
          conversation_id = excluded.conversation_id,
          gift_code = excluded.gift_code,
          custom_message = excluded.custom_message,
          delivery_status = 'sent',
          unlock_at = excluded.unlock_at,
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
        unlock_at,
        error_message
      )
      values (
        v_campaign.id,
        v_caller,
        v_recipient_id,
        null,
        v_campaign.gift_code,
        v_campaign.custom_message,
        'failed',
        false,
        v_effective_unlock_at,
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
    'gift_code', v_campaign.gift_code,
    'unlock_at', v_effective_unlock_at,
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

revoke all on function public.official_send_gift_chunk(uuid, uuid[]) from public, anon;
grant execute on function public.official_send_gift_chunk(uuid, uuid[]) to authenticated;

-- 8. Hediye açma RPC'si (kilit zamanı kontrolü + gift_code bazlı olasılık dağılımı)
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
      'gift_code', v_delivery.gift_code,
      'already_opened', true,
      'is_opened', true,
      'opened_at', v_delivery.opened_at,
      'reward_code', v_delivery.reward_code,
      'reward_name', v_delivery.reward_name,
      'reward_rarity', v_delivery.reward_rarity,
      'inventory_quantity', coalesce(v_inventory_qty, 0)
    );
  end if;

  -- Sunucu tarafı kilit zamanı kontrolü (istemci saati manipülasyonuna kapalı)
  if v_delivery.unlock_at is not null and now() < v_delivery.unlock_at then
    raise exception 'Bu hediye kutusu henüz açılmadı. Açılış zamanı: 1 Ocak 2027 00:00 (İstanbul).';
  end if;

  -- Sunucu tarafında kriptografik rastgele çekiliş (0..99)
  v_roll := (
    (('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint & 2147483647) % 100
  )::integer;

  if v_delivery.gift_code = 'new_year_surprise' then
    -- %50 (0..49)  -> Havai Fişek (Yaygın)
    -- %30 (50..79) -> Yılbaşı Ağacı (Ender)
    -- %15 (80..94) -> Altın Yıldız (Nadir)
    -- %5  (95..99) -> 2027 Tacı (Efsanevi)
    if v_roll < 50 then
      v_reward_code := 'fireworks';
      v_reward_name := 'Havai Fişek';
      v_reward_rarity := 'Yaygın';
    elsif v_roll < 80 then
      v_reward_code := 'new_year_tree';
      v_reward_name := 'Yılbaşı Ağacı';
      v_reward_rarity := 'Ender';
    elsif v_roll < 95 then
      v_reward_code := 'golden_star';
      v_reward_name := 'Altın Yıldız';
      v_reward_rarity := 'Nadir';
    else
      v_reward_code := 'crown_2027';
      v_reward_name := '2027 Tacı';
      v_reward_rarity := 'Efsanevi';
    end if;
  else
    -- Mevcut Kar Sürprizi oranları korunur:
    -- %70 (0..69)  -> Buz Kristali (Ender)
    -- %25 (70..94) -> Mini Kardan Adam (Nadir)
    -- %5  (95..99) -> Efsanevi Buz Tacı (Efsanevi)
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
    'gift_code', v_delivery.gift_code,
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

revoke all on function public.open_official_gift(uuid) from public, anon;
grant execute on function public.open_official_gift(uuid) to authenticated;

-- 9. Kullanıcının envanterini getir (en nadir ödüller üstte)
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
      when 'crown_2027' then 1
      when 'legendary_ice_crown' then 2
      when 'golden_star' then 3
      when 'mini_snowman' then 4
      when 'new_year_tree' then 5
      when 'ice_crystal' then 6
      when 'fireworks' then 7
      else 99
    end asc,
    i.updated_at desc;
end;
$$;

revoke all on function public.get_my_reward_inventory() from public, anon;
grant execute on function public.get_my_reward_inventory() to authenticated;

-- 10. Envanterdeki ödülü atomik olarak arkadaşa gönder (tüm 7 ödül desteklenir)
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

  if not exists (select 1 from public.profiles where id = p_recipient_id)
     or public.is_profile_deleted(p_recipient_id) then
    raise exception 'Alıcı kullanıcı bulunamadı veya hesabı silinmiş.';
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
  elsif v_clean_code = 'fireworks' then
    v_reward_name := 'Havai Fişek';
    v_reward_rarity := 'Yaygın';
  elsif v_clean_code = 'new_year_tree' then
    v_reward_name := 'Yılbaşı Ağacı';
    v_reward_rarity := 'Ender';
  elsif v_clean_code = 'golden_star' then
    v_reward_name := 'Altın Yıldız';
    v_reward_rarity := 'Nadir';
  elsif v_clean_code = 'crown_2027' then
    v_reward_name := '2027 Tacı';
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

revoke all on function public.send_inventory_reward_to_friend(uuid, text) from public, anon;
grant execute on function public.send_inventory_reward_to_friend(uuid, text) to authenticated;
