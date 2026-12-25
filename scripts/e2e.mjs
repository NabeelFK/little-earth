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
  await p.click('[aria-label="Ambient mode"]'); await p.waitForTimeout(5000); await p.screenshot({ path: '.shots/e2e-ambient.png' }); ok('ambient mode hides the interface', (await p.locator('.post, .tools, .panel').count()) === 0); await p.keyboard.press('Escape'); await p.waitForTimeout(500); ok('escape leaves ambient mode', (await p.locator('.post').count()) === 1);
  await p.click('[aria-label=Sound]'); await p.waitForTimeout(1500); ok('sound starts from a click', (await p.getAttribute('[aria-label=Sound]', 'aria-pressed')) === 'true');
  await p.click('[aria-label=Settings]'); const [pic] = await Promise.all([p.waitForEvent('download'), p.click('text=Save picture')]); await pic.saveAs('.shots/e2e-picture.png'); ok('saves a picture of the world', statSync('.shots/e2e-picture.png').size > 500_000);
  await ctx.setOffline(true); await p.keyboard.press('Escape'); await p.waitForTimeout(2500); ok('keeps running without a connection', (await p.locator('.post').count()) === 1); await ctx.setOffline(false);
  await p.goto(`${base}?c=nosuchperson`); await ready(p); await p.waitForSelector('.toast'); ok('a dead link is explained', true, await p.textContent('.toast'));
  };
  const sandbox = async () => {
  const s = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); watch(s); await s.goto(`${base}?sandbox`); await ready(s); ok('the sandbox starts with the founders', Number((await s.textContent('.pop b')).replace(/\D/g, '')) < 40, await s.textContent('.pop'));
  await s.screenshot({ path: '.shots/e2e-year0.png' }); await s.click('text=20 years a minute'); const mem0 = await s.evaluate(() => performance.memory.usedJSHeapSize / 1e6);
  await s.waitForTimeout(75000); await s.evaluate(() => window.le.engine.openShot()); await s.waitForTimeout(3000); await s.screenshot({ path: '.shots/e2e-year25.png' }); const g = await s.evaluate(() => ({ t: window.le.time() / 12, b: window.le.engine.view.buildings.length, pop: window.le.engine.view.settlements.reduce((a, x) => a + x.pop, 0), fps: window.le.engine.stats().fps, mem: performance.memory.usedJSHeapSize / 1e6 }));
  ok('a settlement grows while you watch', g.t > 20 && g.b > 15, `year ${g.t.toFixed(0)}, ${g.pop} people, ${g.b} buildings, ${g.fps} fps, heap ${mem0.toFixed(0)} to ${g.mem.toFixed(0)} MB`); await s.close();
  };
  const phone = async () => {
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, reducedMotion: 'reduce' }), q = await m.newPage(); watch(q); await q.goto(base); await ready(q); await q.waitForTimeout(1500);
  const over = await q.evaluate(() => { const r = [...document.querySelectorAll('.post, .tools')].map((e) => e.getBoundingClientRect()); return r[0].bottom > r[1].top || r.some((x) => x.right > innerWidth + 1 || x.left < 0) || document.documentElement.scrollWidth > innerWidth; }); ok('nothing overlaps on a phone', !over);
  await q.tap('[aria-label=Chronicle]'); await q.waitForSelector('.panel'); await q.tap('[aria-label=Close]'); ok('panels open and close by touch', (await q.locator('.panel').count()) === 0); ok('respects reduced motion', (await q.evaluate(() => document.documentElement.dataset.motion)) === 'reduced'); await q.screenshot({ path: '.shots/e2e-phone.png' });
  };
  await Promise.all([desktop(), sandbox(), phone()]);
  ok('no console errors or warnings', problems.length === 0, [...new Set(problems)].slice(0, 4).join(' | '));
} catch (e) { ok('run finished', false, e.message); }
await browser.close(); srv.kill(); console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
