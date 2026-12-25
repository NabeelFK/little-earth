import { useMemo, useState } from 'react';
import type { WorldClient } from '../app/world';
import { useUi } from '../app/store';
import { nameProblem, NAME_MAX } from '../net/names';
import { TRAITS, TRAIT_NOTES } from '../sim/catalog';
import { LOOK_LIMITS, type Look } from '../sim/types';
import { BOTTOMS, EXTRA_NAMES, HAIR, HAIR_NAMES, HAT_NAMES, SKIN, TOPS } from '../render/bodies';
import { Panel } from './bits';
import { PortraitView } from './PortraitView';

const rnd = (): Look => { const r = (n: number) => Math.floor(Math.random() * n); return { skin: r(LOOK_LIMITS.skin), hair: r(LOOK_LIMITS.hair), hairColor: r(LOOK_LIMITS.hairColor), top: r(LOOK_LIMITS.top), bottom: r(LOOK_LIMITS.bottom), hat: Math.random() < 0.45 ? 0 : r(LOOK_LIMITS.hat), extra: Math.random() < 0.5 ? 0 : r(LOOK_LIMITS.extra) }; };
const COLOR_NAMES: Record<string, string[]> = { skin: ['Fair', 'Light', 'Tan', 'Brown', 'Dark', 'Deep'], hairColor: ['Black', 'Brown', 'Chestnut', 'Honey', 'Blond', 'Red', 'Silver', 'Blue'], top: ['Red', 'Orange', 'Yellow', 'Green', 'Teal', 'Blue', 'Purple', 'Pink', 'Cream', 'Slate'], bottom: ['Navy', 'Brown', 'Grey', 'Khaki', 'Plum', 'Forest'] };

function Swatches({ label, k, colors, look, set }: { label: string; k: keyof Look; colors: string[]; look: Look; set: (l: Look) => void }) {
  return <fieldset className="opt"><legend>{label}</legend><div className="swatches">{colors.map((c, i) => <label key={c} className="sw" style={{ background: c }}><input type="radio" name={k} checked={look[k] === i} onChange={() => set({ ...look, [k]: i })} aria-label={COLOR_NAMES[k][i]} /></label>)}</div></fieldset>;
}
function Choices({ label, k, names, look, set }: { label: string; k: keyof Look; names: string[]; look: Look; set: (l: Look) => void }) {
  return <fieldset className="opt"><legend>{label}</legend><div className="chips">{names.map((n, i) => <label key={n} className="chip"><input type="radio" name={k} checked={look[k] === i} onChange={() => set({ ...look, [k]: i })} /><span>{n}</span></label>)}</div></fieldset>;
}

export function Join({ world }: { world: WorldClient }) {
  const status = useUi((s) => s.status);
  const [look, setLook] = useState(rnd), [name, setName] = useState(''), [traits, setTraits] = useState<number[]>([]), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const problem = useMemo(() => (name.trim() ? nameProblem(name) : null), [name]);
  const toggle = (i: number) => setTraits((t) => (t.includes(i) ? t.filter((v) => v !== i) : t.length < 3 ? [...t, i] : t));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); const p = nameProblem(name); if (p) { setError(p); return; }
    setBusy(true); setError('');
    try { await world.join({ name, look, traits }); } catch (x) { setError((x as Error).message || 'That did not go through. Try again.'); setBusy(false); }
  };
  return (
    <Panel title="Join the world" label="Join the world">
      <form onSubmit={submit} className="join" id="join">
        <div className="join-top">
          <PortraitView look={look} label="Preview of your citizen. Drag to turn." />
          <button type="button" className="btn small" onClick={() => setLook(rnd())}>Surprise me</button>
        </div>
        <label className="field"><span>Name</span><input value={name} onChange={(e) => { setName(e.target.value); setError(''); }} maxLength={NAME_MAX + 4} autoComplete="off" spellCheck={false} placeholder="What should people call you?" aria-invalid={!!(problem || error)} aria-describedby="name-note" /></label>
        <p id="name-note" className={problem || error ? 'note bad' : 'note'} role={error ? 'alert' : undefined}>{error || problem || 'Everyone can see this. Use a nickname, not your full name.'}</p>
        <Swatches label="Skin" k="skin" colors={SKIN} look={look} set={setLook} />
        <Choices label="Hair" k="hair" names={HAIR_NAMES} look={look} set={setLook} />
        <Swatches label="Hair colour" k="hairColor" colors={HAIR} look={look} set={setLook} />
        <Swatches label="Shirt" k="top" colors={TOPS} look={look} set={setLook} />
        <Swatches label="Trousers" k="bottom" colors={BOTTOMS} look={look} set={setLook} />
        <Choices label="Hat" k="hat" names={HAT_NAMES} look={look} set={setLook} />
        <Choices label="Carrying" k="extra" names={EXTRA_NAMES} look={look} set={setLook} />
        <fieldset className="opt"><legend>Personality, up to three</legend><div className="chips">{TRAITS.map((t, i) => <label key={t} className="chip" title={TRAIT_NOTES[t]}><input type="checkbox" checked={traits.includes(i)} disabled={!traits.includes(i) && traits.length >= 3} onChange={() => toggle(i)} /><span>{t}</span></label>)}</div>
          <p className="note">{traits.length ? traits.map((i) => TRAIT_NOTES[TRAITS[i]]).join('. ') + '.' : 'This shapes how they spend their days.'}</p></fieldset>
        <div className="join-go">
          <button className="btn primary wide" disabled={busy || !!problem}>{busy ? 'Finding you a place…' : 'Join the world'}</button>
          <p className="note">{status === 'live' ? 'Your citizen lives on after you close this page. About four years pass there each day.' : status === 'sandbox' ? 'This citizen lives only in this sandbox.' : 'This copy is not connected to the shared world, so your citizen will live in this browser.'} <a className="ref" href="/privacy.html" target="_blank" rel="noopener">Privacy</a></p>
        </div>
      </form>
    </Panel>
  );
}
