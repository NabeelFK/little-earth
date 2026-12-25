-- Little Earth: the shared world's only persistent state.
--
-- The simulation is a pure function of (seed, epoch, ordered registrations, time), so the database
-- stores who joined and when, and nothing about what happens next. Nothing here grows with time,
-- only with the number of people who choose to join.
--
-- Browsers never touch tables. Every table has row level security on and no policies, and all access
-- goes through the functions at the bottom, which check everything they are given.

create table public.worlds (
  id         text primary key,
  seed       integer not null,
  epoch      timestamptz not null,
  month_ms   integer not null check (month_ms > 0),
  -- A random value that makes stored network hashes useless outside this database.
  salt       uuid not null default gen_random_uuid(),
  open       boolean not null default true
);

create table public.registrations (
  world_id   text not null references public.worlds (id),
  seq        integer not null check (seq > 0),
  pid        text not null unique,
  user_id    uuid references auth.users (id) on delete set null,
  at         timestamptz not null,
  name       text not null check (char_length(name) between 2 and 20),
  look       jsonb not null,
  traits     smallint[] not null default '{}',
  hidden     boolean not null default false,
  -- Set by a moderator after looking at a report. A reviewed name is no longer hidden automatically.
  reviewed   boolean not null default false,
  primary key (world_id, seq)
);
create index registrations_user on public.registrations (user_id, at desc);
create index registrations_name on public.registrations (world_id, lower(name), at desc);
create index registrations_hidden on public.registrations (world_id, seq) where hidden;

-- Short-lived: rows older than a day are removed by join_world itself.
create table public.join_log (
  id         bigint generated always as identity primary key,
  world_id   text not null,
  net        text not null,
  at         timestamptz not null default clock_timestamp()
);
create index join_log_recent on public.join_log (world_id, at desc);
create index join_log_net on public.join_log (net, at desc);

create table public.reports (
  pid        text not null references public.registrations (pid) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  net        text not null,
  at         timestamptz not null default clock_timestamp(),
  primary key (pid, user_id)
);
create index reports_user on public.reports (user_id, at desc);

create table public.blocked_words (
  word       text primary key check (word = lower(word)),
  -- True: blocked only as a separate word. False: blocked anywhere inside a name.
  whole      boolean not null default false
);

create table public.world_snapshots (
  world_id   text not null references public.worlds (id),
  month      integer not null,
  reg_seq    integer not null,
  state      text not null check (octet_length(state) < 8000000),
  created_at timestamptz not null default now(),
  primary key (world_id, month)
);

alter table public.worlds          enable row level security;
alter table public.registrations   enable row level security;
alter table public.join_log        enable row level security;
alter table public.reports         enable row level security;
alter table public.blocked_words   enable row level security;
alter table public.world_snapshots enable row level security;

revoke all on public.worlds, public.registrations, public.join_log, public.reports, public.blocked_words, public.world_snapshots from public, anon, authenticated;
grant select, insert, update, delete on public.world_snapshots to service_role;
grant select, update on public.registrations to service_role;
grant select on public.reports to service_role;

-- Must match src/shared/config.ts. The browser checks the seed and refuses to run on a mismatch.
insert into public.worlds (id, seed, epoch, month_ms) values ('little-earth-1', 4207, '2026-10-28T00:00:00Z', 1800000);

insert into public.blocked_words (word, whole) values
  ('fuck', false), ('shit', false), ('cunt', false), ('nigg', false), ('fagg', false), ('hitler', false), ('nazi', false), ('porn', false),
  ('whore', false), ('slut', false), ('retard', false), ('tranny', false), ('penis', false), ('vagina', false), ('dildo', false), ('jizz', false),
  ('moderator', false), ('littleearth', false), ('rape', true), ('cum', true), ('admin', true), ('pedo', true), ('chink', true), ('kike', true);

-- Internal helpers ------------------------------------------------------------------------------

