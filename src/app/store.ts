import { create } from 'zustand';
import type { BuildingInfo, Profile, VEvent, VSettlement } from '../shared/protocol';
import type { Mine } from '../net/registry';
import type { Quality } from '../render/engine';

export type Panel = null | 'chronicle' | 'find' | 'settings' | 'join' | 'citizen' | 'building' | 'town';
/** live: connected to the shared world. offline: shared, but unreachable right now. local: no backend configured. sandbox: private, adjustable time. */
export type Status = 'live' | 'offline' | 'local' | 'sandbox';

export interface Settings { quality: Quality; sound: boolean; volume: number; motion: 'system' | 'reduced' | 'full'; tags: boolean; labels: boolean }
export interface UiState {
  ready: boolean; progress: { year: number; of: number } | null; fatal: string | null;
  status: Status; t: number; population: number; towns: VSettlement[]; events: VEvent[]; history: { y: number; pop: number }[]; techs: string[];
  panel: Panel; profile: Profile | null; building: BuildingInfo | null; town: number;
  following: number; cinematic: boolean; ambient: boolean; hidden: boolean;
  mine: Mine[]; toast: { id: number; text: string } | null; caption: string;
  /** Set while a visitor check is waiting for an answer. */
  check: { done(token: string): void; cancel(): void } | null;
  doing: string; settings: Settings; speed: number;
}
const saved = (): Settings => {
  const d: Settings = { quality: 'auto', sound: false, volume: 0.6, motion: 'system', tags: true, labels: true };
  try { return { ...d, ...JSON.parse(localStorage.getItem('le:settings') ?? '{}'), sound: false }; } catch { return d; }
};
export const useUi = create<UiState>(() => ({
  ready: false, progress: null, fatal: null, status: 'local', t: 0, population: 0, towns: [], events: [], history: [], techs: [],
  panel: null, profile: null, building: null, town: 0, following: 0, cinematic: false, ambient: false, hidden: false,
  mine: [], toast: null, caption: '', check: null, doing: '', settings: saved(), speed: 1,
}));
export const setUi = useUi.setState;
let toastN = 0;
export function toast(text: string) { const id = ++toastN; setUi({ toast: { id, text } }); setTimeout(() => { if (useUi.getState().toast?.id === id) setUi({ toast: null }); }, 4200); }
export function setSettings(p: Partial<Settings>) { const settings = { ...useUi.getState().settings, ...p }; setUi({ settings }); try { localStorage.setItem('le:settings', JSON.stringify(settings)); } catch { /* private mode */ } }
