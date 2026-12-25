import { useEffect, useRef } from 'react';
import { Portrait } from '../render/portrait';
import type { Look } from '../sim/types';

/** Drag to turn. */
export function PortraitView({ look, age = 28, className = 'portrait', label }: { look: Look; age?: number; className?: string; label: string }) {
  const host = useRef<HTMLDivElement>(null), p = useRef<Portrait | null>(null), drag = useRef(0);
  useEffect(() => {
    // The canvas is made here rather than in JSX because a disposed WebGL context cannot be reused.
    const c = document.createElement('canvas'); host.current!.append(c);
    try { p.current = new Portrait(c, look); p.current.age = age; p.current.start(); } catch { c.remove(); }
    return () => { p.current?.dispose(); p.current = null; c.remove(); };
  }, []);
  useEffect(() => { if (p.current) { p.current.age = age; p.current.setLook(look, true); } }, [look, age]);
  return <div className={className} ref={host} role="img" aria-label={label} onPointerDown={(e) => { drag.current = e.clientX; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={(e) => { if (!e.buttons || !drag.current) return; p.current?.spin((e.clientX - drag.current) * 0.013); drag.current = e.clientX; }} onPointerUp={() => { drag.current = 0; }} />;
}
