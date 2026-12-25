import { MONTHS_PER_YEAR } from '../shared/time';
import { MAX_LINK_YEAR } from './pace';

/** Months of history a sandbox link asks for. Capped, so a link cannot freeze the page of whoever opens it. */
export function sandboxStart(q: URLSearchParams): number {
  const months = q.has('month') ? Number(q.get('month')) : Number(q.get('year') ?? 0) * MONTHS_PER_YEAR;
  return Math.min(MAX_LINK_YEAR * MONTHS_PER_YEAR, Math.max(0, months || 0));
}
