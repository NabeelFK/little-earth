import { useEffect, useRef, useState } from 'react';
import { SITE_KEY } from '../app/check';
import { useUi } from '../app/store';
import { startCheck, type Problem } from '../net/turnstile';

type Check = NonNullable<ReturnType<typeof useUi.getState>['check']>;

/** Most visitors pass without doing anything, so the card waits a moment before it appears. */
function Card({ check }: { check: Check }) {
  const slot = useRef<HTMLDivElement>(null), card = useRef<HTMLElement>(null), [attempt, setAttempt] = useState(0), [asking, setAsking] = useState(false), [problem, setProblem] = useState<Problem | null>(null);
  useEffect(() => {
    setAsking(false); setProblem(null);
    // A fresh element each time: a removed widget cannot be rendered into again safely.
    const el = document.createElement('div'); slot.current!.append(el);
    const stop = startCheck(el, SITE_KEY, { token: check.done, interactive: () => setAsking(true), problem: setProblem });
    return () => { stop(); el.remove(); };
  }, [attempt, check]);
  useEffect(() => { if (asking || problem) card.current?.focus({ preventScroll: true }); }, [asking, problem]);
  useEffect(() => { const back = document.activeElement as HTMLElement | null; return () => { if (back?.isConnected) back.focus({ preventScroll: true }); }; }, []);
  return (
    <section className={`check${asking || problem ? ' now' : ''}`} role="dialog" aria-label="Visitor check" tabIndex={-1} ref={card}>
      <p role="status">{problem ? problem.text : asking ? 'One quick check that you are a person.' : 'Checking that you are a person…'}</p>
      <div className="check-slot" ref={slot} hidden={!!problem} />
      <div className="row">
        {problem?.retry && <button className="btn primary" onClick={() => setAttempt((n) => n + 1)}>Try again</button>}
        <button className="btn" onClick={check.cancel}>{problem && !problem.retry ? 'Close' : 'Cancel'}</button>
      </div>
    </section>
  );
}
export function HumanCheck() { const check = useUi((s) => s.check); return check && <Card check={check} />; }
