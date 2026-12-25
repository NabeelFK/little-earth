/**
 * Serves a production build with Cloudflare's own local runtime and checks what the hosted site will do.
 * Uses a made-up Supabase address answered inside the browser, so nothing here reaches a real project. npm run test:worker (Node 22.19+)
 */
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const PORT = 5193, base = `http://localhost:${PORT}`, OUT = '.shots/dist-worker', API = 'https://stub-project.supabase.co';
const [a, b] = process.versions.node.split('.').map(Number); if (a < 22 || (a === 22 && b < 19)) { console.error(`Wrangler needs Node 22.19 or newer. This is ${process.version}.`); process.exit(1); }
const env = { ...process.env, VITE_SUPABASE_URL: API, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_stub', VITE_TURNSTILE_SITE_KEY: process.env.LE_SITE_KEY ?? '1x00000000000000000000AA', WRANGLER_SEND_METRICS: 'false' };
execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', OUT, '--emptyOutDir'], { env, stdio: 'ignore' });
const srv = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', '--assets', OUT, '--port', String(PORT), '--show-interactive-dev-session=false'], { env, stdio: 'pipe' }); let log = ''; for (const s of [srv.stdout, srv.stderr]) s.on('data', (d) => (log += d));
let failed = 0; const ok = (n, p, note = '') => { console.log(`${p ? 'pass' : 'FAIL'}  ${n}${note ? `  (${note})` : ''}`); if (!p) failed++; };
let browser;
try {
  for (let i = 0; ; i++) { try { await fetch(base); break; } catch { if (i > 100) throw new Error(`wrangler did not start\n${log.slice(-1500)}`); await new Promise((r) => setTimeout(r, 300)); } }
  const page = await fetch(`${base}/?sandbox&month=12&c=abc`), html = await page.text(), asset = html.match(/\/assets\/[^"]+\.js/)[0], js = await fetch(base + asset);
  ok('serves the page whatever the query', page.status === 200 && html.includes('id="root"'));
  const meta = (k) => html.match(new RegExp(`(?:property|rel)="${k}" (?:content|href)="([^"]+)"`))?.[1] ?? '', site = `https://${JSON.parse(readFileSync('wrangler.jsonc', 'utf8').replace(/^\s*\/\/.*$/gm, '')).name}.littleearth.workers.dev/`;
  ok('names the address it will be deployed to', meta('canonical') === site && meta('og:url') === site && meta('og:image') === `${site}og.jpg` && (await fetch(`${base}/og.jpg`)).ok, site);
  ok('sends the security headers', page.headers.get('content-security-policy')?.includes('challenges.cloudflare.com') && page.headers.get('x-content-type-options') === 'nosniff');
  ok('lets browsers keep hashed files, not the page', /immutable/.test(js.headers.get('cache-control')) && !/immutable/.test(page.headers.get('cache-control') ?? ''), page.headers.get('cache-control') ?? '');
  const lost = await fetch(`${base}/assets/gone.js`); ok('a missing file is a real 404', lost.status === 404 && (await lost.text()).includes('Nothing lives here'));
  ok('the privacy notice opens', (await (await fetch(`${base}/privacy.html`)).text()).includes('Your browser is your key')); ok('build settings are not served', (await fetch(`${base}/_headers`)).status === 404);

  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
  const problems = [], people = [], asked = { '/': 0 }; let tokens = [];
  const open = async (path) => { const p = await (await browser.newContext({ viewport: { width: 1200, height: 750 } })).newPage(); p.on('console', (m) => { if (/Content Security|Refused to/i.test(m.text())) problems.push(m.text().slice(0, 200)); });
    await p.route(`${API}/**`, async (r) => { asked[path] = (asked[path] ?? 0) + 1; const q = r.request(), cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }; if (q.method() === 'OPTIONS') return r.fulfill({ status: 200, headers: cors }); const name = new URL(q.url()).pathname.split('/').pop(), d = q.postDataJSON() ?? {}, send = (v) => r.fulfill({ status: 200, headers: cors, json: v });
      if (name === 'signup') { tokens.push(d.gotrue_meta_security?.captcha_token); const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', is_anonymous: true, app_metadata: {}, user_metadata: {}, created_at: '' }; return send({ access_token: `h.${Buffer.from(JSON.stringify({ sub: user.id, exp: 4e9 })).toString('base64url')}.s`, refresh_token: 'r', token_type: 'bearer', expires_in: 1e8, expires_at: 4e9, user }); }
      if (name === 'world_clock') return send({ seed: 4207, epoch_ms: Date.UTC(2026, 9, 28), month_ms: 1800000, now_ms: Date.now() }); if (name === 'citizens_since') return send(people.filter((x) => x.seq > d.p_seq)); if (name === 'hidden_names') return send([]); if (name === 'my_citizens') return send(people);
      if (name === 'join_world') { const x = { seq: 1, pid: 'person1', at_ms: Date.now(), name: d.p_name, look: d.p_look, traits: d.p_traits }; people.push(x); return send(x); } return send(null); });
    await p.goto(base + path); await p.waitForSelector('.post', { timeout: 60000 }); return p; };
  const [live, sand] = await Promise.all([open('/'), open('/?sandbox&year=3')]);
  ok('the shared world runs under the security policy', (await live.textContent('.lamp')) === 'Live'); ok('the sandbox works', (await sand.textContent('.lamp')) === 'Sandbox' && (await sand.locator('.timebar').count()) === 1);
  await sand.click('[aria-label="Jump ahead 10 years"]'); await sand.waitForFunction(() => window.le.time() > 150 && document.querySelector('.jumps input'), null, { timeout: 40000 }); await sand.click('.arrow'); await sand.fill('#join input[autocomplete=off]', 'Sandy'); await sand.click('#join .primary'); await sand.waitForSelector('.panel h2:text("Sandy")', { timeout: 20000 });
  ok('the sandbox never contacts the shared world, even to jump or join', !asked['/?sandbox&year=3'] && asked['/'] > 0, `${asked['/']} requests from the shared page`);
  await live.click('.arrow'); await live.fill('#join input[autocomplete=off]', 'Juniper'); await live.click('#join .primary');
  await live.waitForSelector('.tag.follow, .check .primary', { timeout: 40000 }); await live.screenshot({ path: '.shots/worker-joined.png' });
  ok('joining passes Cloudflare’s real widget, using its test key', people.length === 1 && !!tokens[0], tokens[0] ? 'token received' : await live.textContent('.check').catch(() => 'no check'));
  ok('nothing was blocked by the security policy', problems.length === 0, [...new Set(problems)].slice(0, 3).join(' | '));
} catch (e) { ok('run finished', false, e.message); }
await browser?.close();
if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(srv.pid), '/t', '/f'], { stdio: 'ignore' }); } catch { /* already gone */ } } else srv.kill();
console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
