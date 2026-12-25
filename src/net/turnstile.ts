/**
 * Cloudflare Turnstile, loaded only at the moment someone starts an anonymous session.
 * Watching the world never requests anything from here.
 */
const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=leTurnstileReady';
const LOAD_MS = 15_000, RUN_MS = 30_000;

interface Api { render(el: HTMLElement, o: Record<string, unknown>): string; remove(id: string): void }
type Host = Window & { turnstile?: Api; leTurnstileReady?: () => void };

export interface Problem { text: string; retry: boolean }
export interface CheckEvents { token(t: string): void; interactive(): void; problem(p: Problem): void }

let loading: Promise<Api> | null = null;
function load(): Promise<Api> {
  const w = window as Host;
  if (w.turnstile) return Promise.resolve(w.turnstile);
  return (loading ??= new Promise<Api>((resolve, reject) => {
    const s = document.createElement('script');
    const fail = () => { clearTimeout(timer); s.remove(); loading = null; reject(new Error('blocked')); };
    const timer = setTimeout(fail, LOAD_MS);
    w.leTurnstileReady = () => { clearTimeout(timer); if (w.turnstile) resolve(w.turnstile); else fail(); };
    s.src = SCRIPT; s.async = true; s.onerror = fail; document.head.append(s);
  }));
}

/** Codes from developers.cloudflare.com/turnstile/troubleshooting/client-side-errors/error-codes */
export function explain(code: string): Problem {
  if (/^(1101|110200|40002|400070)/.test(code)) return { text: 'The visitor check is not set up for this address, which only the site’s owner can fix. You can still watch.', retry: false };
  if (code === '200100') return { text: 'Your device’s clock looks wrong. Correct it, then try again.', retry: true };
  if (code === '200500') return { text: 'The visitor check was blocked. Allow challenges.cloudflare.com, then try again.', retry: true };
  if (code === '110600' || code === '110620') return { text: 'The check ran out of time.', retry: true };
  return { text: 'The check did not go through. If it keeps failing, try another browser or turn off your VPN.', retry: true };
}

/** Runs one check inside `el`. Returns a function that stops it and removes the widget. */
export function startCheck(el: HTMLElement, sitekey: string, on: CheckEvents): () => void {
  let over = false, id: string | undefined, api: Api | undefined, timer = 0;
  const stop = () => { over = true; clearTimeout(timer); if (id !== undefined) { api?.remove(id); id = undefined; } };
  const fail = (p: Problem) => { if (over) return; stop(); on.problem(p); };
  load().then((a) => {
    if (over) return;
    api = a;
    timer = window.setTimeout(() => fail(explain('110600')), RUN_MS);
    id = a.render(el, {
      sitekey, action: 'join', theme: 'light', size: innerWidth < 356 ? 'compact' : 'flexible',
      appearance: 'interaction-only', 'response-field': false,
      // Failures are shown with a button, so nothing loops in the background.
      retry: 'never', 'refresh-expired': 'never', 'refresh-timeout': 'never',
      callback: (t: string) => { if (over) return; clearTimeout(timer); over = true; on.token(t); },
      'before-interactive-callback': () => { clearTimeout(timer); if (!over) on.interactive(); },
      'error-callback': (code: unknown) => { fail(explain(String(code))); return true; },
      'expired-callback': () => fail(explain('110600')),
      'timeout-callback': () => fail(explain('110620')),
      'unsupported-callback': () => fail({ text: 'This browser cannot run the visitor check. Try a current version of another browser.', retry: false }),
    });
  }).catch(() => fail(explain('200500')));
  return () => { stop(); };
}
