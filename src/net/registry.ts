import type { Look, Registration, World } from '../sim/types';

export interface JoinRequest { name: string; look: Look; traits: number[] }
export interface Mine { pid: string; seq: number; at: number; name: string }

export class JoinError extends Error {}

/** Everything the app needs from the shared world. Two implementations: this device only, or Supabase. */
export interface Registry {
  readonly mode: 'local' | 'shared';
  /** World parameters and clock skew. */
  open(): Promise<{ seed: number; epochMs: number; monthMs: number; skewMs: number }>;
  /** Registrations after a sequence number, oldest first. */
  since(seq: number): Promise<Registration[]>;
  /** Sequences whose public name has been hidden by moderation or by its owner. */
  hidden(): Promise<number[]>;
  /** This visitor's citizens, newest first. */
  mine(): Promise<Mine[]>;
  join(req: JoinRequest): Promise<Registration>;
  /** Withdraws the public name. The character lives on, unnamed. */
  forget(pid: string): Promise<void>;
  /** Flags a public name for review. */
  report(pid: string): Promise<void>;
  /** Most recent published state, if any. Only ever an optimization. */
  snapshot(): Promise<World | null>;
}

/** One citizen per visitor per lifetime, roughly: 20 days here is 80 years there. */
export const REJOIN_MS = 20 * 24 * 3600 * 1000;
