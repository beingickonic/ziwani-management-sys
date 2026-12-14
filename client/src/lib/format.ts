/** Dates are YYYY-MM-DD (or ISO) strings from the API. Display as DD/MM/YYYY. */
export function formatDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export function formatShortDate(iso: string): string {
  const [, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}`;
}

export function formatWeekday(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number) as [number, number, number];
  return new Intl.DateTimeFormat('en-KE', { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
}

export const formatNumber = (n: number) => new Intl.NumberFormat('en-KE').format(n);

/** Axis labels for money in thousands, e.g. 40000 shillings becomes "40k". */
export function formatShillingsCompact(minor: number): string {
  const shillings = minor / 100;
  return shillings >= 1000 ? `${Math.round(shillings / 1000)}k` : String(shillings);
}
