import type { ReportQuery, ReportResponse, ReportSlug } from '@ziwani/shared';
import { ApiError, api } from '../lib/api';

const BASE_URL: string = import.meta.env.VITE_API_URL ?? '';

export function buildReportQueryString(query: Partial<ReportQuery> = {}): string {
  const qs = new URLSearchParams();
  if (query.from) qs.set('from', query.from);
  if (query.to) qs.set('to', query.to);
  if (query.flockId !== undefined) qs.set('flockId', String(query.flockId));
  if (query.compare !== undefined) qs.set('compare', String(query.compare));
  const s = qs.toString();
  return s ? `?${s}` : '';
}

function parseFilenameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const match = /filename="?([^";\n]+)"?/i.exec(header);
  return match?.[1]?.trim() || null;
}

export const reportsService = {
  get: (slug: ReportSlug, query: Partial<ReportQuery> = {}) =>
    api<ReportResponse>(`/api/reports/${slug}${buildReportQueryString(query)}`),

  buildCsvUrl: (slug: ReportSlug, query: Partial<ReportQuery> = {}) =>
    `${BASE_URL}/api/reports/${slug}.csv${buildReportQueryString(query)}`,

  async downloadCsv(slug: ReportSlug, query: Partial<ReportQuery> = {}, fallbackFilename?: string): Promise<string> {
    const url = reportsService.buildCsvUrl(slug, query);
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'text/csv' },
        credentials: 'include',
      });
    } catch {
      throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.');
    }

    if (!response.ok) {
      let message = 'Could not download CSV report. Try again.';
      const data: unknown = await response.json().catch(() => null);
      if (data && typeof data === 'object' && 'error' in data && typeof data.error === 'string' && data.error) {
        message = data.error;
      }
      throw new ApiError(response.status, message);
    }

    const blob = await response.blob();
    const headerName = parseFilenameFromDisposition(response.headers.get('Content-Disposition'));
    const filename =
      headerName ??
      fallbackFilename ??
      `ziwani-${slug}${query.from && query.to ? `-${query.from}-to-${query.to}` : ''}.csv`;

    const objectUrl = URL.createObjectURL(blob);
    try {
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = filename;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }

    return filename;
  },

  logPdfExport: (slug: ReportSlug, payload: { from: string; to: string; rowCount?: number }) =>
    api<void>(`/api/reports/${slug}/export-log`, {
      method: 'POST',
      body: { format: 'PDF', ...payload },
    }),
};
