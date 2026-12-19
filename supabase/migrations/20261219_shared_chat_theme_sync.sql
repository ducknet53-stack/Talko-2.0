-- =====================================================================
-- Talko: Sohbet Bazlı Ortak Renk Teması Senkronizasyonu (Realtime)
-- =====================================================================
-- Güvenlik ve Mimari İlkeler:
-- 1. Yeni tablo veya yeni kolon oluşturulmaz; mevcut
--    public.conversation_participants.chat_theme kolonu kullanılır.
-- 2. Mevcut 20261219_chat_wallpaper_support.sql dosyasındaki kişisel
--    fotoğraf arka planı kolonları (chat_wallpaper_path,
--    chat_wallpaper_settings) hiçbir şekilde değiştirilmez; kişisel kalır.
-- 3. Yalnızca yasaklanmamış sohbet katılımcıları ilgili sohbetin rengini
--    değiştirebilir (RPC içi auth.uid() + is_conversation_member kontrolü).
-- 4. Bir sohbetin rengi değiştirildiğinde o sohbetin tüm katılımcılarının
--    chat_theme alanı atomik olarak güncellenir; diğer sohbetler etkilenmez.
-- 5. public.conversation_participants zaten supabase_realtime yayınında
--    olduğu için değişiklikler diğer katılımcılara anında iletilir.
-- =====================================================================

-- 1. Mevcut konuşmalarda tek bir özel renk seçilmişse (diğer üyeler hâlâ
--    'default' durumundaysa) o tercihi kaybetmeden diğer üyelere eşitle.
--    Birden fazla farklı özel renk bulunan sohbetlere dokunulmaz.
with single_custom_theme as (
  select
    cp.conversation_id,
    min(cp.chat_theme) as shared_theme
  from public.conversation_participants cp
  where cp.chat_theme is not null
    and cp.chat_theme <> 'default'
    and cp.chat_theme in (
      'ice_blue',
      'pine_night',
      'aurora_violet',
      'frost_amber'
    )
  group by cp.conversation_id
  having count(distinct cp.chat_theme) = 1
)
update public.conversation_participants cp
set chat_theme = sct.shared_theme
from single_custom_theme sct
where cp.conversation_id = sct.conversation_id
  and cp.chat_theme = 'default';

-- 2. Yeni eklenen sohbet katılımcılarının (ör. gruba sonradan eklenme)
--    sohbetin mevcut ortak renk temasını otomatik devralması.
create or replace function public.trg_fn_conversation_participant_inherit_chat_theme()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing_theme text;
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

  return new;
end;
$$;

drop trigger if exists trg_conversation_participants_inherit_chat_theme on public.conversation_participants;
create trigger trg_conversation_participants_inherit_chat_theme
before insert on public.conversation_participants
for each row
execute function public.trg_fn_conversation_participant_inherit_chat_theme();

-- 3. Ortak renk teması güncelleme RPC'si (mevcut imza korunur)
--    Kişisel fotoğraf arka planı alanlarına kesinlikle dokunmaz.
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

  -- Eşzamanlı güncellemede deadlock oluşmaması için tüm satırları deterministik sırada kilitle
  perform 1
  from public.conversation_participants cp
  where cp.conversation_id = p_conversation_id
  order by cp.user_id
  for update;

  select cp.chat_theme
  into v_prev_theme
  from public.conversation_participants cp
  where cp.conversation_id = p_conversation_id
    and cp.user_id = v_user;

  if not found then
    raise exception 'Sohbet üyeliği bulunamadı.';
  end if;

  -- Yalnızca bu sohbetin tüm katılımcılarındaki chat_theme değerini güncelle
  -- (chat_wallpaper_path ve chat_wallpaper_settings kişisel kalır, dokunulmaz)
  update public.conversation_participants
  set chat_theme = v_clean_theme
  where conversation_id = p_conversation_id
    and chat_theme is distinct from v_clean_theme;

  -- Kar Festivali 'personalize_chat' görev ilerlemesi yalnızca rengi değiştiren kullanıcıya yazılır
  if v_prev_theme is distinct from v_clean_theme
     and to_regprocedure('public.internal_record_winter_festival_progress(uuid,text,text)') is not null
  then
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

-- 4. Realtime yayını ve replica identity güvence kontrolü (idempotent)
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
