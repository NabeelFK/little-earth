/** Renders public/og.jpg, the picture shown when the site is shared. Needs `npm run dev -- --port 5199` running. */
import { chromium } from 'playwright-core';
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await p.goto('http://localhost:5199/?sandbox&month=2791.19'); await p.waitForTimeout(7000);
await p.evaluate(() => { window.le.engine.rig.zoom(0.72); });
await p.addStyleTag({ content: '.tools,.timebar,.facts-plate,.arrow,.labels{display:none!important}.post{top:36px!important;left:40px!important;animation:none!important}.brand{padding:16px 34px 20px!important;border-width:5px!important}.brand h1{font-size:64px!important}' });
await p.waitForTimeout(4000); await p.screenshot({ path: 'public/og.jpg', type: 'jpeg', quality: 88 }); await b.close();
