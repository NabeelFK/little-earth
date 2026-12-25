-- Little Earth: fixes from the launch review, all for people who call the database directly.
--
-- Replaces two functions and removes one unused permission. No table, citizen, clock or world setting
-- is touched, and names already registered are left alone: names are only checked when someone joins.

-- 1. Names. The length is checked before anything else, so a name of several megabytes costs nothing.
-- Then the browser's own rules are repeated here: composed characters only (so "Ａｄｍｉｎ" cannot pass
-- for something new), nothing invisible, no symbols, no stacks of accents.
create or replace function public.le_name_ok(p_name text) returns boolean
language plpgsql stable set search_path = '' as $$
declare
  folded text;
  flat   text;
begin
  if p_name is null or char_length(p_name) not between 2 and 20 or p_name <> btrim(p_name) then return false; end if;
  if p_name <> normalize(p_name, nfkc) then return false; end if;
  -- Control characters, and the ASCII punctuation a name has no use for.
  if p_name ~ '[\x01-\x1f\x7f!"#$%&()*+,/:;<=>?@\[\\\]^_`{|}~]' then return false; end if;
  -- Invisible, blank and direction-changing characters, wherever Unicode hides them.
  if p_name ~ '[\u0080-\u00a0\u00ad\u034f\u061c\u115f\u1160\u1680\u17b4\u17b5\u180b-\u180f\u2000-\u200f\u2028-\u202f\u205f-\u206f\u3000\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\uffff\U000e0000-\U0010ffff]' then return false; end if;
  -- Symbols, pictures and private characters. The curly apostrophe (2019) is the one exception.
  if p_name ~ '[\u00a1-\u00a9\u00ab-\u00b4\u00b6-\u00b9\u00bb-\u00bf\u00d7\u00f7\u2010-\u2018\u201a-\u2027\u2030-\u205e\u20a0-\u20cf\u2190-\u2bff\u2e00-\u2e7f\u3001-\u3004\u3008-\u3020\u3030\ue000-\uf8ff\U0001d000-\U0001d24f\U0001f000-\U0001fbff]' then return false; end if;
  if p_name ~ '^[ .''’\u0300-\u036f-]' or p_name ~ '[\u0300-\u036f]{3}' or p_name ~ '  ' then return false; end if;
  if p_name ~ '(.)\1{4,}' or p_name ~ '[0-9]{5,}' then return false; end if;
  if translate(lower(p_name), '.', ' ') ~ '(^| )(www|http|com|net|org)( |$)' then return false; end if;
  folded := translate(lower(p_name), '013457', 'oieast');
  flat   := regexp_replace(folded, '[ .''’0-9-]', '', 'g');
  return not exists (
    select 1 from public.blocked_words b
    where case when b.whole then b.word = any (regexp_split_to_array(folded, '[ .''’0-9-]+')) else position(b.word in flat) > 0 end
  );
end $$;

-- 2. Reports. Same rules as before, but reports sent at the same moment now wait for each other. Without
-- that, five arriving together could each count too few and leave a name up, and one person could
-- pass the daily limit by sending many at once.
create or replace function public.report_name(p_pid text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user  uuid := auth.uid();
  v_world text;
  v_net   text;
begin
  if v_user is null then raise exception 'sign_in'; end if;
  perform pg_advisory_xact_lock(hashtext('little-earth-report:' || v_user::text));
  select r.world_id into v_world from public.registrations r where r.pid = p_pid for update;
  if not found then return; end if;
  select public.le_net(w.salt) into v_net from public.worlds w where w.id = v_world;
  if (select count(*) from public.reports x where x.user_id = v_user and x.at > now() - interval '1 day') >= 20 then raise exception 'too_many'; end if;
  insert into public.reports (pid, user_id, net) values (p_pid, v_user, v_net) on conflict do nothing;
  if (select count(distinct x.net) from public.reports x where x.pid = p_pid) >= 5 then
    update public.registrations r set hidden = true where r.pid = p_pid and not r.reviewed;
  end if;
end $$;

-- 3. Supabase lets browsers use every new sequence unless told otherwise. The Data API gives no way to
-- reach this one, but nobody needs it.
revoke all on all sequences in schema public from public, anon, authenticated;

-- Replacing a function keeps its permissions. Stated again so that this file can be read on its own.
revoke all on function public.le_name_ok(text), public.report_name(text) from public, anon, authenticated;
grant execute on function public.report_name(text) to authenticated;
