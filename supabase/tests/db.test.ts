/**
 * Runs the migration in a throwaway in-memory Postgres (PGlite) and attacks it.
 * Nothing outside this process is touched. Run it with: npm run test:db
 */
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { cleanName } from '../../src/net/names';

let db: PGlite, settled = false;
const everything = async () => [(await db.query('select * from public.registrations')).rows, (await db.query('select * from public.worlds')).rows];
const W = 'little-earth-1', look = { skin: 1, hair: 2, hairColor: 3, top: 4, bottom: 5, hat: 0, extra: 1 };
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
async function as<T>(role: 'anon' | 'authenticated', user: number, sql: string, args: unknown[] = [], ip: string | Record<string, string> = `10.0.0.${user}`): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.headers', $2, true)`, [user ? uid(user) : '', JSON.stringify(typeof ip === 'string' ? { 'cf-connecting-ip': ip, 'x-forwarded-for': ip } : ip)]);
    await tx.exec(`set local role ${role}`);
    return (await tx.query<T>(sql, args)).rows;
  });
}
const join = (user: number, name: string, l: unknown = look, traits: number[] = [1], ip?: string | Record<string, string>) => as<{ seq: number; pid: string }>('authenticated', user, 'select * from public.join_world($1, $2, $3::jsonb, $4::int[])', [W, name, JSON.stringify(l), traits], ip);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth; grant usage on schema auth to anon, authenticated;
    -- Hosted Supabase hands every new object to browsers by default. The migrations must take that back.
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role; alter default privileges in schema public grant all on sequences to anon, authenticated, service_role; alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;`);
  const [first, ...later] = readdirSync(new URL('../migrations/', import.meta.url)).filter((f) => f.endsWith('.sql')).sort(), sql = (f: string) => readFileSync(new URL(`../migrations/${f}`, import.meta.url), 'utf8');
  await db.exec(sql(first));
  await db.query(`insert into auth.users select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid from generate_series(1, 200) n`);
  // Later migrations land on a world where people already live, so they are tested that way.
  await join(199, 'Settler'); const before = await everything();
  for (const f of later) await db.exec(sql(f));
  settled = JSON.stringify(before) === JSON.stringify(await everything()); await db.exec('delete from public.registrations; delete from public.join_log');
}, 60_000);

describe('database', () => {
  it('keeps every citizen and the world itself through later migrations', () => expect(settled).toBe(true));
  it('gives browsers no access to any table', async () => { for (const t of ['worlds', 'registrations', 'join_log', 'reports', 'blocked_words', 'world_snapshots']) for (const role of ['anon', 'authenticated'] as const) await expect(as(role, 1, `select * from public.${t}`)).rejects.toThrow(/permission denied/); });
  it('tells anyone the time', async () => { const [c] = await as<{ seed: number; month_ms: number }>('anon', 0, 'select * from public.world_clock($1)', [W]); expect(c.seed).toBe(4207); expect(c.month_ms).toBe(1800000); });
  it('does not let people without a session join', async () => { await expect(as('anon', 0, 'select * from public.join_world($1,$2,$3::jsonb,$4::int[])', [W, 'Moss', JSON.stringify(look), []])).rejects.toThrow(/permission denied/); });
  it('registers a citizen once', async () => { const [r] = await join(1, 'Juniper'); expect(r.seq).toBe(1); expect(r.pid).toMatch(/^[a-z2-9]{10}$/); await expect(join(1, 'Another')).rejects.toThrow('already_joined'); await expect(join(2, 'JUNIPER')).rejects.toThrow('name_taken'); });
  it.each(['x', '<b>', 'a\u202eb', ' lead', 'double  space', 'sh1thead', 'aaaaaa', 'www.a.com', 'Admin'])('refuses the name %j', async (n) => { await expect(join(3, n)).rejects.toThrow('bad_name'); });
  it.each(['Zoë', '李小龙', "O'Hara", 'Grape'])('allows the name %s', async (n) => { const u = 20 + ['Zoë', '李小龙', "O'Hara", 'Grape'].indexOf(n); expect((await join(u, n))[0].seq).toBeGreaterThan(0); });
  it('refuses looks it cannot draw', async () => { for (const l of [{}, { ...look, skin: 6 }, { ...look, skin: -1 }, { ...look, skin: '1' }, { ...look, more: 1 }, [], null]) await expect(join(4, 'Moss', l)).rejects.toThrow('bad_look'); });
  it('limits how many can join from one network', async () => { for (let i = 0; i < 5; i++) await join(50 + i, `Guest ${i}`, look, [], '9.9.9.9'); await expect(join(60, 'Guest X', look, [], '9.9.9.9')).rejects.toThrow('too_many'); });
  it('hides a name after five reports from different networks, not five from one', async () => {
    const [{ pid }] = await join(100, 'Target'); const report = (u: number, ip: string) => as('authenticated', u, 'select public.report_name($1)', [pid], ip);
    const name = async () => (await as<{ pid: string; name: string | null }>('anon', 0, 'select * from public.citizens_since($1, 0)', [W])).find((r) => r.pid === pid)!.name;
    for (let i = 0; i < 6; i++) await report(110 + i, '8.8.8.8'); expect(await name()).toBe('Target');
    for (let i = 0; i < 4; i++) await report(120 + i, `7.7.7.${i}`); expect(await name()).toBeNull();
  });
  it('lets only the owner remove a name, and really removes it', async () => {
    const [{ pid }] = await join(130, 'Leaving'); await expect(as('authenticated', 131, 'select public.forget_me($1)', [pid])).rejects.toThrow('not_yours');
    await as('authenticated', 130, 'select public.forget_me($1)', [pid]); const { rows } = await db.query<{ name: string; user_id: string | null }>('select name, user_id from public.registrations where pid = $1', [pid]); expect(rows[0]).toEqual({ name: 'A quiet neighbour', user_id: null });
  });
});

describe('network limits', () => {
  const net = async (headers: Record<string, string> | null) => (await db.transaction(async (tx) => { await tx.query(`select set_config('request.headers', $1, true)`, [headers ? JSON.stringify(headers) : '']); return (await tx.query<{ n: string }>(`select public.le_net('00000000-0000-4000-8000-000000000000') n`)).rows[0].n; }));
  const cf = (ip: string) => net({ 'cf-connecting-ip': ip });
  it('believes Cloudflare over anything the caller wrote', async () => { expect(await net({ 'cf-connecting-ip': '203.0.113.5', 'x-forwarded-for': '1.1.1.1,203.0.113.5' })).toBe(await cf('203.0.113.5')); });
  it('ignores a forged first entry in X-Forwarded-For', async () => {
    expect(await net({ 'x-forwarded-for': '1.1.1.1, 203.0.113.5' })).toBe(await net({ 'x-forwarded-for': '2.2.2.2,203.0.113.5' }));
    for (let i = 0; i < 5; i++) await join(140 + i, `Forger ${i}`, look, [], { 'x-forwarded-for': `6.6.6.${i}, 203.0.113.77` });
    await expect(join(146, 'Forger X', look, [], { 'x-forwarded-for': '6.6.6.9, 203.0.113.77' })).rejects.toThrow('too_many');
  });
  it('treats one IPv6 household as one network', async () => { expect(await cf('2001:db8:1:2::1')).toBe(await cf('2001:db8:1:2:ffff::9')); expect(await cf('2001:db8:1:2::1')).not.toBe(await cf('2001:db8:1:3::1')); });
  it('reads an IPv4 address written the IPv6 way', async () => { expect(await cf('::ffff:203.0.113.5')).toBe(await cf('203.0.113.5')); expect(await cf('203.0.113.6')).not.toBe(await cf('203.0.113.5')); });
  it('gives everyone without a readable address one shared allowance', async () => { const none = await net(null); for (const h of [{}, { 'cf-connecting-ip': 'nonsense' }, { 'x-forwarded-for': '' }]) expect(await net(h as never)).toBe(none); });
  it('stores a code, never the address', async () => { await join(150, 'Quiet One', look, [], '198.51.100.23'); const all = JSON.stringify((await db.query('select * from public.join_log')).rows); expect(all).not.toContain('198.51.100'); });
  it('clears join codes after a day and report codes after thirty', async () => {
    await db.exec(`update public.join_log set at = now() - interval '25 hours'`); await join(151, 'Next Day'); expect((await db.query('select 1 from public.join_log')).rows).toHaveLength(1);
    const [{ pid }] = await join(152, 'Reported'); const report = (u: number) => as('authenticated', u, 'select public.report_name($1)', [pid]);
    await report(153); await db.exec(`update public.reports set at = now() - interval '29 days'`); await report(154); expect((await db.query('select 1 from public.reports where pid = $1', [pid])).rows).toHaveLength(2);
    await db.exec(`update public.reports set at = now() - interval '31 days'`); await report(155); expect((await db.query('select 1 from public.reports')).rows).toHaveLength(1);
  });
  it('gives browsers no way to call the helpers', async () => { for (const role of ['anon', 'authenticated'] as const) await expect(as(role, 1, `select public.le_net('00000000-0000-4000-8000-000000000000')`)).rejects.toThrow(/permission denied/); });
});
describe('someone who skips the website and calls the database', () => {
  const RPC: Record<string, string> = { citizens_since: 'anon,authenticated', hidden_names: 'anon,authenticated', latest_snapshot: 'anon,authenticated', world_clock: 'anon,authenticated', forget_me: 'authenticated', join_world: 'authenticated', my_citizens: 'authenticated', report_name: 'authenticated' };
  const TABLES = ['worlds', 'registrations', 'join_log', 'reports', 'blocked_words', 'world_snapshots'];
  it('can run exactly these functions', async () => {
    const { rows } = await db.query<{ f: string; roles: string | null; definer: boolean; cfg: string }>(`select p.proname f, p.prosecdef definer, p.proconfig::text cfg, (select string_agg(r, ',' order by r) from unnest(array['anon', 'authenticated']) r where has_function_privilege(r, p.oid, 'EXECUTE')) roles from pg_proc p where p.pronamespace = 'public'::regnamespace`);
    expect(Object.fromEntries(rows.filter((r) => r.roles).map((r) => [r.f, r.roles]))).toEqual(RPC);
    for (const r of rows) expect(r.cfg, r.f).toBe('{"search_path=\\"\\""}');
  });
  it('holds no permission on any table, column, view or sequence, and row security backs that up', async () => {
    const { rows } = await db.query(`select c.relname, r from pg_class c, unnest(array['anon', 'authenticated']) r where c.relnamespace = 'public'::regnamespace and case c.relkind when 'S' then has_sequence_privilege(r, c.oid, 'USAGE,SELECT,UPDATE') when 'i' then false else has_table_privilege(r, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_any_column_privilege(r, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES') end`);
    expect(rows).toEqual([]);
    const { rows: rls } = await db.query<{ t: string }>(`select relname t from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relrowsecurity order by 1`); expect(rls.map((r) => r.t)).toEqual([...TABLES].sort());
    expect((await db.query(`select * from pg_policies where schemaname = 'public'`)).rows).toEqual([]);
  });
  it('cannot write to a table, change the world, upload a snapshot or read accounts', async () => {
    const tries = [`update public.registrations set name = 'Mine'`, 'delete from public.registrations', `insert into public.registrations (world_id, seq, pid, at, name, look) values ('${W}', 999, 'x', now(), 'Xx', '{}')`, 'update public.worlds set seed = 1, open = false', `insert into public.world_snapshots values ('${W}', 1, 0, 'x')`, 'truncate public.registrations', `insert into public.blocked_words values ('a')`, 'delete from public.reports', 'select salt from public.worlds', 'select * from auth.users', `select nextval('public.join_log_id_seq')`, `select public.le_tidy()`, 'create table public.mine (a int)'];
    const before = JSON.stringify(await everything());
    for (const role of ['anon', 'authenticated'] as const) for (const sql of tries) await expect(as(role, 1, sql), sql).rejects.toThrow(/permission denied/);
    expect(JSON.stringify(await everything())).toBe(before);
  });
  it('gives nothing private away through the public functions', async () => {
    const [row] = await as<object>('anon', 0, 'select * from public.citizens_since($1, 0)', [W]); expect(Object.keys(row).sort()).toEqual(['at_ms', 'look', 'name', 'pid', 'seq', 'traits']);
    expect(Object.keys((await as<object>('anon', 0, 'select * from public.world_clock($1)', [W]))[0]).sort()).toEqual(['epoch_ms', 'month_ms', 'now_ms', 'seed']);
  });
  it('has quoted SQL treated as text', async () => {
    for (const evil of [`'; drop table public.registrations; --`, `${W}' or '1'='1`]) { expect(await as('anon', 0, 'select * from public.citizens_since($1, 0)', [evil])).toEqual([]); await expect(as('authenticated', 1, 'select public.forget_me($1)', [evil])).rejects.toThrow('not_yours'); await as('authenticated', 1, 'select public.report_name($1)', [evil]); await expect(join(160, evil.slice(0, 20))).rejects.toThrow('bad_name'); }
  });
  it.each(['\u3164\u3164', '\u2800\u2800', '\uffa0\uffa0', 'fu\u034fck', 'fu\ufe0fck', 'a\u{e0041}b', 'Ａｄｍｉｎ', '𝐀𝐝𝐦𝐢𝐧', 'ｆｕｃｋ', '\u0301\u0302', 'a\u0300\u0301\u0302\u0303\u0304', '😀😀', '\ue000\ue001', '★Star★', 'a{c:5}', '<img src=x>', 'javascript:x'])('cannot use the name %j', async (n) => { await expect(join(161, n)).rejects.toThrow('bad_name'); });
  it.each(['Café', 'น้ำฝน', 'प्रिया', 'محمد', 'Nguyễn Ánh', 'ガギ', 'O’Hara', 'Мила', 'constructor', 'J.R.'])('still welcomes %s', async (n) => { const { rows } = await db.query<{ ok: boolean }>('select public.le_name_ok($1) ok', [cleanName(n)]); expect(rows[0].ok).toBe(true); });
  it('gets a quick refusal for enormous input', async () => {
    const t = performance.now(); await expect(join(162, 'a b'.repeat(1_000_000))).rejects.toThrow('bad_name'); expect(performance.now() - t).toBeLessThan(1500);
    await expect(join(162, 'Moss', { ...look, skin: '9'.repeat(100_000) })).rejects.toThrow('bad_look'); await expect(join(162, 'Moss', look, [0, 1, 2, 3])).rejects.toThrow('bad_look');
    expect(await as('anon', 0, 'select * from public.citizens_since($1, $2, $3)', [W, -5, 2_000_000_000]).then((r) => r.length)).toBeLessThanOrEqual(1000);
  });
  it('cannot report more than twenty names a day', async () => {
    await db.exec(`insert into public.registrations (world_id, seq, pid, at, name, look) select '${W}', 5000 + n, 'spam' || n, now() - interval '30 days', 'Neighbour', '{}' from generate_series(1, 21) n`);
    for (let i = 1; i <= 20; i++) await as('authenticated', 163, 'select public.report_name($1)', [`spam${i}`]); await expect(as('authenticated', 163, 'select public.report_name($1)', ['spam21'])).rejects.toThrow('too_many');
  });
  it('cannot hide a name again once a moderator has allowed it', async () => {
    const [{ pid }] = await join(164, 'Cleared'); await db.query('update public.registrations set reviewed = true where pid = $1', [pid]);
    for (let i = 0; i < 6; i++) await as('authenticated', 170 + i, 'select public.report_name($1)', [pid], `5.5.5.${i}`); expect((await db.query<{ hidden: boolean }>('select hidden from public.registrations where pid = $1', [pid])).rows[0].hidden).toBe(false);
  });
});
