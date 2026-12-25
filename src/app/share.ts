import { formatDate } from '../shared/time';
import type { Profile } from '../shared/protocol';
import { Portrait } from '../render/portrait';
import type { WorldClient } from './world';
import { toast, useUi } from './store';

const BLUE = '#1d4e89', INK = '#14253c', WHITE = '#fbfdfe', YELLOW = '#ffc53a';

export async function shareLink(url: string, title: string) {
  if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title, url }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(url); toast('Link copied.'); } catch { window.prompt('Copy this link', url); }
}
function save(c: HTMLCanvasElement, name: string) { c.toBlob((b) => { if (!b) return; const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }, 'image/png'); }

/** An enamel plate: porcelain edge, blue field, white keyline. */
function plate(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill = BLUE, line = WHITE, r = 14) {
  g.save(); g.shadowColor = 'rgba(10,25,45,.35)'; g.shadowBlur = 18; g.shadowOffsetY = 6; g.fillStyle = WHITE; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); g.restore();
  g.fillStyle = fill; g.beginPath(); g.roundRect(x + 4, y + 4, w - 8, h - 8, r - 3); g.fill(); g.strokeStyle = line; g.lineWidth = 2.5; g.beginPath(); g.roundRect(x + 10, y + 10, w - 20, h - 20, r - 7); g.stroke();
}
const font = (px: number, w = 700, semi = true) => `${w} ${px}px "${semi ? 'Barlow Semi Condensed' : 'Barlow'}", sans-serif`;

export async function savePicture(w: WorldClient) {
  await document.fonts.ready; const c = w.engine.capture(1920, 1080), g = c.getContext('2d')!;
  g.font = font(44); const tw = g.measureText('Little Earth').width; plate(g, 48, 1080 - 48 - 116, Math.max(tw + 60, 300), 116); g.fillStyle = WHITE; g.textBaseline = 'alphabetic'; g.fillText('Little Earth', 76, 1080 - 48 - 60); g.font = font(24, 500, false); g.globalAlpha = 0.9; g.fillText(formatDate(w.time()), 78, 1080 - 48 - 28); g.globalAlpha = 1;
  save(c, `little-earth-year-${Math.floor(w.time() / 12)}.png`); toast('Picture saved.');
}

export async function citizenCard(w: WorldClient, p: Profile): Promise<HTMLCanvasElement> {
  await Promise.all([document.fonts.load(font(40)), document.fonts.load(font(20, 500, false))]);
  const c = document.createElement('canvas'); c.width = 1200; c.height = 630; const g = c.getContext('2d')!;
  g.drawImage(w.engine.capture(1200, 630), 0, 0); const sh = g.createLinearGradient(0, 0, 1200, 0); sh.addColorStop(0, 'rgba(18,38,66,.62)'); sh.addColorStop(0.45, 'rgba(18,38,66,.2)'); sh.addColorStop(1, 'rgba(18,38,66,.05)'); g.fillStyle = sh; g.fillRect(0, 0, 1200, 630);
  const pc = document.createElement('canvas'), po = new Portrait(pc, p.look, true); po.age = p.age; po.size(440, 560, 2); po.draw(0); g.drawImage(pc, 20, 46, 440, 560); po.dispose();
  const x = 500, W = 640; plate(g, x, 150, W, 330, BLUE, WHITE, 20); g.fillStyle = WHITE; let px = 76; g.font = font(px); while (g.measureText(p.name).width > W - 90 && px > 34) g.font = font((px -= 3)); g.fillText(p.name, x + 42, 150 + 112);
  g.font = font(30, 500, false); const role = p.died >= 0 ? `Lived ${p.age} years in ${p.settlement}` : `${p.age}, ${p.job || 'new'} in ${p.settlement}`; g.fillText(role.replace(', new in', ', newly arrived in'), x + 44, 150 + 164);
  g.fillStyle = '#cfe0f1'; g.font = font(26, 500, false); let y = 150 + 214; if (p.traits.length) { g.fillText(`${p.traits.join(', ')}`.replace(/^./, (s) => s.toUpperCase()), x + 44, y); y += 40; }
  g.fillText(`${p.died >= 0 ? `Remembered since ${formatDate(p.died)}` : p.reg ? `Here since ${formatDate(p.log[0]?.t ?? w.time())}` : `Born ${formatDate(p.born).replace(/^/, 'in ')}`}`, x + 44, y);
  plate(g, x + 24, 500, 214, 72, YELLOW, INK, 12); g.fillStyle = INK; g.font = font(32); g.fillText('Little Earth', x + 52, 547);
  g.fillStyle = WHITE; g.font = font(24, 600, false); g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 8; if (useUi.getState().status === 'live') g.fillText(location.host, x + 262, 545); g.shadowBlur = 0;
  return c;
}
export async function saveCard(w: WorldClient, p: Profile) { save(await citizenCard(w, p), `${p.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-')}-little-earth.png`); toast('Card saved.'); }
