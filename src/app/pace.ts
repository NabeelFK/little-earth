import { DAYS_PER_MONTH, MONTHS_PER_YEAR } from '../shared/time';
import { WORLD_MONTH_MS } from '../shared/config';

/** How time is described to people, and how far the sandbox may bend it. Every figure comes from the world's own clock. */
const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR, YEAR_MS = MONTHS_PER_YEAR * WORLD_MONTH_MS;
const n = (v: number) => v.toLocaleString('en', { maximumFractionDigits: 1 }), count = (v: number, word: string) => `${n(v)} ${word}${n(v) === '1' ? '' : 's'}`;

/** What passes in the shared world during a stretch of real time. */
export function worldSpan(realMs: number): string {
  const months = realMs / WORLD_MONTH_MS;
  return months < 1 ? count(months * DAYS_PER_MONTH, 'day') : months < MONTHS_PER_YEAR ? count(months, 'month') : count(months / MONTHS_PER_YEAR, 'year');
}
export const TIMETABLE: [string, string][] = ([['10 minutes', 10 * MINUTE], ['30 minutes', 30 * MINUTE], ['1 hour', HOUR], ['6 hours', 6 * HOUR], ['24 hours', DAY], ['1 week', 7 * DAY], ['30 days', 30 * DAY], ['365 days', 365 * DAY]] as const).map(([label, ms]) => [label, worldSpan(ms)]);

/** Multiples of the shared world's pace. The last is about as fast as an ordinary laptop can run a grown world and still draw it. Anything further is a jump. */
export const SPEEDS = [0, 1, 10, 100, 1000, 10_000, 20_000];
export const speedLabel = (s: number) => (s ? `${n(s)}×` : 'Pause');
export function speedNote(s: number): string {
  if (!s) return 'paused';
  const ms = YEAR_MS / s; if (ms < MINUTE) return `about ${Math.round(MINUTE / ms)} years a minute`;
  return `one year every ${ms >= HOUR ? count(ms / HOUR, 'hour') : count(ms / MINUTE, 'minute')}`;
}

/** Longest single jump, last year a sandbox reaches, and the furthest year a link may open at. */
export const MAX_JUMP = 1000, LAST_YEAR = 10_000, MAX_LINK_YEAR = 1000;
/** Decides what asking for a year means: go forward, begin again to reach an earlier one, or explain why not. */
export function planYear(text: string, now: number): { to: number } | { restart: number } | { say: string } {
  const s = text.trim().replace(/,/g, ''), year = Number(s), here = Math.floor(now / MONTHS_PER_YEAR);
  if (!/^\d+$/.test(s)) return { say: 'Enter a year as a whole number.' };
  if (year > LAST_YEAR) return { say: `The sandbox ends at year ${n(LAST_YEAR)}.` };
  if (year * MONTHS_PER_YEAR <= now) return year === here ? { say: `It is already year ${n(here)}.` } : year <= MAX_LINK_YEAR ? { restart: year } : { say: `Going back works up to year ${n(MAX_LINK_YEAR)}.` };
  if (year * MONTHS_PER_YEAR - now > MAX_JUMP * MONTHS_PER_YEAR) return { say: `One jump covers up to ${n(MAX_JUMP)} years. From here that is year ${n(here + MAX_JUMP)}.` };
  return { to: year * MONTHS_PER_YEAR };
}
