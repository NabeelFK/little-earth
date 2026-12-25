import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { cleanName, nameProblem, sanitizeLook, sanitizeTraits } from '../src/net/names';
import { LocalRegistry } from '../src/net/local';
import type { Registration } from '../src/sim/types';
import { REJOIN_MS } from '../src/net/registry';
import { sandboxStart } from '../src/app/links';

const look = { skin: 1, hair: 2, hairColor: 3, top: 4, bottom: 5, hat: 0, extra: 1 };
describe('names', () => {
  it.each(['Juniper', 'Zoë', '李小龙', "O'Hara", 'Anne-Marie 2', 'Мила', 'Grape', 'J.R.'])('allows %s', (n) => expect(nameProblem(n)).toBeNull());
  it.each(['', 'a', 'x'.repeat(21), '<b>hi</b>', 'aaaaaaa', 'call 5551234', 'www.site.com', 'f u c k', 'sh1thead', 'Admin', 'a\u202eb', 'a\nb;drop', '\u3164\u3164', 'fu\u034fck', '\u0301\u0302', 'a\u0300\u0301\u0302\u0303\u0304', '😀😀', 'Ａｄｍｉｎ'])('refuses %j', (n) => expect(nameProblem(n)).not.toBeNull());
  it('tidies spacing', () => expect(cleanName('  Old   Tom ')).toBe('Old Tom'));
  it('reduces hostile input to something drawable', () => {
    expect(sanitizeLook({ skin: 99, hair: -1, hairColor: 'x', top: 3.7 } as never)).toEqual({ skin: 0, hair: 0, hairColor: 0, top: 3, bottom: 0, hat: 0, extra: 0 });
    expect(sanitizeTraits([1, 1, 2, 99, -3, 4, 5])).toEqual([1, 2, 4]); expect(sanitizeTraits(null as never)).toEqual([]);
  });
});
describe('sandbox links', () => {
  it.each([['year=3', 36], ['month=12.5', 12.5], ['', 0], ['year=abc', 0], ['year=-5', 0], ['year=1e12', 12_000], ['month=Infinity', 12_000]])('%s starts at month %d', (q, m) => expect(sandboxStart(new URLSearchParams(q))).toBe(m));
});
describe('the registry on this device', () => {
  let now = 0, r: LocalRegistry;
  beforeEach(async () => { now = 1e12; await LocalRegistry.wipe('t'); r = new LocalRegistry('t', 0, () => now); });
  const join = (name: string): Promise<Registration> => r.join({ name, look, traits: [1] });
  it('remembers citizens across visits', async () => { const a = await join('Juniper'); const later = new LocalRegistry('t', 0, () => now); expect(await later.since(0)).toEqual([a]); expect((await later.mine())[0].name).toBe('Juniper'); });
  it('allows one citizen at a time, even from two tabs at once', async () => { const both = await Promise.allSettled([join('Juniper'), join('Moss')]); expect(both.filter((x) => x.status === 'fulfilled')).toHaveLength(1); expect(await r.since(0)).toHaveLength(1); });
  it('allows another one a lifetime later', async () => { await join('Juniper'); now += REJOIN_MS + 1; expect((await join('Moss')).seq).toBe(2); });
  it('refuses bad names even if the form let them through', async () => { await expect(join('<script>')).rejects.toThrow(); });
  it('forgets a name on request and keeps the character', async () => { const a = await join('Juniper'); await r.forget(a.pid); expect(await r.hidden()).toEqual([1]); expect(await r.mine()).toEqual([]); expect(JSON.stringify(await r.since(0))).not.toContain('Juniper'); });
});
