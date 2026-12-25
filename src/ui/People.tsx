import { useEffect, useState } from 'react';
import type { WorldClient } from '../app/world';
import { useUi } from '../app/store';
import { saveCard, shareLink } from '../app/share';
import type { PersonRef } from '../shared/protocol';
import { ERAS } from '../sim/catalog';
import { REG_BASE } from '../sim/types';
import { Panel, Ref, RichText } from './bits';
import { Icon } from './icons';
import { PortraitView } from './PortraitView';

const cap = (s: string) => s && s[0].toUpperCase() + s.slice(1);
function Refs({ list, world }: { list: PersonRef[]; world: WorldClient }) {
  return <>{list.map((r, i) => <span key={r.id}>{i > 0 && ', '}<Ref world={world} to={{ c: r.id, follow: r.alive }} className={r.alive ? 'ref' : 'ref gone'}>{r.name}</Ref></span>)}</>;
}

export function CitizenPanel({ world }: { world: WorldClient }) {
  const p = useUi((s) => s.profile), doing = useUi((s) => s.doing), following = useUi((s) => s.following), mine = useUi((s) => s.mine), status = useUi((s) => s.status);
  const [sure, setSure] = useState(false);
  useEffect(() => setSure(false), [p?.id]);
  if (!p) return null;
  const dead = p.died >= 0, own = mine.find((m) => REG_BASE + m.seq === p.id), on = following === p.id;
  const age = p.age < 1 ? 'Newborn' : `${p.age}`;
  const role = dead ? `Lived ${p.age} years in ${p.settlement}` : p.pending ? `Newly arrived in ${p.settlement}` : `${age}${p.job ? `, ${p.job}` : p.age < 5 ? '' : ', settling in'} in ${p.settlement}`;
  const first = p.name.split(' ')[0];
  return (
    <Panel title={p.name} label={p.name} foot={
      <div className="row">
        {!dead && <button className={on ? 'btn on' : 'btn primary'} aria-pressed={on} onClick={() => world.follow(on ? 0 : p.id)}><Icon name="follow" />{on ? 'Following' : 'Follow'}</button>}
        <button className="btn" onClick={() => void shareLink(world.link('citizen', p.id), `${p.name} of Little Earth`)}><Icon name="share" />Copy link</button>
        <button className="btn" onClick={() => void saveCard(world, p)}><Icon name="card" />Save card</button>
      </div>}>
      <div className="who">
        <PortraitView key={p.id} look={p.look} age={p.age} label={`${p.name}, drag to turn`} />
        <div><p className="role">{role}</p>{!dead && doing && <p className="doing">{doing}</p>}{p.pending && <p className="note">Staying near the square until a home is found, within the hour.</p>}{p.traits.length > 0 && <p className="traits">{cap(p.traits.join(', '))}</p>}</div>
      </div>
      {dead && p.heir && <div className="legacy"><p>{own ? 'Your story here goes on.' : 'The story goes on.'} {p.heir.name} carries the line.</p><button className="btn primary" onClick={() => void world.openCitizen(p.heir!.id, true)}>Meet {p.heir.name.split(' ')[0]}</button></div>}
      {dead && p.reg > 0 && !p.heir && <div className="legacy"><p>The next child born to a neighbour in {p.settlement} will be named in {first}’s memory and carry the line on.</p></div>}
      <dl className="facts">
        {p.lineOf && <><dt>Carries on from</dt><dd><Refs list={[p.lineOf]} world={world} /></dd></>}
        {p.home && !dead && <><dt>Home</dt><dd><Ref world={world} to={{ b: p.home.id }}>{p.home.label}</Ref></dd></>}
        {p.work && !dead && <><dt>Work</dt><dd><Ref world={world} to={{ b: p.work.id }}>{p.work.label}</Ref></dd></>}
        {p.partner && <><dt>Partner</dt><dd><Refs list={[p.partner]} world={world} /></dd></>}
        {p.kids.length > 0 && <><dt>Children</dt><dd><Refs list={p.kids} world={world} /></dd></>}
        {p.parents.length > 0 && <><dt>Parents</dt><dd><Refs list={p.parents} world={world} /></dd></>}
        {p.friends.length > 0 && <><dt>Friends</dt><dd><Refs list={p.friends} world={world} /></dd></>}
        {p.reg > 0 && !dead && <><dt>Family name</dt><dd>{p.family}</dd></>}
      </dl>
      <h3>Life so far</h3>
      <ol className="life">{[...p.log].reverse().map((e, i) => <li key={i} className={e.big ? 'big' : ''}><span className="when">Year {Math.floor(e.t / 12)}</span><span><RichText text={e.text} world={world} /></span></li>)}{!p.log.length && <li><span className="when">Today</span><span>Just stepped off the boat.</span></li>}</ol>
      {p.reg > 0 && own && <div className="fine">{sure ? <p>The character stays, without your name or any link to you. This cannot be undone. <button className="ref bad" onClick={() => void world.forget(own.pid)}>Remove my name</button> <button className="ref" onClick={() => setSure(false)}>Keep it</button></p> : <button className="ref" onClick={() => setSure(true)}>Remove my name from this citizen</button>}</div>}
      {p.reg > 0 && !own && p.pid && status === 'live' && <div className="fine"><button className="ref" onClick={() => void world.report(p.pid!)}>Report this name</button></div>}
    </Panel>
  );
}

