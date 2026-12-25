import type { WorldClient } from './world';

/** Everything you hear is synthesized: filtered noise for wind, water and rain, short oscillators for birds, crickets, bells. */
export class Ambience {
  private ctx: AudioContext | null = null; private out!: GainNode; private beds: Record<string, GainNode> = {}; private timer = 0; private chirpAt = 0; private bellHour = -1;
  constructor(private world: WorldClient) {}
  private noise(brown: boolean) { const c = this.ctx!, b = c.createBuffer(1, c.sampleRate * 4, c.sampleRate), d = b.getChannelData(0); let l = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; if (brown) { l = (l + 0.02 * w) / 1.02; d[i] = l * 3.2; } else d[i] = w * 0.5; } for (let i = 0; i < 4000; i++) { const k = i / 4000; d[i] = d[i] * k + d[d.length - 4000 + i] * (1 - k); } const s = c.createBufferSource(); s.buffer = b; s.loop = true; s.loopEnd = 4 - 4000 / c.sampleRate; s.start(0, Math.random() * 3); return s; }
  private bed(name: string, brown: boolean, type: BiquadFilterType, f: number, q: number, lfo = 0, depth = 0) { const c = this.ctx!, n = this.noise(brown), fl = c.createBiquadFilter(), g = c.createGain(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; g.gain.value = 0; if (lfo) { const o = c.createOscillator(), og = c.createGain(); o.frequency.value = lfo; og.gain.value = depth; o.connect(og).connect(fl.frequency); o.start(); } n.connect(fl).connect(g).connect(this.out); this.beds[name] = g; }
  /** Must be called from a user gesture. */
  async start(vol: number) {
    if (!this.ctx) { this.ctx = new AudioContext(); const lim = this.ctx.createDynamicsCompressor(); this.out = this.ctx.createGain(); this.out.gain.value = 0; this.out.connect(lim).connect(this.ctx.destination); this.bed('wind', true, 'bandpass', 320, 0.5, 0.07, 160); this.bed('water', false, 'bandpass', 720, 0.6, 0.13, 260); this.bed('rain', false, 'highpass', 1900, 0.3); this.bed('town', true, 'lowpass', 240, 0.4, 0.21, 60); }
    await this.ctx.resume(); this.volume(vol); clearInterval(this.timer); this.timer = window.setInterval(() => this.tick(), 220);
  }
  volume(v: number) { if (this.ctx) this.out.gain.setTargetAtTime(v * 0.9, this.ctx.currentTime, 0.4); }
  stop() { if (!this.ctx) return; this.volume(0); clearInterval(this.timer); const c = this.ctx; setTimeout(() => { if (this.out.gain.value < 0.02) void c.suspend(); }, 1600); }
  private note(f0: number, f1: number, dur: number, g: number, pan: number, type: OscillatorType = 'sine', at = 0) { const c = this.ctx!, t = c.currentTime + at, o = c.createOscillator(), a = c.createGain(), p = c.createStereoPanner(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur); a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(g, t + dur * 0.15); a.gain.exponentialRampToValueAtTime(0.0001, t + dur); p.pan.value = pan; o.connect(a).connect(p).connect(this.out); o.start(t); o.stop(t + dur + 0.05); }
  private tick() {
    const c = this.ctx!, a = this.world.engine.ambience(), t = c.currentTime, set = (k: string, v: number) => this.beds[k].gain.setTargetAtTime(v, t, 0.9);
    set('wind', 0.1 + (1 - a.near) * 0.22 + a.sky.storm * 0.25 + a.sky.snow * 0.08); set('water', a.water * a.near * 0.13); set('rain', a.sky.rain * 0.12 * (0.4 + a.near * 0.6)); set('town', a.town * a.near * (1 - a.night * 0.75) * 0.34);
    if (t > this.chirpAt && a.near > 0.1) {
      const pan = Math.random() * 1.6 - 0.8;
      if (a.night > 0.6 && a.sky.snow < 0.1) { this.chirpAt = t + 0.5 + Math.random() * 1.6; for (let i = 0; i < 3; i++) this.note(4300, 4250, 0.045, 0.012 * a.near, pan, 'triangle', i * 0.075); }
      else if (a.night < 0.4 && a.sky.rain < 0.3) { this.chirpAt = t + 0.7 + Math.random() * (4.5 - a.wood * 3); const f = 2300 + Math.random() * 1900, n = 1 + Math.floor(Math.random() * 4); for (let i = 0; i < n; i++) this.note(f * (1 + Math.random() * 0.12), f * (0.78 + Math.random() * 0.5), 0.07 + Math.random() * 0.08, 0.022 * a.near * (0.4 + a.wood), pan, 'sine', i * 0.13); }
      else this.chirpAt = t + 1;
    }
    // Chapel bells at dawn, noon and dusk.
    const h = Math.floor((this.world.day() % 1) * 24); if (h !== this.bellHour) { const first = this.bellHour < 0; this.bellHour = h; if (!first && (h === 7 || h === 12 || h === 18) && a.near > 0.15 && a.town > 0.05) for (let i = 0; i < (h === 12 ? 4 : 2); i++) for (const [m, g] of [[1, 0.05], [2.01, 0.026], [2.98, 0.014], [4.2, 0.007]]) this.note(392 * m, 391 * m, 2.6 / Math.sqrt(m), g * a.near, -0.2, 'sine', i * 1.5); }
    if (a.sky.storm > 0.6 && Math.random() < 0.006) { this.beds.wind.gain.setTargetAtTime(0.9, t, 0.05); this.beds.town.gain.setTargetAtTime(1.6, t, 0.08); }
  }
  dispose() { clearInterval(this.timer); void this.ctx?.close(); }
}
