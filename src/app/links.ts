/** Months of history a sandbox link asks for. Capped, so a link cannot freeze the page of whoever opens it. */
export function sandboxStart(q: URLSearchParams): number {
  const months = q.has('month') ? Number(q.get('month')) : Number(q.get('year') ?? 0) * 12;
  return Math.min(12_000, Math.max(0, months || 0));
}
