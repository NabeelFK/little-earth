/**
 * Drives a production build in a real browser. npm run test:e2e
 * Makes its own build with no backend: this suite adds citizens, which must never reach the shared world in .env.local.
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import { chromium } from 'playwright-core';

const PORT = 5198, base = `http://localhost:${PORT}/`; mkdirSync('.shots', { recursive: true });
const OUT = '.shots/dist-e2e', vite = 'node_modules/vite/bin/vite.js', env = { ...process.env, VITE_SUPABASE_URL: '', VITE_SUPABASE_PUBLISHABLE_KEY: '', VITE_TURNSTILE_SITE_KEY: '' };
execFileSync(process.execPath, [vite, 'build', '--outDir', OUT, '--emptyOutDir'], { env, stdio: 'ignore' });
const srv = spawn(process.execPath, [vite, 'preview', '--outDir', OUT, '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
let failed = 0; const problems = [];
const ok = (name, pass, note = '') => { console.log(`${pass ? 'pass' : 'FAIL'}  ${name}${note ? `  (${note})` : ''}`); if (!pass) failed++; };
const browser = await (async () => { for (let i = 0; i < 40; i++) { try { await fetch(base); break; } catch { await new Promise((r) => setTimeout(r, 250)); } } return chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-precise-memory-info'] }); })();
const watch = (p) => { p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(m.text().slice(0, 300)); }); p.on('pageerror', (e) => problems.push(e.message)); };
const ready = (p) => p.waitForSelector('.post', { timeout: 60000 });
try {
  // Three unrelated visitors, side by side.
  const desktop = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  const p = await ctx.newPage(); watch(p);
  let t0 = Date.now(); await p.goto(base); await ready(p); ok('first visit shows the living world', true, `${((Date.now() - t0) / 1000).toFixed(1)} s, cold`);
  ok('says plainly that it is not the shared world', (await p.textContent('.lamp')).includes('On this device'));
  ok('no time controls outside the sandbox', (await p.locator('.timebar').count()) === 0);
  ok('nobody is registered without asking', (await p.textContent('.arrow')) === 'Join the world');

  await p.click('.arrow'); await p.fill('#join input[autocomplete=off]', 'x@y'); ok('explains a bad name', (await p.textContent('#name-note')).includes('letters, numbers')); ok('will not submit it', await p.isDisabled('#join .primary'));
  await p.fill('#join input[autocomplete=off]', 'Juniper'); await p.click('.chip:has-text("curious")'); await p.click('#join .primary');
  await p.waitForSelector('.tag.follow', { timeout: 10000 }); ok('joining opens the citizen and follows them', (await p.textContent('.panel h2')) === 'Juniper', await p.textContent('.role'));
  await p.waitForTimeout(2500); await p.screenshot({ path: '.shots/e2e-joined.png' });
  await p.click('text=Copy link'); const link = await p.evaluate(() => navigator.clipboard.readText()); ok('copies a personal link', /\?c=[a-z0-9]+$/.test(link), link);
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('text=Save card')]); await dl.saveAs('.shots/e2e-card.png'); ok('saves a citizen card', statSync('.shots/e2e-card.png').size > 100_000, dl.suggestedFilename());

  t0 = Date.now(); await p.reload(); await ready(p); ok('the citizen is still there after a reload', (await p.textContent('.arrow')) === 'Find Juniper', `${((Date.now() - t0) / 1000).toFixed(1)} s, warm`);
  await p.goto(link); await ready(p); await p.waitForSelector('.panel h2'); ok('the link opens that citizen', (await p.textContent('.panel h2')) === 'Juniper');
  await p.click('[aria-label=Close]'); await p.keyboard.press('Escape');
  await p.keyboard.press('/'); await p.fill('input[type=search]', 'junip'); await p.waitForSelector('.people b'); ok('finds people by name', (await p.textContent('.people b')) === 'Juniper');
  await p.fill('input[type=search]', 'zzzz'); await p.waitForSelector('.panel .note'); ok('an empty search says what to do', (await p.textContent('.panel .note')).includes('Check the spelling'));
  await p.keyboard.press('Escape'); await p.keyboard.press('c'); await p.waitForSelector('.ev'); ok('the chronicle has history', (await p.locator('.ev').count()) > 10); await p.click('.ev .go >> nth=2'); await p.waitForTimeout(1500);
  await p.keyboard.press('Escape'); await p.keyboard.press('h'); ok('everything can be hidden', (await p.locator('.post, .tools').count()) === 0); await p.keyboard.press('h'); ok('and brought back', (await p.locator('.post').count()) === 1);
  await p.click('[aria-label="Time in Little Earth"]'); await p.waitForSelector('.spans'); ok('the clock explains the pace', (await p.locator('.spans tbody tr').count()) === 8 && (await p.textContent('.spans tbody tr:last-child')) === '365 days1,460 years' && !(await p.textContent('.panel')).includes('sandbox')); await p.screenshot({ path: '.shots/e2e-time.png' });
  await p.keyboard.press('Escape'); ok('escape closes it and returns focus', (await p.locator('.panel').count()) === 0 && (await p.evaluate(() => document.activeElement.getAttribute('aria-label'))) === 'Time in Little Earth');
  await p.click('[aria-label=Settings]'); const src = p.locator('a[href="https://github.com/NabeelFK/little-earth"]'); ok('links to the source, in a new tab', (await src.getAttribute('target')) === '_blank' && (await src.getAttribute('rel')).includes('noopener')); await src.scrollIntoViewIfNeeded(); await p.screenshot({ path: '.shots/e2e-source.png' }); await p.keyboard.press('Escape');
  await p.click('[aria-label="Ambient mode"]'); await p.waitForTimeout(5000); await p.screenshot({ path: '.shots/e2e-ambient.png' }); ok('ambient mode hides the interface', (await p.locator('.post, .tools, .panel').count()) === 0); await p.keyboard.press('Escape'); await p.waitForTimeout(500); ok('escape leaves ambient mode', (await p.locator('.post').count()) === 1);
  await p.click('[aria-label=Sound]'); await p.waitForTimeout(1500); ok('sound starts from a click', (await p.getAttribute('[aria-label=Sound]', 'aria-pressed')) === 'true');
  await p.click('[aria-label=Settings]'); const [pic] = await Promise.all([p.waitForEvent('download'), p.click('text=Save picture')]); await pic.saveAs('.shots/e2e-picture.png'); ok('saves a picture of the world', statSync('.shots/e2e-picture.png').size > 500_000);
  await ctx.setOffline(true); await p.keyboard.press('Escape'); await p.waitForTimeout(2500); ok('keeps running without a connection', (await p.locator('.post').count()) === 1); await ctx.setOffline(false);
  await p.goto(`${base}?c=nosuchperson`); await ready(p); await p.waitForSelector('.toast'); ok('a dead link is explained', true, await p.textContent('.toast'));
  };
  const sandbox = async () => {
  const s = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); watch(s); await s.goto(`${base}?sandbox`); await ready(s); ok('the sandbox starts with the founders', Number((await s.textContent('.pop b')).replace(/\D/g, '')) < 40, await s.textContent('.pop'));
  await s.screenshot({ path: '.shots/e2e-year0.png' }); await s.click('text=10,000×'); const mem0 = await s.evaluate(() => performance.memory.usedJSHeapSize / 1e6);
  await s.waitForTimeout(75000); await s.evaluate(() => window.le.engine.openShot()); await s.waitForTimeout(3000); await s.screenshot({ path: '.shots/e2e-year25.png' }); const g = await s.evaluate(() => ({ t: window.le.time() / 12, b: window.le.engine.view.buildings.length, pop: window.le.engine.view.settlements.reduce((a, x) => a + x.pop, 0), fps: window.le.engine.stats().fps, mem: performance.memory.usedJSHeapSize / 1e6 }));
  ok('a settlement grows while you watch', g.t > 20 && g.b > 15, `year ${g.t.toFixed(0)}, ${g.pop} people, ${g.b} buildings, ${g.fps} fps, heap ${mem0.toFixed(0)} to ${g.mem.toFixed(0)} MB`); await s.close();
  };
  // One browser, two pages: everything done in the sandbox, then a look at whether the ordinary world noticed.
  const jumps = async () => {
  const x = await browser.newContext({ viewport: { width: 1280, height: 800 } }), s = await x.newPage(); watch(s); await s.goto(base); await ready(s); await s.waitForTimeout(1500);
  const kept = () => s.evaluate(() => new Promise((done) => { const o = indexedDB.open('little-earth'); o.onsuccess = () => { const out = {}, c = o.result.transaction('kv').objectStore('kv').openCursor(); c.onsuccess = () => { const k = c.result; if (!k) { o.result.close(); return done(JSON.stringify(out)); } if (!String(k.key).includes('sandbox')) out[k.key] = k.value?.citizens ? k.value.regCount : k.value; k.continue(); }; }; }));
  const before = await kept(), date = await s.textContent('.date'); await s.goto(`${base}?sandbox&year=400`); await ready(s);
  ok('a far-off sandbox opens at once and can be stopped', (await s.locator('.jumps progress').count()) === 1, await s.textContent('.at')); await s.screenshot({ path: '.shots/e2e-jump.png' }); ok('speeds wait for the jump', await s.isDisabled('.speeds button >> nth=3'));
  const year = () => s.evaluate(() => window.le.time() / 12), idle = () => s.waitForSelector('.jumps input', { timeout: 60000 });
  let t0 = Date.now(); await s.click('text=Stop here'); await idle(); const took = Date.now() - t0, y0 = await year(); ok('stopping is quick and keeps the years covered', took < 3000 && y0 < 400 && y0 > 200, `${took} ms, year ${y0.toFixed(1)}`);
  t0 = Date.now(); await s.click('[aria-label="Jump ahead 1 year"]'); await idle(); const y1 = await year(); ok('one year ahead', Math.abs(y1 - y0 - 1) < 0.01, `${Date.now() - t0} ms`);
  t0 = Date.now(); let gap = 0, on = true; const beat = (async () => { while (on) { const a = Date.now(); await s.evaluate(() => new Promise(requestAnimationFrame)); gap = Math.max(gap, Date.now() - a); } })(); await s.click('[aria-label="Jump ahead 10 years"]'); await idle(); on = false; await beat; const y2 = await year(); ok('ten years ahead, without freezing the page', Math.abs(y2 - y1 - 10) < 0.01 && gap < 1000, `${Date.now() - t0} ms, longest pause ${gap} ms`);
  await s.waitForTimeout(1500); const still = await s.evaluate(async () => { const e = window.le.engine, count = () => [...e.crowd.agents.values()].filter((a) => a.shown).length, sv = e.setView, rd = e.renderer.render; let draws = 0, wrong = 0; const scenes = []; e.setView = function (v) { scenes.push(v.m); return sv.call(this, v); }; e.renderer.render = function (...a) { draws++; if (Math.abs(window.le.time() - e.view.m) > 3) wrong++; return rd.apply(this, a); };
    const was = count(), from = e.view.m, to = window.le.time() + 120; window.le.jump(to); await new Promise((r) => setTimeout(r, 500)); const a = draws, during = count(); await new Promise((r) => setTimeout(r, 800)); const moving = !!document.querySelector('progress'), drawn = draws - a; while (document.querySelector('progress')) await new Promise((r) => setTimeout(r, 20)); await new Promise((r) => setTimeout(r, 900)); delete e.setView; e.renderer.render = rd; return { was, during, drawn, moving, wrong, first: scenes[0] - Math.floor(to), after: count() }; });
  ok('a jump holds the picture still, then shows the result', still.moving && still.drawn === 0 && still.during === still.was && still.was > 0 && still.first === 0 && still.wrong === 0 && still.after > 0, JSON.stringify(still));
  const goal = Math.floor(await year()) + 15; await s.fill('[aria-label="Go to year"]', String(goal)); await s.keyboard.press('Enter'); await s.waitForTimeout(300); await idle(); ok('goes to a chosen year', Math.floor(await year()) === goal && (await s.textContent('.date')).endsWith(`year ${goal}`), await s.textContent('.date'));
  await s.fill('[aria-label="Go to year"]', '999999'); await s.keyboard.press('Enter'); await s.waitForSelector('.toast'); ok('refuses an unreasonable year', (await s.textContent('.toast')).includes('10,000') && (await s.locator('progress').count()) === 0, await s.textContent('.toast'));
  await s.fill('[aria-label="Go to year"]', '50'); ok('offers to restart for an earlier year', (await s.textContent('.jumps button:last-child')) === 'Restart there'); await s.fill('[aria-label="Go to year"]', '');
  await s.click('text=20,000×'); await s.click('[aria-label="Time in Little Earth"]'); ok('the panel tells the two clocks apart', /running at 20,000×.*56 years a minute.*never affect the public world/.test(await s.textContent('.panel'))); await s.screenshot({ path: '.shots/e2e-time-sandbox.png' });
  const a = await year(); t0 = Date.now(); await s.waitForTimeout(12000); const b = await year(), lag = await s.evaluate(() => window.le.time() - window.le.engine.view.m), st = await s.evaluate(() => window.le.engine.stats()); ok('the top speed holds and the world keeps up', (b - a) / (Date.now() - t0) * 60000 > 30 && lag < 48, `${((b - a) / (Date.now() - t0) * 60000).toFixed(0)} years a minute, ${lag.toFixed(0)} months behind, ${st.fps} fps, ${st.heap} MB`);
  await s.evaluate(() => { const w = window.le; w.clock = { ...w.clock, sim: w.clock.sim + 12000 }; w.engine.setClock(w.clock); w.post({ type: 'clock', clock: w.clock }); }); await s.waitForTimeout(3000); ok('time lost to sleep is not chased', (await year()) < b + 60, `year ${(await year()).toFixed(0)}`);
  await s.click('text=Pause'); await s.click('[aria-label=Close]'); await s.waitForTimeout(700); const c = await year(); await s.waitForTimeout(500); ok('pause holds', (await year()) === c);
  await s.click('.arrow'); await s.fill('#join input[autocomplete=off]', 'Sandy'); await s.click('#join .primary'); await s.waitForSelector('.panel h2:text("Sandy")', { timeout: 10000 });
  await s.goto(base); await ready(s); ok('the ordinary world is untouched by the sandbox', (await kept()) === before && Number((await s.textContent('.date')).split('year')[1]) - Number(date.split('year')[1]) <= 1 && (await s.textContent('.arrow')) === 'Join the world', await s.textContent('.date')); await s.close();
  };
  const phone = async () => {
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, reducedMotion: 'reduce' }), q = await m.newPage(); watch(q); await q.goto(base); await ready(q); await q.waitForTimeout(1500);
  const over = await q.evaluate(() => { const r = [...document.querySelectorAll('.post, .tools')].map((e) => e.getBoundingClientRect()); return r[0].bottom > r[1].top || r.some((x) => x.right > innerWidth + 1 || x.left < 0) || document.documentElement.scrollWidth > innerWidth; }); ok('nothing overlaps on a phone', !over);
  await q.tap('[aria-label=Chronicle]'); await q.waitForSelector('.panel'); await q.tap('[aria-label=Close]'); ok('panels open and close by touch', (await q.locator('.panel').count()) === 0); ok('respects reduced motion', (await q.evaluate(() => document.documentElement.dataset.motion)) === 'reduced'); await q.screenshot({ path: '.shots/e2e-phone.png' });
  await q.tap('[aria-label="Time in Little Earth"]'); await q.waitForSelector('.spans'); await q.waitForTimeout(400); await q.screenshot({ path: '.shots/e2e-phone-time.png' }); await q.touchscreen.tap(195, 160); await q.waitForTimeout(500); ok('a tap on the world closes the time panel', (await q.locator('.spans').count()) === 0);
  await q.goto(`${base}?sandbox`); await ready(q); await q.waitForTimeout(1500); await q.screenshot({ path: '.shots/e2e-phone-sandbox.png' });
  ok('the sandbox controls fit a phone', await q.evaluate(() => { const bar = document.querySelector('.timebar').getBoundingClientRect(), t = document.querySelector('.tools').getBoundingClientRect(); return bar.bottom <= t.top && [...document.querySelectorAll('.timebar button, .timebar input')].every((e) => { const r = e.getBoundingClientRect(); return r.left >= bar.left && r.right <= bar.right + 0.5 && r.width >= 30 && r.height >= 38; }); }));
  };
  await Promise.all([desktop(), sandbox(), phone()]);
  await jumps(); // Alone, because it measures how smoothly the page runs.
  ok('no console errors or warnings', problems.length === 0, [...new Set(problems)].slice(0, 4).join(' | '));
} catch (e) { ok('run finished', false, e.message); }
await browser.close(); srv.kill(); console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