-- A salted hash of the caller's network address. The address itself is never stored.
create function public.le_net(p_salt uuid) returns text
language sql stable set search_path = '' as $$
  select encode(sha256(convert_to(p_salt::text || coalesce(
    nullif(current_setting('request.headers', true), '')::json ->> 'cf-connecting-ip',
    split_part(nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', ',', 1),
    'unknown'), 'UTF8')), 'hex')
$$;

create function public.le_name_ok(p_name text) returns boolean
language plpgsql stable set search_path = '' as $$
declare
  folded text := translate(lower(p_name), '013457', 'oieast');
  flat   text := regexp_replace(folded, '[ .''’0-9-]', '', 'g');
begin
  if p_name is null or p_name <> btrim(p_name) or char_length(p_name) not between 2 and 20 then return false; end if;
  -- Control characters, and the ASCII punctuation a name has no use for.
  if p_name ~ '[\x01-\x1f\x7f!"#$%&()*+,/:;<=>?@\[\\\]^_`{|}~]' then return false; end if;
  -- Invisible and direction-changing characters.
  if p_name ~ '[\u0080-\u00a0\u00ad\u061c\u180e\u2000-\u200f\u2028-\u202f\u205f-\u206f\u3000\ufeff\ufff9-\ufffc]' then return false; end if;
  if p_name ~ '^[ .''’-]' or p_name ~ '  ' then return false; end if;
  if p_name ~ '(.)\1{4,}' or p_name ~ '[0-9]{5,}' then return false; end if;
  if translate(lower(p_name), '.', ' ') ~ '(^| )(www|http|com|net|org)( |$)' then return false; end if;
  return not exists (
    select 1 from public.blocked_words b
    where case when b.whole then b.word = any (regexp_split_to_array(folded, '[ .''’0-9-]+')) else position(b.word in flat) > 0 end
  );
end $$;

-- Whole numbers inside the ranges the app can draw, and no other keys.
create function public.le_look_ok(p_look jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  limits constant jsonb := '{"skin":6,"hair":6,"hairColor":8,"top":10,"bottom":6,"hat":6,"extra":4}';
  k text;
  v text;
begin
  if p_look is null or jsonb_typeof(p_look) <> 'object' then return false; end if;
  if (select count(*) from jsonb_object_keys(p_look)) <> 7 then return false; end if;
  for k in select jsonb_object_keys(limits) loop
    v := p_look ->> k;
    if v is null or jsonb_typeof(p_look -> k) <> 'number' or v !~ '^[0-9]{1,2}$' then return false; end if;
    if v::integer >= (limits ->> k)::integer then return false; end if;
  end loop;
  return true;
end $$;

-- Reading: open to everyone -----------------------------------------------------------------------

create function public.world_clock(p_world text)
returns table (seed integer, epoch_ms bigint, month_ms integer, now_ms bigint)
language sql stable security definer set search_path = '' as $$
  select w.seed, (extract(epoch from w.epoch) * 1000)::bigint, w.month_ms, (extract(epoch from clock_timestamp()) * 1000)::bigint
  from public.worlds w where w.id = p_world
$$;

create function public.citizens_since(p_world text, p_seq integer, p_limit integer default 1000)
returns table (seq integer, pid text, at_ms bigint, name text, look jsonb, traits smallint[])
language sql stable security definer set search_path = '' as $$
  select r.seq, r.pid, (extract(epoch from r.at) * 1000)::bigint, case when r.hidden then null else r.name end, r.look, r.traits
  from public.registrations r
  where r.world_id = p_world and r.seq > coalesce(p_seq, 0)
  order by r.seq
  limit least(greatest(coalesce(p_limit, 1000), 1), 1000)
$$;

create function public.hidden_names(p_world text) returns table (seq integer)
language sql stable security definer set search_path = '' as $$
  select r.seq from public.registrations r where r.world_id = p_world and r.hidden order by r.seq desc limit 1000
$$;

create function public.latest_snapshot(p_world text) returns text
language sql stable security definer set search_path = '' as $$
  select s.state from public.world_snapshots s where s.world_id = p_world order by s.month desc limit 1
$$;

-- Writing: only with a session, which the app creates when someone chooses to join -----------------

create function public.my_citizens(p_world text)
returns table (seq integer, pid text, at_ms bigint, name text)
language sql stable security definer set search_path = '' as $$
  select r.seq, r.pid, (extract(epoch from r.at) * 1000)::bigint, r.name
  from public.registrations r
  where r.world_id = p_world and r.user_id = auth.uid() and not r.hidden
  order by r.seq desc limit 50
$$;

create function public.join_world(p_world text, p_name text, p_look jsonb, p_traits integer[])
returns table (seq integer, pid text, at_ms bigint, name text, look jsonb, traits smallint[])
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_user   uuid := auth.uid();
  v_world  public.worlds%rowtype;
  v_net    text;
  v_now    timestamptz;
  v_seq    integer;
  v_pid    text := '';
  v_bytes  bytea;
  v_traits smallint[];
begin
  if v_user is null then raise exception 'sign_in'; end if;
  if not public.le_name_ok(p_name) then raise exception 'bad_name'; end if;
  if not public.le_look_ok(p_look) then raise exception 'bad_look'; end if;
  select coalesce(array_agg(distinct t)::smallint[], '{}') into v_traits from unnest(p_traits) t where t between 0 and 11;
  if cardinality(v_traits) > 3 then raise exception 'bad_look'; end if;

  -- One registration at a time per world. This keeps seq and time in the same order and free of
  -- gaps, so a browser asking for "everything after N" can never miss one that commits late.
  perform pg_advisory_xact_lock(hashtext('little-earth:' || p_world));
  select * into v_world from public.worlds w where w.id = p_world;
  if not found or not v_world.open then raise exception 'busy'; end if;
  v_now := clock_timestamp();
  v_net := public.le_net(v_world.salt);

  if exists (select 1 from public.registrations r where r.world_id = p_world and r.user_id = v_user and r.at > v_now - interval '20 days') then raise exception 'already_joined'; end if;
  if exists (select 1 from public.registrations r where r.world_id = p_world and lower(r.name) = lower(p_name) and not r.hidden and r.at > v_now - interval '20 days') then raise exception 'name_taken'; end if;

  delete from public.join_log l where l.at < v_now - interval '1 day';
  if (select count(*) from public.join_log l where l.net = v_net and l.at > v_now - interval '1 hour') >= 5 then raise exception 'too_many'; end if;
  if (select count(*) from public.join_log l where l.net = v_net) >= 20 then raise exception 'too_many'; end if;
  if (select count(*) from public.join_log l where l.world_id = p_world and l.at > v_now - interval '1 minute') >= 30 then raise exception 'busy'; end if;
  if (select count(*) from public.join_log l where l.world_id = p_world) >= 1000 then raise exception 'busy'; end if;

  select coalesce(max(r.seq), 0) + 1 into v_seq from public.registrations r where r.world_id = p_world;
  v_bytes := uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid());
  -- Bytes 6 and 8 of a UUID are not fully random, so those are skipped.
  for i in 0..11 loop
    if i <> 6 and i <> 8 then v_pid := v_pid || substr('abcdefghjkmnpqrstuvwxyz23456789', get_byte(v_bytes, i) % 31 + 1, 1); end if;
  end loop;

  insert into public.join_log (world_id, net, at) values (p_world, v_net, v_now);
  insert into public.registrations (world_id, seq, pid, user_id, at, name, look, traits) values (p_world, v_seq, v_pid, v_user, v_now, p_name, p_look, v_traits);
  return query select v_seq, v_pid, (extract(epoch from v_now) * 1000)::bigint, p_name, p_look, v_traits;
end $$;

-- Removes the public name and the link between person and character, for good. The character lives on.
-- This also frees the person to join again; the network limits above still apply.
create function public.forget_me(p_pid text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.registrations r set hidden = true, reviewed = true, name = 'A quiet neighbour', user_id = null
  where r.pid = p_pid and r.user_id = auth.uid();
  if not found then raise exception 'not_yours'; end if;
end $$;

-- Five reports from five different networks hide a name until a moderator has looked at it.
create function public.report_name(p_pid text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_net  text;
begin
  if v_user is null then raise exception 'sign_in'; end if;
  select public.le_net(w.salt) into v_net from public.registrations r join public.worlds w on w.id = r.world_id where r.pid = p_pid;
  if v_net is null then return; end if;
  if (select count(*) from public.reports x where x.user_id = v_user and x.at > now() - interval '1 day') >= 20 then raise exception 'too_many'; end if;
  insert into public.reports (pid, user_id, net) values (p_pid, v_user, v_net) on conflict do nothing;
  if (select count(distinct x.net) from public.reports x where x.pid = p_pid) >= 5 then
    update public.registrations r set hidden = true where r.pid = p_pid and not r.reviewed;
  end if;
end $$;

-- Functions are executable by everyone unless told otherwise.
revoke all on function public.le_net(uuid), public.le_name_ok(text), public.le_look_ok(jsonb) from public, anon, authenticated;
revoke all on function public.world_clock(text), public.citizens_since(text, integer, integer), public.hidden_names(text), public.latest_snapshot(text),
  public.my_citizens(text), public.join_world(text, text, jsonb, integer[]), public.forget_me(text), public.report_name(text) from public, anon, authenticated;
grant execute on function public.world_clock(text), public.citizens_since(text, integer, integer), public.hidden_names(text), public.latest_snapshot(text) to anon, authenticated, service_role;
grant execute on function public.my_citizens(text), public.join_world(text, text, jsonb, integer[]), public.forget_me(text), public.report_name(text) to authenticated;
