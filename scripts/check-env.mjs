/** Refuses a deployment build that would ship the wrong thing. Never prints a value. */
import { loadEnv } from 'vite';
const env = loadEnv('production', process.cwd(), 'VITE_'), wrong = [];
const v = (k) => (env[k] ?? '').trim(), url = v('VITE_SUPABASE_URL'), key = v('VITE_SUPABASE_PUBLISHABLE_KEY'), site = v('VITE_TURNSTILE_SITE_KEY');
const role = (() => { try { return JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role; } catch { return ''; } })();
if (!url) wrong.push('VITE_SUPABASE_URL is missing. The site would run without the shared world.');
else if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url)) wrong.push('VITE_SUPABASE_URL should look like https://your-project.supabase.co. Anything else is blocked by public/_headers.');
if (!key) wrong.push('VITE_SUPABASE_PUBLISHABLE_KEY is missing.');
if (key.startsWith('sb_secret_') || role === 'service_role') wrong.push('VITE_SUPABASE_PUBLISHABLE_KEY holds a SECRET key, which would be published to every visitor. Use the publishable key, and replace the secret one if it was ever built or committed.');
if (!site) wrong.push('VITE_TURNSTILE_SITE_KEY is missing. Nobody could join once CAPTCHA protection is on in Supabase.');
else if (/^[123]x0{8}/.test(site)) wrong.push('VITE_TURNSTILE_SITE_KEY is one of Cloudflare’s test keys, which protect nothing.');
if (wrong.length) { console.error(`Not building for deployment:\n${wrong.map((w) => `  - ${w}`).join('\n')}`); process.exit(1); }
console.log('Deployment settings look right.');
