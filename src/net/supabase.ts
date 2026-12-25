import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Registration, World } from '../sim/types';
import { WORLD_ID } from '../shared/config';
import { unpackWorld } from '../sim/pack';
import { cleanName, nameProblem, sanitizeLook, sanitizeTraits } from './names';
import { JoinError, type JoinRequest, type Mine, type Registry } from './registry';

const PAGE = 1000;
interface Row { seq: number; pid: string; at_ms: number; name: string | null; look: unknown; traits: number[] }

/** Error codes raised by the database functions, in words a visitor can act on. */
const MESSAGES: Record<string, string> = {
  already_joined: 'You already have a citizen living here.',
  bad_name: 'Pick a different name. This one is not allowed here.',
  bad_look: 'Something about that outfit did not save. Change it and try again.',
  too_many: 'Many people joined from your network just now. Try again in an hour.',
  busy: 'The harbour is full right now. Try again in a minute.',
  name_taken: 'Someone living here already uses that name. Add a second name or an initial.',
};

const UNREACHABLE = 'Could not reach the registry. Check your connection and try again.';
const CHECK_FAILED = 'The visitor check was not accepted. Try again.';
const NOT_SET_UP = 'Joining is not fully set up on this site yet. You can still watch.';

export class SupabaseRegistry implements Registry {
  readonly mode = 'shared' as const;
  private db: SupabaseClient;
  private entering: Promise<void> | null = null;
  /** `check` returns a CAPTCHA token. When given, no anonymous session is ever requested without one. */
  constructor(url: string, publishableKey: string, private check?: () => Promise<string>) {
    this.db = createClient(url, publishableKey, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'little-earth-auth' } });
  }

  /** Makes sure there is an anonymous session. An existing one is reused, so the check runs once per browser. */
  private session() { return (this.entering ??= this.enter().finally(() => { this.entering = null; })); }
  private async enter() {
    const { data } = await this.db.auth.getSession();
    if (data.session) return;
    const captchaToken = this.check && (await this.check());
    if (this.check && !captchaToken) throw new JoinError(CHECK_FAILED);
    const { error } = await this.db.auth.signInAnonymously(captchaToken ? { options: { captchaToken } } : undefined);
    if (!error) return;
    if (error.code === 'captcha_failed') throw new JoinError(this.check ? CHECK_FAILED : NOT_SET_UP);
    if (error.code === 'anonymous_provider_disabled') throw new JoinError(NOT_SET_UP);
    throw new JoinError(error.status === 429 ? MESSAGES.too_many : UNREACHABLE);
  }

  async open() {
    const sent = Date.now();
    const { data, error } = await this.db.rpc('world_clock', { p_world: WORLD_ID }).single<{ seed: number; epoch_ms: number; month_ms: number; now_ms: number }>();
    if (error) throw error;
    const back = Date.now();
    // Assume the reply took half the round trip.
    return { seed: data.seed, epochMs: Number(data.epoch_ms), monthMs: Number(data.month_ms), skewMs: Math.round(Number(data.now_ms) - (sent + back) / 2) };
  }

  async since(seq: number): Promise<Registration[]> {
    const out: Registration[] = [];
    for (let from = seq; ;) {
      const { data, error } = await this.db.rpc('citizens_since', { p_world: WORLD_ID, p_seq: from, p_limit: PAGE });
      if (error) throw error;
      const rows = data as Row[];
      for (const r of rows) out.push({ seq: Number(r.seq), pid: r.pid, at: Number(r.at_ms), name: r.name ?? 'A quiet neighbour', look: sanitizeLook(r.look as never), traits: sanitizeTraits(r.traits) });
      if (rows.length < PAGE) return out;
      from = out[out.length - 1].seq;
    }
  }
  async hidden() {
    const { data, error } = await this.db.rpc('hidden_names', { p_world: WORLD_ID });
    if (error) throw error;
    return (data as { seq: number }[]).map((r) => Number(r.seq));
  }
  async mine(): Promise<Mine[]> {
    const { data: s } = await this.db.auth.getSession();
    if (!s.session) return [];
    const { data, error } = await this.db.rpc('my_citizens', { p_world: WORLD_ID });
    if (error) throw error;
    return (data as Row[]).map((r) => ({ seq: Number(r.seq), pid: r.pid, at: Number(r.at_ms), name: r.name ?? 'A quiet neighbour' }));
  }

  async join(req: JoinRequest): Promise<Registration> {
    const problem = nameProblem(req.name);
    if (problem) throw new JoinError(problem);
    // An anonymous session exists only for people who choose to join. Watching never creates one.
    await this.session();
    const { data, error } = await this.db.rpc('join_world', { p_world: WORLD_ID, p_name: cleanName(req.name), p_look: sanitizeLook(req.look), p_traits: sanitizeTraits(req.traits) }).single<Row>();
    if (error) throw new JoinError(MESSAGES[error.message] ?? UNREACHABLE);
    return { seq: Number(data.seq), pid: data.pid, at: Number(data.at_ms), name: data.name!, look: sanitizeLook(data.look as never), traits: sanitizeTraits(data.traits) };
  }
  async forget(pid: string) { const { error } = await this.db.rpc('forget_me', { p_pid: pid }); if (error) throw error; }
  async report(pid: string) {
    await this.session();
    const { error } = await this.db.rpc('report_name', { p_pid: pid }); if (error) throw error;
  }
  async snapshot(): Promise<World | null> {
    const { data, error } = await this.db.rpc('latest_snapshot', { p_world: WORLD_ID });
    if (error || !data) return null;
    try { return await unpackWorld(data as string); } catch { return null; }
  }
}
