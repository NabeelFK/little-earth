import { JoinError } from '../net/registry';
import { setUi, useUi } from './store';

export const SITE_KEY = ((import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined) ?? '').trim();

/** Shows the visitor check and waits for a token. Rejects if the visitor closes it; there is no path that succeeds without a token. */
export function humanCheck(): Promise<string> {
  useUi.getState().check?.cancel();
  return new Promise((resolve, reject) => {
    const check = {
      done: (token: string) => { close(); resolve(token); },
      cancel: () => { close(); reject(new JoinError('You closed the check, so nothing was sent.')); },
    };
    const close = () => { if (useUi.getState().check === check) setUi({ check: null }); };
    setUi({ check });
  });
}
