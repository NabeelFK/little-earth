import { useEffect, useRef, useState } from 'react';
import { isSandbox, WorldClient } from '../app/world';
import { Ambience } from '../app/audio';
import { savePicture, shareLink } from '../app/share';
import { setSettings, setUi, toast, useUi, type Panel as PanelName, type Status } from '../app/store';
import { formatDate, monthName, MONTHS_PER_YEAR, WEATHER_NAMES, yearOf } from '../shared/time';
import { REG_BASE } from '../sim/types';
import { planYear, SPEEDS, speedLabel, speedNote, TIMETABLE } from '../app/pace';
import type { Label, Quality, Stats } from '../render/engine';
import { Panel } from './bits';
import { Icon } from './icons';
import { HumanCheck } from './HumanCheck';
import { Join } from './Join';
import { BuildingPanel, Chronicle, CitizenPanel, FindPanel, TownPanel } from './People';

const STATUS: Record<Status, [string, string]> = {
  live: ['Live', 'You are watching the shared world. Everyone sees the same people in the same places.'],
  offline: ['Reconnecting', 'The shared world cannot be reached right now. Time keeps passing here, and newcomers will appear once the connection is back.'],
  local: ['On this device', 'This copy is not connected to the shared world. It runs on the same clock, but citizens you add stay in this browser.'],
  sandbox: ['Sandbox', 'A private world with adjustable time. Nothing here touches the shared world.'],
};

/** Labels move every frame, so they bypass React entirely. */
function useLabels(world: WorldClient | null) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!world) return; const live = new Map<string, HTMLButtonElement>();
    world.engine.onLabels = (ls: Label[]) => {
      const h = host.current; if (!h) return; const seen = new Set<string>(); const st = useUi.getState(), show = !st.ambient && !st.hidden;
      for (const l of ls) {
        if (!show && l.kind !== 'follow') continue; if (l.kind === 'town' && !st.settings.labels) continue; seen.add(l.key);
        let el = live.get(l.key); if (!el) { el = document.createElement('button'); el.tabIndex = -1; el.onclick = () => (l.key[0] === 's' ? world.openTown(l.id) : void world.openCitizen(l.id, true)); h.append(el); live.set(l.key, el); }
        const cls = `tag ${l.kind}${world.engine.mine.has(l.id) && l.key[0] !== 's' ? ' own' : ''}`; if (el.className !== cls) el.className = cls; const tx = l.sub ? `${l.text}\n${l.sub}` : l.text; if (el.dataset.t !== tx) { el.dataset.t = tx; el.textContent = l.text; if (l.sub) { const s = document.createElement('span'); s.textContent = l.sub; el.append(s); } }
        el.style.transform = `translate(${l.x.toFixed(1)}px, ${l.y.toFixed(1)}px) translate(-50%, -100%)`;
      }
      for (const [k, el] of live) if (!seen.has(k)) { el.remove(); live.delete(k); }
    };
    return () => { world.engine.onLabels = null; live.forEach((e) => e.remove()); };
  }, [world]);
  return host;
}

function Sign({ world }: { world: WorldClient }) {
  const t = useUi((s) => Math.floor(s.t)), population = useUi((s) => s.population), added = useUi((s) => s.added), status = useUi((s) => s.status), mine = useUi((s) => s.mine), panel = useUi((s) => s.panel);
  const [open, setOpen] = useState(false), me = mine[0], [word, note] = STATUS[status];
  const [kind, setKind] = useState(world.engine.sky.kind); useEffect(() => { const id = setInterval(() => setKind(world.engine.sky.kind), 2000); return () => clearInterval(id); }, [world]);
  return (
    <div className="post">
      <button className="plate brand" onClick={() => { world.follow(0); if (useUi.getState().cinematic) world.tour(false); world.engine.overview(); }} title="See the whole world"><h1>Little Earth</h1></button>
      <div className="plate facts-plate">
        <p className="date">{monthName(t)}, year {yearOf(t)}</p>
        <p className="wx">{WEATHER_NAMES[kind]}</p>
        <p className="pop"><b>{population.toLocaleString()}</b> people</p>
        {added !== null && <p className="added">{added.toLocaleString()} {added === 1 ? 'citizen' : 'citizens'} added by visitors</p>}
        <button className={`lamp ${status}`} aria-expanded={open} onClick={() => setOpen(!open)}><i />{word}</button>
        {open && <p className="lamp-note">{note}{added !== null && ' The visitor count covers every citizen ever added, including those who have since died.'}</p>}
      </div>
      {me ? <button className="arrow" onClick={() => void world.openCitizen(REG_BASE + me.seq, true)}>Find {me.name}</button> : <button className="arrow" aria-expanded={panel === 'join'} onClick={() => setUi({ panel: 'join' })}>Join the world</button>}
    </div>
  );
}