export function BuildingPanel({ world }: { world: WorldClient }) {
  const b = useUi((s) => s.building), t = useUi((s) => s.t);
  if (!b) return null;
  const left = b.done - t;
  return (
    <Panel title={b.title} label={b.title}>
      <p className="role">{b.address}</p>
      <p className="traits">{left > 0 ? `Under construction. Ready in about ${Math.max(1, Math.round(left * 30))} minutes.` : `Built in year ${Math.floor(b.done / 12)}, during the ${b.era.toLowerCase()}.`}</p>
      {b.role !== 'open' && <><h3>{b.role === 'home' ? 'Who lives here' : 'Who works here'}</h3>{b.people.length ? <ul className="people">{b.people.map((p) => <li key={p.id}><button className="line" onClick={() => void world.openCitizen(p.id, true)}>{p.name}</button></li>)}</ul> : <p className="note">{left > 0 ? 'Nobody yet.' : b.role === 'home' ? 'Empty, waiting for a family.' : 'Nobody at the moment.'}</p>}</>}
    </Panel>
  );
}

export function TownPanel({ world }: { world: WorldClient }) {
  const id = useUi((s) => s.town), towns = useUi((s) => s.towns), events = useUi((s) => s.events), t = useUi((s) => s.t);
  const s = towns.find((q) => q.id === id); if (!s) return null;
  const own = events.filter((e) => e.s === id && e.t <= t && e.imp >= 2 && (e.kind !== 'death' || e.imp > 2)).sort((a, b) => b.t - a.t).slice(0, 24);
  return (
    <Panel title={s.name} label={s.name} foot={<div className="row"><button className="btn primary" onClick={() => world.engine.goTown(id)}><Icon name="follow" />Go there</button><button className="btn" onClick={() => void shareLink(world.link('town', id), `${s.name}, Little Earth`)}><Icon name="share" />Copy link</button></div>}>
      <p className="role">{cap(ERAS[s.era].settlement)} of {s.pop.toLocaleString()}</p>
      <p className="traits">Founded in year {Math.floor(s.founded / 12)}. Living in the {ERAS[s.era].name.toLowerCase()}{s.hungry > 2 ? ', and short of food' : ''}.</p>
      <h3>History</h3>
      <ol className="life">{own.map((e) => <li key={e.id} className={e.imp > 2 ? 'big' : ''}><span className="when">Year {Math.floor(e.t / 12)}</span><span><RichText text={e.text} world={world} /></span></li>)}</ol>
    </Panel>
  );
}

export function FindPanel({ world }: { world: WorldClient }) {
  const towns = useUi((s) => s.towns), mine = useUi((s) => s.mine);
  const [q, setQ] = useState(''), [hits, setHits] = useState<Awaited<ReturnType<WorldClient['search']>>>([]);
  useEffect(() => { let on = true; const id = setTimeout(() => void world.search(q).then((h) => on && setHits(h)), 120); return () => { on = false; clearTimeout(id); }; }, [q, world]);
  return (
    <Panel title="Find someone" label="Find someone">
      <label className="field"><span>Name</span><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="A citizen’s name" autoFocus autoComplete="off" /></label>
      {q.trim() ? hits.length ? <ul className="people">{hits.map((h) => <li key={h.id}><button className="line" onClick={() => void world.openCitizen(h.id, h.alive)}><b>{h.name}</b><span>{h.visitor ? 'Visitor. ' : ''}{h.note}</span></button></li>)}</ul> : <p className="note">Nobody here goes by that name. Check the spelling, or try the first few letters.</p>
        : <>{mine.length > 0 && <><h3>Yours</h3><ul className="people">{mine.map((m) => <li key={m.pid}><button className="line" onClick={() => void world.openCitizen(REG_BASE + m.seq, true)}><b>{m.name}</b></button></li>)}</ul></>}
          <h3>Places</h3><ul className="people">{[...towns].filter((s) => s.pop > 0).sort((a, b) => b.pop - a.pop).map((s) => <li key={s.id}><button className="line" onClick={() => world.openTown(s.id)}><b>{s.name}</b><span>{cap(ERAS[s.era].settlement)} of {s.pop}</span></button></li>)}</ul></>}
    </Panel>
  );
}

export function Chronicle({ world }: { world: WorldClient }) {
  const events = useUi((s) => s.events), t = useUi((s) => s.t), [all, setAll] = useState(false), [n, setN] = useState(40);
  const list = events.filter((e) => e.t <= t && (all || e.imp >= 2)).sort((a, b) => b.t - a.t || b.id - a.id);
  const years: [number, typeof list][] = []; for (const e of list.slice(0, n)) { const y = Math.floor(e.t / 12); if (years.at(-1)?.[0] !== y) years.push([y, []]); years.at(-1)![1].push(e); }
  return (
    <Panel title="Chronicle" label="World chronicle">
      <div className="seg" role="radiogroup" aria-label="Show">{[['Milestones', false], ['Everything', true]].map(([l, v]) => <button key={String(l)} role="radio" aria-checked={all === v} onClick={() => { setAll(v as boolean); setN(40); }}>{l as string}</button>)}</div>
      {years.map(([y, es]) => <section key={y} className="year"><h3>Year {y}</h3><ol>{es.map((e) => <li key={e.id} className={`ev i${e.imp}`}><RichText text={e.text} world={world} /> <button className="go" onClick={() => { if (world.engine.following) world.follow(0); world.engine.goto(e.x, e.z, 17); }} aria-label="Show where this happened"><Icon name="follow" /></button></li>)}</ol></section>)}
      {!list.length && <p className="note">Nothing worth writing down yet. Give it a moment.</p>}
      {list.length > n && <button className="btn wide" onClick={() => setN(n + 60)}>Read further back</button>}
    </Panel>
  );
}

