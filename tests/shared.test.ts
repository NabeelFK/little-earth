import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SupabaseRegistry } from '../src/net/supabase';
import { JoinError } from '../src/net/registry';
import { explain } from '../src/net/turnstile';

/** A stand-in for the hosted API: answers the same URLs with the same shapes. The SQL itself is covered by supabase/tests. */
const look = { skin: 1, hair: 2, hairColor: 3, top: 4, bottom: 5, hat: 0, extra: 1 };
let people: { seq: number; pid: string; at_ms: number; name: string | null; look: unknown; traits: number[] }[], calls: string[], joinError: string | null, down: boolean, signUps: number, tokens: unknown[], wantsToken: boolean;
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
beforeEach(() => {
  people = []; calls = []; joinError = null; down = false; signUps = 0; tokens = []; wantsToken = false;
  const mem = new Map<string, string>(); vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) });
  vi.stubGlobal('fetch', async (u: string | URL | Request, init?: RequestInit) => {
    if (down) throw new TypeError('Failed to fetch');
    const url = new URL(u instanceof Request ? u.url : String(u)), body = init?.body ? JSON.parse(String(init.body)) : {}, name = url.pathname.split('/').pop()!; calls.push(name);
    if (name === 'signup') { const t = body.gotrue_meta_security?.captcha_token; tokens.push(t); if (wantsToken && t !== 'good') return json({ code: 400, error_code: 'captcha_failed', msg: 'captcha protection: request disallowed' }, 400); signUps++; const user = { id: '00000000-0000-4000-8000-000000000001', is_anonymous: true, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '' }; return json({ access_token: `a.${btoa(JSON.stringify({ sub: user.id, exp: 4e9 }))}.c`, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: 4e9, user }); }
    if (name === 'world_clock') return json({ seed: 4207, epoch_ms: 1000, month_ms: 1_800_000, now_ms: Date.now() + 5000 });
    if (name === 'citizens_since') return json(people.filter((p) => p.seq > body.p_seq).slice(0, body.p_limit));
    if (name === 'hidden_names') return json([{ seq: 2 }]);
    if (name === 'my_citizens') return json(people.slice(-1));
    if (name === 'join_world') { if (joinError) return json({ message: joinError, code: 'P0001' }, 400); const r = { seq: people.length + 1, pid: 'abc', at_ms: 5, name: body.p_name, look: body.p_look, traits: body.p_traits }; people.push(r); return json(r); }
    return json(null);
  });
});
afterEach(() => vi.unstubAllGlobals());
const make = () => new SupabaseRegistry('https://example.test', 'sb_publishable_test');

describe('the shared registry', () => {
  it('takes time from the server, not the visitor’s clock', async () => { const o = await make().open(); expect(o.seed).toBe(4207); expect(Math.abs(o.skewMs - 5000)).toBeLessThan(200); });
  it('reads every page of registrations and cleans what it is given', async () => {
    people = Array.from({ length: 2300 }, (_, i) => ({ seq: i + 1, pid: `p${i}`, at_ms: i, name: i === 1 ? null : `N${i}`, look: i === 2 ? { skin: 400 } : look, traits: i === 3 ? [99, 1, 1] : [] }));
    const r = await make().since(0); expect(r).toHaveLength(2300); expect(r[1].name).toBe('A quiet neighbour'); expect(r[2].look.skin).toBe(0); expect(r[3].traits).toEqual([1]); expect(calls.filter((c) => c === 'citizens_since')).toHaveLength(3);
  });
  it('watching never creates an account', async () => { const r = make(); await r.open(); await r.since(0); expect(await r.mine()).toEqual([]); expect(signUps).toBe(0); });
  it('joining creates one anonymous session and registers', async () => { const r = make(); const c = await r.join({ name: ' Juniper ', look, traits: [1] }); expect(signUps).toBe(1); expect(c).toMatchObject({ seq: 1, name: 'Juniper', look }); expect((await r.mine())[0].seq).toBe(1); });
  it('checks the name before contacting anyone', async () => { await expect(make().join({ name: '<b>', look, traits: [] })).rejects.toThrow('Use letters'); expect(calls).toEqual([]); });
  it.each([['already_joined', 'already have a citizen'], ['too_many', 'Try again in an hour'], ['name_taken', 'already uses that name'], ['anything else', 'Check your connection']])('explains %s', async (code, words) => { joinError = code; await expect(make().join({ name: 'Moss', look, traits: [] })).rejects.toThrow(words); });
  it('reports being offline instead of inventing an answer', async () => { down = true; await expect(make().open()).rejects.toBeTruthy(); await expect(make().since(0)).rejects.toBeTruthy(); });
});

describe('the visitor check', () => {
  const guarded = (check: () => Promise<string>) => new SupabaseRegistry('https://example.test', 'sb_publishable_test', check), req = { name: 'Moss', look, traits: [] };
  beforeEach(() => { wantsToken = true; });
  it('is never run for people who only watch', async () => { const check = vi.fn(async () => 'good'), r = guarded(check); await r.open(); await r.since(0); await r.hidden(); await r.mine(); expect(check).not.toHaveBeenCalled(); expect(signUps).toBe(0); });
  it('sends its token with the new session, and is not repeated', async () => {
    const check = vi.fn(async () => 'good'), r = guarded(check); await r.join(req); expect(tokens).toEqual(['good']);
    await r.join({ ...req, name: 'Fern' }); await r.report('abc'); expect(check).toHaveBeenCalledTimes(1); expect(signUps).toBe(1);
  });
  it('covers reporting a name too', async () => { const check = vi.fn(async () => 'good'); await guarded(check).report('abc'); expect(check).toHaveBeenCalledTimes(1); expect(calls).toContain('report_name'); });
  it('runs once when two actions start together', async () => { const check = vi.fn(async () => 'good'), r = guarded(check); await Promise.all([r.join(req), r.report('abc')]); expect(check).toHaveBeenCalledTimes(1); expect(signUps).toBe(1); });
  it.each([['closed', async () => { throw new JoinError('closed'); }], ['empty', async () => '']])('contacts nobody when the check is %s', async (_, check) => { await expect(guarded(check as never).join(req)).rejects.toThrow(JoinError); expect(tokens).toEqual([]); expect(calls).toEqual([]); });
  it('asks for a new token after one is refused', async () => { let n = 0; const r = guarded(async () => (n++ ? 'good' : 'stale')); await expect(r.join(req)).rejects.toThrow('not accepted'); expect((await r.join(req)).name).toBe('Moss'); expect(tokens).toEqual(['stale', 'good']); });
  it('says so when the server wants a check this page was built without', async () => { await expect(make().join(req)).rejects.toThrow('not fully set up'); });
  it('offers another try only when trying again could help', () => { for (const c of ['110100', '110110', '110200', '400020', '400070']) expect(explain(c).retry).toBe(false); for (const c of ['110600', '110620', '200500', '300010', '600010']) expect(explain(c).retry).toBe(true); });
});