const B = ({ icon, label, on, act }: { icon: string; label: string; on?: boolean; act: () => void }) => <button className="tool" aria-label={label} title={label} aria-pressed={on} onClick={act}><Icon name={icon} /></button>;
function Tools({ world, audio }: { world: WorldClient; audio: Ambience }) {
  const panel = useUi((s) => s.panel), cinematic = useUi((s) => s.cinematic), settings = useUi((s) => s.settings);
  const flip = (p: PanelName) => setUi({ panel: panel === p ? null : p }), rig = world.engine.rig;
  return (
    <div className="tools">
      <div className="tray view" role="group" aria-label="View">
        <B icon="plus" label="Zoom in" act={() => rig.zoom(0.7)} /><B icon="minus" label="Zoom out" act={() => rig.zoom(1.4)} /><B icon="left" label="Turn left" act={() => rig.rotate(-Math.PI / 4)} /><B icon="right" label="Turn right" act={() => rig.rotate(Math.PI / 4)} />
      </div>
      <div className="tray" role="group" aria-label="World">
        <B icon="find" label="Find someone" on={panel === 'find'} act={() => flip('find')} />
        <B icon="book" label="Chronicle" on={panel === 'chronicle'} act={() => flip('chronicle')} />
        <B icon="clock" label="Time in Little Earth" on={panel === 'time'} act={() => flip('time')} />
        <B icon="tour" label="Camera tour" on={cinematic} act={() => world.tour(!cinematic)} />
        <B icon={settings.sound ? 'soundOn' : 'soundOff'} label="Sound" on={settings.sound} act={() => { const on = !settings.sound; setSettings({ sound: on }); if (on) void audio.start(settings.volume); else audio.stop(); }} />
        <B icon="settings" label="Settings" on={panel === 'settings'} act={() => flip('settings')} />
        <B icon="ambient" label="Ambient mode" act={() => enterAmbient(world)} />
      </div>
    </div>
  );
}
export function enterAmbient(world: WorldClient) { setUi({ ambient: true, panel: null }); world.tour(true); void document.documentElement.requestFullscreen?.().catch(() => { /* not allowed: ambient still works in the page */ }); }
function leaveAmbient(world: WorldClient) { setUi({ ambient: false }); world.tour(false); if (document.fullscreenElement) void document.exitFullscreen(); }

