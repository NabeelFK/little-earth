import type { EventKind, Look, Registration, World } from '../sim/types';
import type { Leg } from '../sim/agenda';
import type { WeatherKind } from './time';

/** Both threads evaluate the same linear clock, so neither has to tell the other what time it is. */
export interface Clock {
  /** Local ms at which the anchors below hold. */
  real: number;
  /** World months, and months per local ms. */
  sim: number; simRate: number;
  /** World days as shown by sun and people, and days per local ms. */
  day: number; dayRate: number;
}
export const simAt = (c: Clock, now: number) => Math.max(0, c.sim + (now - c.real) * c.simRate);
export const dayAt = (c: Clock, now: number) => Math.max(0, c.day + (now - c.real) * c.dayRate);

export interface VBuilding { id: number; kind: string; x: number; z: number; w: number; d: number; rot: number; sid: number; era: number; seed: number; t0: number; t1: number; name?: string }
export interface VSettlement { id: number; name: string; x: number; z: number; era: number; pop: number; r: number; founded: number; hungry: number }
export interface VCitizen { id: number; name: string; look: Look; born: number; died: number; sid: number; reg: number; heirOf?: number; job: string; pending?: boolean }

export type Rich = (string | { c: number; label: string } | { s: number; label: string } | { b: number; label: string })[];
export interface VEvent { id: number; t: number; kind: EventKind; imp: number; text: Rich; x: number; z: number; c?: number; s?: number; b?: number }

export interface ViewState {
  m: number;
  buildings: VBuilding[];
  settlements: VSettlement[];
  citizens: VCitizen[];
  vehicles: { sid: number; id: number; era: number }[];
  boats: { sid: number; id: number }[];
  roads: Uint8Array;
  events: VEvent[];
  history: { y: number; pop: number }[];
  techs: string[];
}

export interface PersonRef { id: number; name: string; alive: boolean }
export interface Profile {
  id: number; name: string; family: string; look: Look; traits: string[];
  born: number; died: number; age: number; job: string; pending: boolean;
  sid: number; settlement: string;
  home: { id: number; label: string } | null; work: { id: number; label: string } | null;
  partner: PersonRef | null; parents: PersonRef[]; kids: PersonRef[]; friends: PersonRef[];
  log: { t: number; text: Rich; big: boolean }[];
  reg: number; pid: string | null;
  /** For visitors who have died: the person carrying on their line. */
  heir: PersonRef | null; lineOf: PersonRef | null;
}
export interface BuildingInfo { id: number; kind: string; title: string; address: string; built: number; done: number; era: string; people: PersonRef[]; role: 'home' | 'work' | 'open' }
export interface SearchHit { id: number; name: string; note: string; visitor: boolean; alive: boolean }

export type ToWorker =
  | { type: 'warm'; seed: number }
  | { type: 'init'; seed: number; epochMs: number; monthMs: number; clock: Clock; regs: Registration[]; snapshot: World | null }
  | { type: 'regs'; regs: Registration[] }
  | { type: 'names'; hidden: number[] }
  | { type: 'clock'; clock: Clock }
  /** Sandbox only: work ahead to a month, in pieces, until done or told to stop. */
  | { type: 'jump'; to: number }
  | { type: 'stop' }
  | { type: 'near'; x: number; z: number }
  | { type: 'ask'; q: number; what: 'profile' | 'building' | 'search' | 'byPid' | 'export'; arg: string | number };

export type FromWorker =
  | { type: 'progress'; year: number; of: number }
  | { type: 'jumping'; m: number }
  | { type: 'landed'; m: number }
  | { type: 'view'; view: ViewState }
  | { type: 'legs'; legs: Leg[] }
  | { type: 'save'; world: World }
  | { type: 'answer'; q: number; data: unknown }
  | { type: 'error'; message: string };

export type { WeatherKind };
