import { useEffect, useRef, type ReactNode } from 'react';
import type { Rich } from '../shared/protocol';
import { isSandbox, type WorldClient } from '../app/world';
import { setUi } from '../app/store';
import { Icon } from './icons';

export function Panel({ title, onClose = () => setUi({ panel: null }), children, foot, label }: { title: ReactNode; onClose?: () => void; children: ReactNode; foot?: ReactNode; label: string }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { const back = document.activeElement as HTMLElement | null; ref.current?.focus({ preventScroll: true }); return () => { if (back?.isConnected) back.focus({ preventScroll: true }); }; }, []);
  return (
    <section className="panel" role="dialog" aria-label={label} tabIndex={-1} ref={ref}>
      <header className="panel-head"><h2>{title}</h2><button className="x" onClick={onClose} aria-label="Close"><Icon name="close" /></button></header>
      <div className="panel-body">{children}</div>
      {foot && <footer className="panel-foot">{foot}</footer>}
    </section>
  );
}

type Target = { c: number; follow?: boolean } | { s: number } | { b: number };
/** A real link, so it wraps like text, opens in a new tab, and can be copied. A plain click stays in the page. */
export function Ref({ to, world, children, className = 'ref' }: { to: Target; world: WorldClient; children: ReactNode; className?: string }) {
  const q = new URLSearchParams(isSandbox ? location.search : ''); for (const k of ['p', 's', 'b', 'c', 'at', 'tour', 'ambient']) q.delete(k);
  q.set('c' in to ? 'p' : 's' in to ? 's' : 'b', String('c' in to ? to.c : 's' in to ? to.s : to.b));
  return <a className={className} href={`?${q}`} onClick={(e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); e.stopPropagation();
    if ('c' in to) void world.openCitizen(to.c, to.follow ?? true); else if ('s' in to) world.openTown(to.s); else void world.openBuilding(to.b, true);
  }}>{children}</a>;
}

/** Chronicle and life-story text with people and places as links. */
export function RichText({ text, world }: { text: Rich; world: WorldClient }) {
  return <>{text.map((p, i) => typeof p === 'string' ? p : <Ref key={i} world={world} to={'c' in p ? { c: p.c } : 's' in p ? { s: p.s } : { b: p.b }}>{p.label}</Ref>)}</>;
}
