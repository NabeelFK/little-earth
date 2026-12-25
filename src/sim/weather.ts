import { hash01, sstep, lerp } from '../shared/rng';
import { DAYS_PER_MONTH, type WeatherKind } from '../shared/time';

/** Weather is a pure function of the seed and the day, so everyone gets the same sky. */
export function weatherOfDay(seed: number, day: number): { kind: WeatherKind; power: number } {
  const m = Math.floor(day / DAYS_PER_MONTH) % 12;
  const r = hash01(seed, day, 771);
  const power = hash01(seed, day, 772);
  const winter = m === 11 || m < 2;
  if (winter) return { kind: r < 0.38 ? 'snow' : r < 0.6 ? 'cloud' : r < 0.68 ? 'fog' : 'clear', power };
  const spring = m < 5, autumn = m >= 8;
  const wet = spring ? 0.26 : autumn ? 0.3 : 0.14;
  if (r < wet * 0.22) return { kind: 'storm', power };
  if (r < wet) return { kind: 'rain', power };
  if (r < wet + 0.16) return { kind: 'cloud', power };
  if (r < wet + 0.22 && !(m >= 5 && m < 8)) return { kind: 'fog', power };
  return { kind: 'clear', power };
}

export interface Sky { cloud: number; rain: number; snow: number; storm: number; fog: number; kind: WeatherKind }

/** Weather blended across the turn of the day (dayT is in days, fractional). */
export function skyAt(seed: number, dayT: number): Sky {
  const d = Math.floor(dayT), f = dayT - d;
  const a = weatherOfDay(seed, d), b = weatherOfDay(seed, d + 1);
  const k = sstep(0.86, 1, f);
  const val = (w: { kind: WeatherKind; power: number }) => ({
    cloud: w.kind === 'clear' ? 0.12 : w.kind === 'cloud' ? 0.62 : w.kind === 'fog' ? 0.4 : w.kind === 'storm' ? 1 : 0.8,
    rain: w.kind === 'rain' ? 0.45 + w.power * 0.4 : w.kind === 'storm' ? 1 : 0,
    snow: w.kind === 'snow' ? 0.4 + w.power * 0.6 : 0,
    storm: w.kind === 'storm' ? 1 : 0,
    fog: w.kind === 'fog' ? 1 : 0,
  });
  const A = val(a), B = val(b);
  return {
    kind: k > 0.5 ? b.kind : a.kind,
    cloud: lerp(A.cloud, B.cloud, k), rain: lerp(A.rain, B.rain, k), snow: lerp(A.snow, B.snow, k),
    storm: lerp(A.storm, B.storm, k), fog: lerp(A.fog, B.fog, k),
  };
}

/** 0 bare ground, 1 fully snowed over. Function of the time of year in months. */
export function snowCover(t: number): number {
  const m = ((t % 12) + 12) % 12;
  return m > 6 ? sstep(11.1, 11.7, m) : 1 - sstep(1.5, 2.4, m);
}
