-- Little Earth: sturdier network limits, and an end date for the network codes kept with reports.
--
-- Changes two helpers and adds two triggers. No table, registration, clock or world setting is touched.
-- Safe to run on a live world: join_world and report_name keep working throughout.

-- 1. Which address counts as "the caller's".
--
-- Hosted Supabase sits behind Cloudflare, which sets CF-Connecting-IP itself. X-Forwarded-For is
-- different: a caller can send their own, and the real address is added at the END, so its first entry
-- is whatever the caller wrote. If only that header is present, the last entry is the one to believe.
-- A home IPv6 connection owns at least a /64, so the whole block counts as one network.
create or replace function public.le_net(p_salt uuid) returns text
language plpgsql stable set search_path = '' as $$
declare
  h    json := nullif(current_setting('request.headers', true), '')::json;
  raw  text := btrim(coalesce(nullif(h ->> 'cf-connecting-ip', ''), split_part(h ->> 'x-forwarded-for', ',', -1), ''));
  addr inet;
  net  text := 'unknown';
begin
  begin
    addr := regexp_replace(lower(raw), '^::ffff:([0-9.]+)$', '\1')::inet;
    if family(addr) = 6 then addr := network(set_masklen(addr, 64)); end if;
    net := host(addr);
  exception when others then
    net := 'unknown';  -- Everyone without a readable address shares one allowance.
  end;
  return encode(sha256(convert_to(p_salt::text || net, 'UTF8')), 'hex');
end $$;

-- 2. Old codes go when new ones arrive: a day for joins, thirty days for reports.
-- A name that reports have hidden stays hidden until a moderator decides.
create function public.le_tidy() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'reports' then delete from public.reports r where r.at < now() - interval '30 days';
  else delete from public.join_log l where l.at < now() - interval '1 day'; end if;
  return null;
end $$;
create trigger join_log_tidy after insert on public.join_log for each statement execute function public.le_tidy();
create trigger reports_tidy  after insert on public.reports  for each statement execute function public.le_tidy();

revoke all on function public.le_net(uuid), public.le_tidy() from public, anon, authenticated;
