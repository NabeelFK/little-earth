/**
 * World calendar. The simulation's unit of time is the month (one tick).
 * A year is short here: twelve months of three days each.
 */
export const MONTHS_PER_YEAR = 12;
export const DAYS_PER_MONTH = 3;
/** Real milliseconds per world month in the shared world: 30 minutes. */
export const MONTH_MS = 30 * 60 * 1000;
export const DAY_MS = MONTH_MS / DAYS_PER_MONTH;
export const DAY_SECONDS = DAY_MS / 1000;

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const SEASONS = ['winter', 'spring', 'summer', 'autumn'] as const;

export const yearOf = (t: number) => Math.floor(t / 12);
export const monthOf = (t: number) => Math.floor(t) % 12;
export const monthName = (t: number) => MONTH_NAMES[monthOf(t)];
/** 0 winter, 1 spring, 2 summer, 3 autumn. December opens winter. */
export const seasonOf = (t: number) => Math.floor(((Math.floor(t) + 1) % 12) / 3);
export const formatDate = (t: number) => `${monthName(t)}, year ${yearOf(t)}`;

/** Maps wall-clock milliseconds to world months. */
export interface WorldClock {
  epochMs: number;
  monthMs: number;
  /** Server time minus local time. */
  skewMs: number;
}
export const worldTime = (c: WorldClock, nowMs: number) => Math.max(0, (nowMs + c.skewMs - c.epochMs) / c.monthMs);

export type WeatherKind = 'clear' | 'cloud' | 'rain' | 'storm' | 'snow' | 'fog';
export const WEATHER_NAMES: Record<WeatherKind, string> = {
  clear: 'Clear skies', cloud: 'Cloudy', rain: 'Rain', storm: 'Thunderstorm', snow: 'Snowfall', fog: 'Morning mist',
};
