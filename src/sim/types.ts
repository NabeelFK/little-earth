export interface Look {
  skin: number; hair: number; hairColor: number; top: number; bottom: number; hat: number; extra: number;
}
export const LOOK_LIMITS: Record<keyof Look, number> = { skin: 6, hair: 6, hairColor: 8, top: 10, bottom: 6, hat: 6, extra: 4 };

/** A visitor's request to live here. The ordered list of these is the only shared input to the simulation. */
export interface Registration {
  seq: number;
  /** Public, unguessable-enough identifier used in links. */
  pid: string;
  /** Server timestamp, ms. */
  at: number;
  name: string;
  look: Look;
  traits: number[];
}

export interface LogEntry { t: number; text: string; big?: boolean }

export interface Citizen {
  id: number;
  given: string; family: string;
  /** Months. */
  born: number;
  /** Months, or -1 while alive. */
  died: number;
  look: Look;
  traits: number[];
  parents: number[];
  kids: number[];
  partner: number;
  friends: number[];
  home: number; work: number; job: string;
  sid: number;
  /** Registration sequence, or 0 for people born here. */
  reg: number;
  /** Registered ancestor whose line this person carries. */
  line: number;
  /** For registered citizens: who carries the line on after their death. */
  heir: number;
  namesake: number;
  log: LogEntry[];
}

export interface Building {
  id: number; kind: string;
  x: number; z: number; w: number; d: number;
  /** Door side: 0 +z, 1 +x, 2 -z, 3 -x. */
  rot: number;
  sid: number; era: number; seed: number;
  /** Construction start and end, months. */
  t0: number; t1: number;
  name?: string;
  street: string; no: number;
}

export interface Settlement {
  id: number; name: string; x: number; z: number; founded: number; era: number; r: number;
  food: number; wood: number; stone: number; goods: number;
  know: number; techs: string[];
  vx: number[]; vz: number[];
  pop: number; milestone: number;
  /** Dead registered citizens waiting for a newborn to carry their name. */
  honor: number[];
  linked: boolean;
  hungry: number;
  mother: number;
  quarters: number;
  /** Kinds that found no room, and the month to try again. Part of the state so resumed worlds stay identical. */
  nofit: Record<string, number>;
}

export type EventKind = 'founding' | 'birth' | 'death' | 'arrival' | 'wedding' | 'building' | 'business' | 'home' | 'tech' | 'era' | 'population' | 'weather' | 'road' | 'bridge' | 'quarter' | 'hardship' | 'heir';

export interface WorldEvent {
  id: number; t: number; kind: EventKind;
  /** 1 everyday, 2 notable, 3 historic. */
  imp: number;
  /** Text with {c:id}, {s:id} and {b:id|label} tokens. */
  text: string;
  x: number; z: number;
  c?: number; s?: number; b?: number;
}

export interface World {
  v: number;
  seed: number;
  /** Months simulated: the state is valid for [m, m+1). */
  m: number;
  rng: number;
  nextC: number; nextB: number; nextE: number;
  citizens: Map<number, Citizen>;
  buildings: Map<number, Building>;
  settlements: Settlement[];
  roads: Uint8Array;
  events: WorldEvent[];
  techs: { id: string; t: number; sid: number }[];
  bridges: number;
  /** Highest registration folded in, and how many. */
  regSeq: number; regCount: number;
  history: { y: number; pop: number; homes: number }[];
  bornTotal: number;
}

export const REG_BASE = 1_000_000;
export const RULES_VERSION = 2;
/** Road levels. Bit 8 marks a bridge deck. */
export const ROAD_BRIDGE = 8;