function SettingsPanel({ world, audio }: { world: WorldClient; audio: Ambience }) {
  const s = useUi((u) => u.settings), [st, setSt] = useState<Stats | null>(null), [perf, setPerf] = useState(false);
  useEffect(() => { if (!perf) return; const id = setInterval(() => setSt(world.engine.stats()), 700); return () => clearInterval(id); }, [perf, world]);
  const pick = <T extends string>(label: string, val: T, opts: [T, string][], on: (v: T) => void) => <fieldset className="opt"><legend>{label}</legend><div className="chips">{opts.map(([v, l]) => <label key={v} className="chip"><input type="radio" name={label} checked={val === v} onChange={() => on(v)} /><span>{l}</span></label>)}</div></fieldset>;
  return (
    <Panel title="Settings" label="Settings">
      {pick<Quality>('Picture quality', s.quality, [['auto', 'Automatic'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], (quality) => { setSettings({ quality }); world.engine.setQuality(quality); })}
      {pick('Motion', s.motion, [['system', 'Match my device'], ['reduced', 'Reduced'], ['full', 'Full']], (motion) => setSettings({ motion }))}
      <label className="field"><span>Sound volume</span><input type="range" min="0" max="1" step="0.05" value={s.volume} onChange={(e) => { const volume = Number(e.target.value); setSettings({ volume }); if (s.sound) audio.volume(volume); }} /></label>
      <fieldset className="opt"><legend>Show</legend><div className="chips"><label className="chip"><input type="checkbox" checked={s.labels} onChange={(e) => setSettings({ labels: e.target.checked })} /><span>Place names</span></label><label className="chip"><input type="checkbox" checked={s.tags} onChange={(e) => { setSettings({ tags: e.target.checked }); world.engine.tags = e.target.checked; }} /><span>Visitors’ names</span></label></div></fieldset>
      <h3>Share this view</h3>
      <div className="row"><button className="btn" onClick={() => void savePicture(world)}><Icon name="camera" />Save picture</button><button className="btn" onClick={() => void shareLink(world.link('view'), 'Little Earth')}><Icon name="share" />Copy link</button></div>
      <h3>Shortcuts</h3>
      <dl className="keys"><dt>Drag, or W A S D</dt><dd>Move</dd><dt>Scroll, or + and −</dt><dd>Zoom</dd><dt>Right-drag, or Q and E</dt><dd>Turn</dd><dt>/</dt><dd>Find someone</dd><dt>C</dt><dd>Chronicle</dd><dt>T</dt><dd>Camera tour</dd><dt>F</dt><dd>Ambient mode</dd><dt>H</dt><dd>Hide everything</dd></dl>
      <div className="row"><button className="btn" onClick={() => setUi({ hidden: true, panel: null })}><Icon name="hide" />Hide everything</button>{!isSandbox && <a className="btn" href="?sandbox">Open a sandbox</a>}{isSandbox && <a className="btn" href="./">Leave the sandbox</a>}</div>
      <div className="fine links"><a className="ref" href="/privacy.html" target="_blank" rel="noopener">Privacy</a><a className="ref" href="https://github.com/NabeelFK/little-earth" target="_blank" rel="noopener noreferrer" aria-label="Source code on GitHub, opens in a new tab"><Icon name="code" />Source code</a></div>
      <div className="fine"><button className="ref" onClick={() => setPerf(!perf)}>{perf ? 'Hide drawing details' : 'Drawing details'}</button>{perf && st && <p className="note">{st.fps} frames a second at {st.tier} quality. {st.calls} draw calls, {(st.tris / 1e6).toFixed(2)} million triangles, {st.people} people in view{st.heap ? `, ${st.heap} MB of memory` : ''}.</p>}</div>
    </Panel>
  );
}

function SandboxBar({ world }: { world: WorldClient }) {
  const speed = useUi((s) => s.speed), jump = useUi((s) => s.jump), t = useUi((s) => s.t), [year, setYear] = useState(''), first = useRef<HTMLButtonElement>(null), was = useRef(false);
  // The stop button takes the place of the one that was pressed, and gives focus back when it goes.
  useEffect(() => { if (was.current && !jump && document.activeElement === document.body) first.current?.focus({ preventScroll: true }); was.current = !!jump; }, [jump]);
  const plan = planYear(year, t), back = 'restart' in plan;
  const go = () => { if ('say' in plan) toast(plan.say); else if ('restart' in plan) location.assign(`?sandbox&year=${plan.restart}`); else { world.jump(plan.to); setYear(''); } };
  return (
    <div className="timebar" role="group" aria-label="Sandbox time">
      <div className="speeds" role="radiogroup" aria-label="Speed">{SPEEDS.map((v) => <button key={v} role="radio" aria-checked={speed === v} aria-label={v ? `${speedLabel(v)}, ${speedNote(v)}` : 'Pause'} title={v ? speedNote(v) : undefined} disabled={!!jump} onClick={() => world.setSpeed(v)}>{speedLabel(v)}</button>)}</div>
      {jump ? <div className="jumps"><progress aria-label="Jump progress" max={jump.to - jump.from} value={jump.at - jump.from} /><span className="at">Year {yearOf(jump.at).toLocaleString('en')} of {yearOf(jump.to).toLocaleString('en')}</span><button autoFocus onClick={() => world.stopJump()}>Stop here</button></div>
        : <form className="jumps" onSubmit={(e) => { e.preventDefault(); go(); }}>{[1, 10, 100].map((y) => <button key={y} type="button" ref={y === 1 ? first : undefined} aria-label={`Jump ahead ${y} year${y > 1 ? 's' : ''}`} onClick={() => world.jump(world.time() + y * MONTHS_PER_YEAR)}>+{y}{y === 1 ? ' year' : ''}</button>)}<input inputMode="numeric" maxLength={6} aria-label="Go to year" placeholder="Go to year" value={year} onChange={(e) => setYear(e.target.value)} /><button title={back ? 'Replays history from the beginning. Citizens you added to this sandbox are cleared.' : undefined}>{back ? 'Restart there' : 'Go'}</button></form>}
    </div>
  );
}

function TimePanel() {
  const speed = useUi((s) => s.speed), jump = useUi((s) => s.jump);
  return (
    <Panel title="Time in Little Earth" label="Time in Little Earth">
      <p>Time moves faster here, and it never waits. People go on working, marrying and building even when nobody is visiting.</p>
      {isSandbox && <div className="legacy"><p><b>This sandbox is {jump ? 'jumping ahead' : speed ? `running at ${speedLabel(speed)}` : 'paused'}.</b>{!jump && speed ? ` That is ${speedNote(speed)}.` : ''} Its controls never affect the public world, which always keeps the pace below.</p></div>}
      <table className="spans"><thead><tr><th scope="col">Real time</th><th scope="col">{isSandbox ? 'Public world' : 'Little Earth'}</th></tr></thead><tbody>{TIMETABLE.map(([real, here]) => <tr key={real}><th scope="row">{real}</th><td>{here}</td></tr>)}</tbody></table>
    </Panel>
  );
}

export function App() {
  const canvas = useRef<HTMLCanvasElement>(null), [world, setWorld] = useState<WorldClient | null>(null), [audio, setAudio] = useState<Ambience | null>(null);
  const { ready, progress, fatal, panel, ambient, hidden, toast, caption, cinematic, following, t, settings } = useUi(), [awake, setAwake] = useState(false);
  const labels = useLabels(world);
  useEffect(() => {
    let w: WorldClient; try { w = new WorldClient(canvas.current!); } catch (e) { console.error(e); setUi({ fatal: 'Little Earth needs WebGL 2 to draw. Turn on hardware acceleration in your browser settings, or try another browser.' }); return; }
    const a = new Ambience(w); setWorld(w); setAudio(a); w.engine.tags = useUi.getState().settings.tags; w.engine.setQuality(useUi.getState().settings.quality);
    if (import.meta.env.DEV || isSandbox) (window as unknown as { le: WorldClient }).le = w;
    return () => { a.dispose(); w.dispose(); };
  }, []);
  useEffect(() => { const mq = matchMedia('(prefers-reduced-motion: reduce)'), f = () => { const r = settings.motion === 'reduced' || (settings.motion === 'system' && mq.matches); world?.engine.setReduced(r); document.documentElement.dataset.motion = r ? 'reduced' : 'full'; }; f(); mq.addEventListener('change', f); return () => mq.removeEventListener('change', f); }, [world, settings.motion]);
  useEffect(() => {
    if (!world) return;
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement, typing = /INPUT|TEXTAREA|SELECT/.test(el.tagName) && !['radio', 'checkbox', 'range'].includes((el as HTMLInputElement).type), u = useUi.getState();
      if (e.key === 'Escape') { if (u.check) u.check.cancel(); else if (u.ambient) leaveAmbient(world); else if (u.hidden) setUi({ hidden: false }); else if (u.panel) setUi({ panel: null }); else if (u.following) world.follow(0); else if (u.cinematic) world.tour(false); return; }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return; const k = e.key.toLowerCase(), flip = (p: PanelName) => setUi({ panel: u.panel === p ? null : p, hidden: false });
      if (k === '/') { e.preventDefault(); flip('find'); } else if (k === 'c') flip('chronicle'); else if (k === 't') world.tour(!u.cinematic); else if (k === 'f') { if (u.ambient) leaveAmbient(world); else enterAmbient(world); } else if (k === 'h') setUi({ hidden: !u.hidden, panel: null });
    };
    const fs = () => { if (!document.fullscreenElement && useUi.getState().ambient) leaveAmbient(world); };
    addEventListener('keydown', key); document.addEventListener('fullscreenchange', fs); return () => { removeEventListener('keydown', key); document.removeEventListener('fullscreenchange', fs); };
  }, [world]);
  useEffect(() => { if (!ambient && !hidden) { setAwake(false); return; } let id = 0; const wake = () => { setAwake(true); clearTimeout(id); id = window.setTimeout(() => setAwake(false), 2600); }; wake(); addEventListener('pointermove', wake); addEventListener('pointerdown', wake); return () => { clearTimeout(id); removeEventListener('pointermove', wake); removeEventListener('pointerdown', wake); }; }, [ambient, hidden]);
  // Keep the subject in the middle of the part of the screen a panel leaves free.
  useEffect(() => { if (!world) return; const fit = () => { const r = document.querySelector('.panel')?.getBoundingClientRect(), wide = innerWidth > 720; world.engine.rig.inset = r ? { x: wide ? (innerWidth - r.left) / innerWidth : 0, y: wide ? 0 : (innerHeight - r.top) / innerHeight } : { x: 0, y: 0 }; }; fit(); addEventListener('resize', fit); return () => removeEventListener('resize', fit); }, [world, panel, ambient, hidden]);
  const quiet = ambient || hidden;
  return (
    <main className={`app${quiet ? ' quiet' : ''}${quiet && !awake ? ' asleep' : ''}${panel ? ' has-panel' : ''}`}>
      <div className="stage"><canvas ref={canvas} tabIndex={0} aria-label="Little Earth, a miniature world seen from above. Use W A S D to move, Q and E to turn, plus and minus to zoom." /></div>
      <div className="labels" ref={labels} aria-hidden="true" />
      <div className={`veil${ready ? ' gone' : ''}`} aria-hidden={ready}><div className="plate brand"><h1>Little Earth</h1></div><p>{fatal ?? (progress ? `Catching up on ${progress.of} years of history. Year ${progress.year}.` : 'Waking the world up.')}</p></div>
      {ready && world && audio && !quiet && <><Sign world={world} /><Tools world={world} audio={audio} />{isSandbox && <SandboxBar world={world} />}</>}
      {ready && world && audio && !quiet && <>{panel === 'join' && <Join world={world} />}{panel === 'citizen' && <CitizenPanel world={world} />}{panel === 'building' && <BuildingPanel world={world} />}{panel === 'town' && <TownPanel world={world} />}{panel === 'find' && <FindPanel world={world} />}{panel === 'chronicle' && <Chronicle world={world} />}{panel === 'time' && <TimePanel />}{panel === 'settings' && <SettingsPanel world={world} audio={audio} />}</>}
      {ready && cinematic && caption && <p className="caption" key={caption}>{caption}</p>}
      {ready && world && !quiet && !!following && panel !== 'citizen' && <button className="unfollow" onClick={() => world.follow(0)}>Stop following {world.engine.citizen(following)?.name}</button>}
      {ready && world && quiet && <div className="quiet-bar"><span className="mark">Little Earth</span><span>{formatDate(t)}</span><button onClick={() => (ambient ? leaveAmbient(world) : setUi({ hidden: false }))}>{ambient ? 'Leave ambient mode' : 'Show controls'}</button></div>}
      <HumanCheck />
      <div className="toast-host" role="status">{toast && <p className="toast" key={toast.id}>{toast.text}</p>}</div>
    </main>
  );
}
