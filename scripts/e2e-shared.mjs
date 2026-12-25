/** Two browsers, one stand-in for the hosted API. Checks that visitors see the same world. npm run test:shared */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { chromium } from 'playwright-core';

const API = 5391, WEB = 5197, EPOCH = Date.UTC(2026, 9, 28), people = []; let down = false, users = 0;
const api = createServer((q, s) => {
  s.setHeader('access-control-allow-origin', '*'); s.setHeader('access-control-allow-headers', '*'); s.setHeader('access-control-allow-methods', '*');
  if (q.method === 'OPTIONS') return s.end(); if (down) { q.socket.destroy(); return; }
  let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => {
    const name = q.url.split('?')[0].split('/').pop(), a = b ? JSON.parse(b) : {}, who = Number((q.headers.authorization ?? '').split('u')[1]?.[0] ?? 0), send = (v, c = 200) => { s.writeHead(c, { 'content-type': 'application/json' }); s.end(JSON.stringify(v)); };
    if (name === 'signup') { if (!String(a.gotrue_meta_security?.captcha_token ?? '').startsWith('good-')) return send({ code: 400, error_code: 'captcha_failed', msg: 'captcha protection: request disallowed' }, 400); const n = ++users, user = { id: `00000000-0000-4000-8000-00000000000${n}`, aud: 'authenticated', is_anonymous: true, app_metadata: {}, user_metadata: {}, created_at: '' }; return send({ access_token: `h.${Buffer.from(JSON.stringify({ sub: user.id, exp: 4e9 })).toString('base64url')}.u${n}`, refresh_token: 'r', token_type: 'bearer', expires_in: 1e8, expires_at: 4e9, user }); }
    if (name === 'world_clock') return send({ seed: 4207, epoch_ms: EPOCH, month_ms: 1800000, now_ms: Date.now() });
    if (name === 'citizens_since') return send(people.filter((p) => p.seq > a.p_seq)); if (name === 'hidden_names') return send([]);
    if (name === 'my_citizens') return send(people.filter((p) => p.who === who)); if (name === 'join_world') { const r = { seq: people.length + 1, pid: `person${people.length + 1}`, at_ms: Date.now(), name: a.p_name, look: a.p_look, traits: a.p_traits, who }; people.push(r); return send(r); }
    send(null);
  });
}).listen(API);
const web = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(WEB), '--strictPort', '--mode', 'shared-test'], { stdio: 'pipe', env: { ...process.env, VITE_SUPABASE_URL: `http://localhost:${API}`, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_local_stub', VITE_TURNSTILE_SITE_KEY: 'stub-site-key' } });
web.stderr.on('data', (d) => console.log(String(d))); web.stdout.resume(); web.on('exit', (c) => console.log('server stopped', c));
let failed = 0; const ok = (n, p, note = '') => { console.log(`${p ? 'pass' : 'FAIL'}  ${n}${note ? `  (${note})` : ''}`); if (!p) failed++; };
for (let i = 0; i < 60; i++) { try { await fetch(`http://localhost:${WEB}`); break; } catch { await new Promise((r) => setTimeout(r, 250)); } }
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
// A stand-in for Turnstile, so each outcome can be chosen. mode: pass, fail, ask, refuse (server says no), blocked.
let mode = 'pass', scripts = 0, given = 0;
const TURNSTILE = `window.turnstile = { render(el, o) { window.__ts = o; el.innerHTML = '<button type="button" class="stub">I am a person</button>'; el.firstChild.onclick = () => o.callback(window.__token()); setTimeout(() => window.__run(o), 60); return 'w'; }, remove() {} }; leTurnstileReady();`;
const open = async (path = '') => { const p = await (await browser.newContext({ viewport: { width: 1200, height: 750 } })).newPage(); await p.exposeFunction('__mode', () => mode); await p.exposeFunction('__next', () => ++given);
  await p.addInitScript(() => { let k = 0; window.__token = () => `good-${++k}`; window.__run = async (o) => { const m = await window.__mode(); if (m === 'pass') { await window.__next(); o.callback(window.__token()); } else if (m === 'refuse') o.callback('bad'); else if (m === 'fail') o['error-callback']('300010'); else if (m === 'config') o['error-callback']('110200'); else o['before-interactive-callback'](); }; });
  await p.route('https://challenges.cloudflare.com/**', (r) => { scripts++; return mode === 'blocked' ? r.abort() : r.fulfill({ contentType: 'text/javascript', body: TURNSTILE }); }); p.on('pageerror', (e) => ok('no page errors', false, e.message)); await p.goto(`http://localhost:${WEB}/${path}`); await p.waitForSelector('.post', { timeout: 60000 }); return p; };
// Positions of everyone, indoors or out, and every vehicle and boat, at one agreed instant.
const where = (p, at) => p.evaluate(async (t) => { while (Date.now() < t) await new Promise((r) => requestAnimationFrame(r)); return Object.fromEntries([...window.le.engine.crowd.agents.values()].filter((a) => a.placed).map((a) => [a.id, [a.x, a.z]])); }, at);
try {
  const a = await open(); await a.waitForTimeout(4000); const b = await open();
  ok('both are live', (await a.textContent('.lamp')) === 'Live' && (await b.textContent('.lamp')) === 'Live'); await b.waitForTimeout(5000);
  let t = Date.now() + 1500; const [pa, pb] = await Promise.all([where(a, t), where(b, t)]), both = Object.keys(pa).filter((k) => pb[k]), off = both.map((k) => Math.hypot(pa[k][0] - pb[k][0], pa[k][1] - pb[k][1])).sort((x, y) => x - y);
  ok('two visitors see the same people in the same places', both.length > 100 && both.length > Object.keys(pa).length * 0.95 && off[Math.floor(off.length * 0.98)] < 0.25, `${both.length} people in common, median ${off[off.length >> 1].toFixed(3)} tiles apart, 98th percentile ${off[Math.floor(off.length * 0.98)].toFixed(3)}`);
  const count = (p) => p.textContent('.added').catch(() => 'missing'); ok('the visitor count starts at nothing, whatever is born there', (await count(a)) === '0 citizens added by visitors'); ok('watching loads nothing from Turnstile', scripts === 0 && users === 0);
  await a.click('.arrow'); await a.fill('#join input[autocomplete=off]', 'Juniper'); const go = () => a.click('#join .primary'), said = (t) => a.waitForSelector(`.check p:has-text("${t}")`, { timeout: 8000 }).then(() => true, () => false), note = (t) => a.waitForSelector(`#name-note:has-text("${t}")`, { timeout: 8000 }).then(() => true, () => false);
  mode = 'blocked'; await go(); ok('a blocked check says how to unblock it', await said('challenges.cloudflare.com'));
  mode = 'fail'; await a.click('.check .primary'); ok('a failed check can be tried again', await said('did not go through')); await a.screenshot({ path: '.shots/check-failed.png' });
  mode = 'config'; await a.click('.check .primary'); ok('a wrong setup is explained without a pointless retry', (await said('only the site')) && (await a.locator('.check .primary').count()) === 0); await a.click('.check .btn'); ok('closing the check sends nothing', (await note('nothing was sent')) && users === 0);
  mode = 'refuse'; await go(); ok('a token the server refuses creates nothing', (await note('not accepted')) && users === 0 && people.length === 0);
  mode = 'ask'; await go(); ok('an interactive check shows a card', await said('One quick check')); await a.screenshot({ path: '.shots/check-asking.png' }); await a.evaluate(() => window.__ts['timeout-callback']()); ok('running out of time is explained', await said('ran out of time')); await a.keyboard.press('Escape'); ok('escape closes only the check', (await a.locator('.check').count()) === 0 && (await a.locator('#join').count()) === 1 && (await a.inputValue('#join input[autocomplete=off]')) === 'Juniper');
  mode = 'ask'; await go(); await a.click('.stub'); await a.waitForSelector('.tag.follow', { timeout: 15000 });
  await b.evaluate(() => window.le.poll()); await b.waitForTimeout(1500); await b.keyboard.press('/'); await b.fill('input[type=search]', 'Juniper'); await b.waitForSelector('.people b'); ok('someone who joins in one browser appears in the other', (await b.textContent('.people b')) === 'Juniper');
  ok('both browsers count that citizen', (await count(a)) === '1 citizen added by visitors' && (await count(b)) === (await count(a))); await b.screenshot({ path: '.shots/shared-count.png' });
  await b.waitForTimeout(3000); t = Date.now() + 1000; const id = 1000001, [ja, jb] = await Promise.all([where(a, t), where(b, t)]); ok('in the same place', !!ja[id] && !!jb[id] && Math.hypot(ja[id][0] - jb[id][0], ja[id][1] - jb[id][1]) < 0.25);
  const c = await open('?c=person1'); await c.waitForSelector('.panel h2'); ok('a shared link opens them for a new visitor', (await c.textContent('.panel h2')) === 'Juniper'); await c.context().close();
  down = true; await b.evaluate(async () => { await window.le.poll(); await window.le.poll(); }); await b.waitForTimeout(1300); ok('an outage is shown, and the world keeps going', (await b.textContent('.lamp')) === 'Reconnecting');
  const d = await open(); ok('a first visit during an outage still works, labelled honestly', (await d.textContent('.lamp')) === 'Reconnecting'); 
  down = false; await b.evaluate(() => window.le.poll()); await b.waitForTimeout(1300); ok('it reconnects by itself', (await b.textContent('.lamp')) === 'Live'); await d.evaluate(() => window.le.poll()); await d.waitForTimeout(2500); ok('and the first-time visitor catches up', (await d.textContent('.lamp')) === 'Live' && (await d.evaluate(() => !!window.le.engine.citizen(1000001))));
  ok('only the person who joined got an account', users === 1);
  const seen = scripts; await a.reload(); await a.waitForSelector('.post', { timeout: 60000 }); await a.waitForTimeout(800); ok('reloading counts nobody twice', (await count(a)) === '1 citizen added by visitors'); ok('they are recognised on the next visit without another check', (await a.textContent('.arrow')) === 'Find Juniper' && scripts === seen);
  mode = 'pass'; await b.click('.people .line'); await b.click('text=Report this name'); await b.waitForSelector('.toast:has-text("Thank you")', { timeout: 8000 }); ok('reporting a name runs the check too, unseen', users === 2 && given === 1);
  // Two registrations may share a name, and a removed name comes back as null: both still count. Polls ask only for what is new.
  people.push({ ...people[0], seq: 2, pid: 'person2', at_ms: Date.now(), who: 8 }, { ...people[0], seq: 3, pid: 'person3', name: null, at_ms: Date.now(), who: 9 }); await b.evaluate(() => window.le.poll()); await b.waitForTimeout(1200); ok('same names and removed names each count', (await count(b)) === '3 citizens added by visitors');
  const s = await open('?sandbox'); await s.click('.arrow'); await s.fill('#join input[autocomplete=off]', 'Sandy'); await s.click('#join .primary'); await s.waitForSelector('.panel h2:text("Sandy")', { timeout: 15000 }); ok('the sandbox has no visitor count and adds nothing to it', (await s.locator('.added').count()) === 0 && people.length === 3); await s.context().close();
} catch (e) { ok('run finished', false, e.message); }
await browser.close(); web.kill(); api.close(); console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
