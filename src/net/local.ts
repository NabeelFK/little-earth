import { createStore, get, set, update } from 'idb-keyval';
import type { Registration } from '../sim/types';
import { EPOCH_MS, WORLD_MONTH_MS, WORLD_SEED } from '../shared/config';
import { cleanName, nameProblem, sanitizeLook, sanitizeTraits } from './names';
import { JoinError, REJOIN_MS, type JoinRequest, type Mine, type Registry } from './registry';

export const store = createStore('little-earth', 'kv');

export function makePid(): string {
  const a = new Uint8Array(8); crypto.getRandomValues(a);
  return [...a].map((v) => 'abcdefghjkmnpqrstuvwxyz23456789'[v % 31]).join('');
}

/**
 * The world with no backend: same seed, same clock, same rules, but only this browser's citizens.
 * The interface says so plainly.
 */
export class LocalRegistry implements Registry {
  readonly mode = 'local' as const;
  constructor(private key = 'local', private epoch = EPOCH_MS, private clock: () => number = Date.now, private limit = true) {}
  private async all(): Promise<(Registration & { hidden?: boolean })[]> { return (await get(`regs:${this.key}`, store)) ?? []; }
  async open() { return { seed: WORLD_SEED, epochMs: this.epoch, monthMs: WORLD_MONTH_MS, skewMs: 0 }; }
  async since(seq: number) { return (await this.all()).filter((r) => r.seq > seq); }
  async hidden() { return (await this.all()).filter((r) => r.hidden).map((r) => r.seq); }
  async mine(): Promise<Mine[]> { return (await this.all()).filter((r) => !r.hidden).map(({ pid, seq, at, name }) => ({ pid, seq, at, name })).sort((a, b) => b.seq - a.seq); }
  async join(req: JoinRequest): Promise<Registration> {
    const problem = nameProblem(req.name);
    if (problem) throw new JoinError(problem);
    const at = this.clock();
    let made: Registration | null = null;
    // update() runs in one IndexedDB transaction, so two tabs cannot both get in.
    await update<(Registration & { hidden?: boolean })[]>(`regs:${this.key}`, (old = []) => {
      if (this.limit && old.some((r) => !r.hidden && at - r.at < REJOIN_MS)) return old;
      made = { seq: (old.at(-1)?.seq ?? 0) + 1, pid: makePid(), at, name: cleanName(req.name), look: sanitizeLook(req.look), traits: sanitizeTraits(req.traits) };
      return [...old, made];
    }, store);
    if (!made) throw new JoinError('You already have a citizen living here.');
    return made as Registration;
  }
  async forget(pid: string) { await update<(Registration & { hidden?: boolean })[]>(`regs:${this.key}`, (old = []) => old.map((r) => (r.pid === pid ? { ...r, hidden: true, name: 'A quiet neighbour' } : r)), store); }
  async report() { /* nobody else can see names in a local world */ }
  async snapshot() { return null; }
  static async wipe(key: string) { await set(`regs:${key}`, [], store); }
}
