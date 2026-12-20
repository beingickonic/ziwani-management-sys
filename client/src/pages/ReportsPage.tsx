import { useQuery } from '@tanstack/react-query';
import {
  formatKsh,
  REPORT_DEFINITIONS,
  REPORT_MAX_RANGE_DAYS,
  REPORT_SLUGS,
  type ReportColumnDef,
  type ReportMetricFormat,
  type ReportMetricPolarity,
  type ReportSlug,
  type ReportSummaryMetric,
} from '@ziwani/shared';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  RefreshCw,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BarChart,
  Button,
  DataTable,
  EmptyState,
  LineChart,
  PageHeader,
  Panel,
  SelectField,
  TextField,
  useToast,
  type Column,
} from '../components';
import { ApiError } from '../lib/api';
import { cn } from '../lib/cn';
import { formatDate, formatNumber, formatShillingsCompact } from '../lib/format';
import { useAuth } from '../features/auth/AuthContext';
import { flocksService } from '../services/flocks';
import { reportsService } from '../services/reports';
import { currentNairobiMonthStart, todayNairobiDate } from './supplierLabels';

type DatePreset = '7d' | '30d' | 'this-month' | 'last-month' | 'custom';

const PRESET_OPTIONS: ReadonlyArray<{ value: DatePreset; label: string }> = [
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'this-month', label: 'This month' },
  { value: 'last-month', label: 'Last month' },
  { value: 'custom', label: 'Custom' },
];

const FLOCK_FILTER_SLUGS = new Set<ReportSlug>([
  'egg-production',
  'mortality',
  'flock-performance',
  'feed-use',
]);

const EMPTY_STATE_COPY: Record<ReportSlug, { title: string; description: string }> = {
  'egg-production': {
    title: 'No egg collections in this period',
    description: 'Try a wider date range, clear the flock filter, or record collections under Eggs.',
  },
  mortality: {
    title: 'No mortality events in this period',
    description: 'No deaths were recorded for this filter. Try a wider date range or another flock.',
  },
  'flock-performance': {
    title: 'No flock activity in this period',
    description: 'No active flocks matched this range and filter. Try a wider date range or select all flocks.',
  },
  sales: {
    title: 'No confirmed sales in this period',
    description: 'Confirmed orders and verified payments in this range will appear here. Try a wider date range.',
  },
  'finance-pnl': {
    title: 'No income or expense entries in this period',
    description: 'Try a wider date range or record entries under Finance.',
  },
  suppliers: {
    title: 'No supplier records in this period',
    description: 'Try a wider date range or add suppliers and deliveries under Suppliers.',
  },
  'feed-use': {
    title: 'No feed movements in this period',
    description: 'Try a wider date range, clear the flock filter, or record movements under Feed.',
  },
};

const PAGE_SIZE = 20;

function isReportSlug(value: string | null): value is ReportSlug {
  return value !== null && (REPORT_SLUGS as readonly string[]).includes(value);
}

function isDatePreset(value: string | null): value is DatePreset {
  return value !== null && PRESET_OPTIONS.some((p) => p.value === value);
}

function isIsoDate(value: string | null): value is string {
  return value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function addDaysIso(iso: string, deltaDays: number): string {
  const [y = 2026, m = 1, d = 1] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

function inclusiveDaysBetween(from: string, to: string): number {
  const [fy = 2026, fm = 1, fd = 1] = from.split('-').map(Number);
  const [ty = 2026, tm = 1, td = 1] = to.split('-').map(Number);
  const start = Date.UTC(fy, fm - 1, fd);
  const end = Date.UTC(ty, tm - 1, td);
  return Math.floor((end - start) / 86_400_000) + 1;
}

function lastMonthRange(today: string): { from: string; to: string } {
  const [y = 2026, m = 1] = today.split('-').map(Number);
  const prevEnd = new Date(Date.UTC(y, m - 1, 0));
  const prevStart = new Date(Date.UTC(prevEnd.getUTCFullYear(), prevEnd.getUTCMonth(), 1));
  return {
    from: prevStart.toISOString().slice(0, 10),
    to: prevEnd.toISOString().slice(0, 10),
  };
}

function getPresetRange(preset: Exclude<DatePreset, 'custom'>, today: string): { from: string; to: string } {
  switch (preset) {
    case '7d':
      return { from: addDaysIso(today, -6), to: today };
    case '30d':
      return { from: addDaysIso(today, -29), to: today };
    case 'this-month':
      return { from: currentNairobiMonthStart(), to: today };
    case 'last-month':
      return lastMonthRange(today);
  }
}

function formatMetricValue(value: number | null, format: ReportMetricFormat): string {
  if (value === null || Number.isNaN(value)) return 'Not enough data';
  switch (format) {
    case 'integer':
      return formatNumber(Math.round(value));
    case 'decimal':
      return value.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    case 'percent':
      return `${value.toFixed(1)}%`;
    case 'currency_minor':
      return formatKsh(value);
    case 'kg':
      return `${value.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kg`;
    case 'grams':
      return `${value.toLocaleString('en-KE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} g`;
    case 'trays':
      return Number.isInteger(value)
        ? `${formatNumber(value)} trays`
        : `${value.toLocaleString('en-KE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} trays`;
  }
}

function formatCellValue(
  raw: string | number | boolean | null | undefined,
  format: ReportColumnDef['format'],
): string {
  if (raw === null || raw === undefined || raw === '') return '—';
  if (typeof raw === 'boolean') return raw ? 'Yes' : 'No';
  if (format === 'date') return typeof raw === 'string' ? formatDate(raw) : String(raw);
  if (format === 'text') return String(raw);
  if (typeof raw === 'number') {
    if (Number.isNaN(raw)) return '—';
    switch (format) {
      case 'integer':
        return formatNumber(Math.round(raw));
      case 'decimal':
        return raw.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      case 'percent':
        return `${raw.toFixed(1)}%`;
      case 'currency_minor':
        return formatKsh(raw);
      case 'kg':
        return `${raw.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kg`;
      case 'grams':
        return `${raw.toLocaleString('en-KE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} g`;
      case 'trays':
        return Number.isInteger(raw)
          ? formatNumber(raw)
          : raw.toLocaleString('en-KE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    }
  }
  return String(raw);
}

function formatDeltaMagnitude(change: number, format: ReportMetricFormat): string {
  const abs = Math.abs(change);
  switch (format) {
    case 'integer':
      return formatNumber(Math.round(abs));
    case 'decimal':
      return abs.toFixed(2);
    case 'percent':
      return `${abs.toFixed(1)} pp`;
    case 'currency_minor':
      return formatKsh(abs);
    case 'kg':
      return `${abs.toFixed(2)} kg`;
    case 'grams':
      return `${abs.toFixed(1)} g`;
    case 'trays':
      return Number.isInteger(abs) ? `${formatNumber(abs)} trays` : `${abs.toFixed(1)} trays`;
  }
}

function getDeltaTone(delta: number, polarity: ReportMetricPolarity): string {
  if (delta === 0 || polarity === 'neutral') return 'text-ink-muted';
  const favourable =
    (polarity === 'higher_is_better' && delta > 0) ||
    (polarity === 'lower_is_better' && delta < 0);
  return favourable ? 'text-pine' : 'text-brick-text';
}

function formatComparisonBadge(metric: ReportSummaryMetric): {
  text: string;
  toneClass: string;
  direction: 'up' | 'down' | 'flat';
} | null {
  if (metric.previousValue === null) return null;
  const delta =
    metric.change !== null
      ? metric.change
      : metric.value !== null
        ? metric.value - metric.previousValue
        : null;
  if (delta === null) return null;

  if (delta === 0) {
    return {
      text: 'no change',
      toneClass: getDeltaTone(0, metric.polarity),
      direction: 'flat',
    };
  }

  const direction = delta > 0 ? 'up' : 'down';
  const magnitude =
    metric.changePct !== null && Number.isFinite(metric.changePct)
      ? `${Math.abs(metric.changePct).toFixed(1)}%`
      : formatDeltaMagnitude(delta, metric.format);

  return {
    text: `${direction} ${magnitude}`,
    toneClass: getDeltaTone(delta, metric.polarity),
    direction,
  };
}

function formatChartValue(unit: string, value: number): string {
  if (unit === 'KES_minor') return formatShillingsCompact(value);
  return formatNumber(Math.round(value * 100) / 100);
}

function validateDateRange(from: string, to: string, today: string): string | null {
  if (!isIsoDate(from) || !isIsoDate(to)) {
    return 'Enter both start and end dates.';
  }
  if (from > today || to > today) {
    return 'Dates cannot be in the future.';
  }
  if (from > to) {
    return 'Start date cannot be after end date.';
  }
  if (inclusiveDaysBetween(from, to) > REPORT_MAX_RANGE_DAYS) {
    return `Date range cannot exceed ${REPORT_MAX_RANGE_DAYS} days.`;
  }
  return null;
}

export function ReportsPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();
  const today = useMemo(() => todayNairobiDate(), []);
  const chartContainerRef = useRef<HTMLDivElement>(null);

  const reportParam = searchParams.get('report');
  const slug: ReportSlug = isReportSlug(reportParam) ? reportParam : 'egg-production';

  const rawFrom = searchParams.get('from');
  const rawTo = searchParams.get('to');
  const rawPreset = searchParams.get('preset');
  const preset: DatePreset = isDatePreset(rawPreset)
    ? rawPreset
    : isIsoDate(rawFrom) || isIsoDate(rawTo)
      ? 'custom'
      : '30d';

  const defaultRange = useMemo(
    () => (preset === 'custom' ? getPresetRange('30d', today) : getPresetRange(preset, today)),
    [preset, today],
  );
  const from = isIsoDate(rawFrom) ? rawFrom : defaultRange.from;
  const to = isIsoDate(rawTo) ? rawTo : defaultRange.to;

  const rawFlockId = searchParams.get('flockId');
  const parsedFlockId = rawFlockId ? Number(rawFlockId) : undefined;
  const supportsFlockFilter = FLOCK_FILTER_SLUGS.has(slug);
  const flockId =
    supportsFlockFilter && parsedFlockId !== undefined && Number.isInteger(parsedFlockId) && parsedFlockId > 0
      ? parsedFlockId
      : undefined;

  const compare = searchParams.get('compare') === 'true';

  const [sortKey, setSortKey] = useState<string>('');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [activeSeriesKey, setActiveSeriesKey] = useState<string>('');
  const [defsOpen, setDefsOpen] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const dateValidationError = useMemo(() => validateDateRange(from, to, today), [from, to, today]);

  const queryParams = useMemo(
    () => ({
      from,
      to,
      ...(flockId !== undefined ? { flockId } : {}),
      compare,
    }),
    [from, to, flockId, compare],
  );

  const flocksQuery = useQuery({
    queryKey: ['flocks', 'report-filter'],
    queryFn: () => flocksService.list({ pageSize: 100 }),
    enabled: supportsFlockFilter,
  });

  const reportQuery = useQuery({
    queryKey: ['reports', slug, from, to, flockId ?? null, compare],
    queryFn: () => reportsService.get(slug, queryParams),
    enabled: dateValidationError === null,
  });

  useEffect(() => {
    setPage(1);
    setSortKey('');
    setSortDir('asc');
    setActiveSeriesKey('');
    setExportError(null);
  }, [slug]);

  useEffect(() => {
    setPage(1);
  }, [from, to, flockId, compare, sortKey, sortDir]);

  const updateParams = (updates: Record<string, string | undefined>) => {
    const next = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(updates)) {
      if (v === undefined || v === '') next.delete(k);
      else next.set(k, v);
    }
    setSearchParams(next, { replace: true });
  };

  const handleSelectReport = (nextSlug: ReportSlug) => {
    updateParams({
      report: nextSlug,
      flockId: FLOCK_FILTER_SLUGS.has(nextSlug) ? (flockId ? String(flockId) : undefined) : undefined,
    });
  };

  const handleSelectPreset = (nextPreset: DatePreset) => {
    if (nextPreset === 'custom') {
      updateParams({ preset: 'custom', from, to });
      return;
    }
    const range = getPresetRange(nextPreset, today);
    updateParams({ preset: nextPreset, from: range.from, to: range.to });
  };

  const handleCustomDateChange = (field: 'from' | 'to', value: string) => {
    updateParams({
      preset: 'custom',
      from: field === 'from' ? value : from,
      to: field === 'to' ? value : to,
    });
  };

  const handleFlockChange = (value: string) => {
    updateParams({ flockId: value || undefined });
  };

  const handleCompareToggle = (checked: boolean) => {
    updateParams({ compare: checked ? 'true' : undefined });
  };

  const handleDownloadCsv = async () => {
    if (dateValidationError) return;
    setExportError(null);
    setIsDownloading(true);
    try {
      const filename = await reportsService.downloadCsv(slug, queryParams);
      toast.show(`Downloaded ${filename}`, 'success');
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'Could not download CSV report. Try again.';
      setExportError(message);
    } finally {
      setIsDownloading(false);
    }
  };

  const handleExportPdf = async () => {
    if (dateValidationError || !report) return;
    setExportError(null);
    setIsExportingPdf(true);
    try {
      const { exportReportPdf } = await import('../lib/reportPdf');
      const chartSvg = chartContainerRef.current?.querySelector('svg') ?? null;
      const filename = await exportReportPdf({
        report,
        compare,
        generatedBy: user?.fullName ?? 'Staff',
        chartSvg,
      });
      void reportsService
        .logPdfExport(slug, {
          from: report.range.from,
          to: report.range.to,
          rowCount: report.rows.length,
        })
        .catch(() => {});
      toast.show(`Downloaded ${filename}`, 'success');
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Could not export PDF report. Try again.';
      setExportError(message);
    } finally {
      setIsExportingPdf(false);
    }
  };

  const report = reportQuery.data;
  const definitions = report?.definitions ?? REPORT_DEFINITIONS[slug];
  const emptyCopy = EMPTY_STATE_COPY[slug];

  const effectiveSortKey = useMemo(() => {
    if (!report) return '';
    if (sortKey && report.columns.some((c) => c.key === sortKey)) return sortKey;
    return report.columns[0]?.key ?? '';
  }, [report, sortKey]);

  const sortedRows = useMemo(() => {
    if (!report) return [];
    const copy = [...report.rows];
    if (!effectiveSortKey) return copy;
    const dir = sortDir === 'asc' ? 1 : -1;
    copy.sort((a, b) => {
      const av = a[effectiveSortKey];
      const bv = b[effectiveSortKey];
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
      if (typeof av === 'boolean' && typeof bv === 'boolean') return (Number(av) - Number(bv)) * dir;
      return String(av).localeCompare(String(bv)) * dir;
    });
    return copy;
  }, [report, effectiveSortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRows = useMemo(
    () => sortedRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [sortedRows, safePage],
  );

  const tableColumns: Column<Record<string, string | number | boolean | null>>[] = useMemo(() => {
    if (!report) return [];
    return report.columns.map((col, idx) => ({
      key: col.key,
      header: col.label,
      primary: idx === 0,
      align: col.format === 'text' || col.format === 'date' ? 'left' : 'right',
      render: (row) => formatCellValue(row[col.key], col.format),
    }));
  }, [report]);

  const totalEntries = useMemo(() => {
    if (!report) return [];
    return report.columns
      .map((col) => {
        const val = report.totals[col.key];
        if (val === undefined || val === null || val === '') return null;
        return {
          key: col.key,
          label: col.label,
          formatted: formatCellValue(val, col.format),
        };
      })
      .filter((item): item is { key: string; label: string; formatted: string } => item !== null);
  }, [report]);

  const seriesList = report?.series.series ?? [];
  const selectedSeries =
    seriesList.find((s) => s.key === activeSeriesKey) ?? seriesList[0] ?? null;

  const lineData = useMemo(() => {
    if (!report || !selectedSeries) return [];
    return report.series.points.map((pt) => ({
      label: pt.label,
      value: pt.values[selectedSeries.key] ?? 0,
    }));
  }, [report, selectedSeries]);

  const barData = useMemo(() => {
    if (!report) return [];
    return report.series.points.map((pt) => ({
      label: pt.label,
      values: report.series.series.map((s) => pt.values[s.key] ?? 0),
    }));
  }, [report]);

  const chartSummaryText = useMemo(() => {
    if (!report || report.series.points.length === 0) {
      return 'No trend data is available for the selected range.';
    }
    const mode = report.granularity === 'daily' ? 'daily' : 'monthly';
    const pointCount = report.series.points.length;
    const rangeLabel = `${formatDate(report.range.from)} to ${formatDate(report.range.to)}`;
    if (report.granularity === 'daily' && selectedSeries) {
      const vals = lineData.map((d) => d.value);
      const maxVal = Math.max(...vals);
      const fmt = (v: number) =>
        report.series.unit === 'KES_minor' ? formatKsh(v) : formatNumber(Math.round(v * 100) / 100);
      return `Showing ${mode} ${selectedSeries.label.toLowerCase()} across ${pointCount} days (${rangeLabel}). Peak: ${fmt(maxVal)}.`;
    }
    return `Showing ${mode} totals across ${pointCount} periods (${rangeLabel}).`;
  }, [report, selectedSeries, lineData]);

  const reportOptions = useMemo(
    () => REPORT_SLUGS.map((s) => ({ value: s, label: REPORT_DEFINITIONS[s].title })),
    [],
  );

  const flockOptions = useMemo(
    () => [
      { value: '', label: 'All flocks' },
      ...(flocksQuery.data?.items ?? []).map((f) => ({
        value: String(f.id),
        label: f.reference,
      })),
    ],
    [flocksQuery.data],
  );

  const sortOptions = useMemo(
    () => (report?.columns ?? []).map((c) => ({ value: c.key, label: c.label })),
    [report],
  );

  return (
    <div className="min-w-0 overflow-x-hidden">
      <PageHeader
        title="Reports"
        description="Read-only farm performance, sales, finance, supplier, and feed summaries."
        actions={
          <div data-print-hide className="flex flex-wrap items-center gap-sm">
            <Button
              variant="secondary"
              className="min-h-[44px]"
              onClick={() => void handleDownloadCsv()}
              disabled={isDownloading || isExportingPdf || reportQuery.isLoading || dateValidationError !== null}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              {isDownloading ? 'Exporting…' : 'Export CSV'}
            </Button>
            <Button
              variant="secondary"
              className="min-h-[44px]"
              onClick={() => void handleExportPdf()}
              disabled={isExportingPdf || isDownloading || reportQuery.isLoading || !report || dateValidationError !== null}
            >
              <FileText className="h-4 w-4" aria-hidden="true" />
              {isExportingPdf ? 'Exporting PDF…' : 'Export PDF'}
            </Button>
          </div>
        }
      />

      <div className="flex flex-col gap-lg lg:flex-row lg:items-start">
        {/* Desktop left report selector */}
        <nav
          data-print-hide
          aria-label="Report list"
          className="hidden w-[240px] shrink-0 flex-col gap-xs rounded-panel border border-border bg-white p-sm lg:flex"
        >
          {REPORT_SLUGS.map((s) => {
            const active = s === slug;
            return (
              <button
                key={s}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => handleSelectReport(s)}
                className={cn(
                  'min-h-[44px] w-full rounded-control px-md py-sm text-left text-body-md transition-colors duration-state-change',
                  active
                    ? 'bg-pine text-on-primary font-medium'
                    : 'text-ink hover:bg-surface-subtle',
                )}
              >
                {REPORT_DEFINITIONS[s].title}
              </button>
            );
          })}
        </nav>

        <div className="flex min-w-0 flex-1 flex-col gap-lg">
          {/* Mobile report dropdown */}
          <div data-print-hide className="lg:hidden">
            <SelectField
              label="Report"
              value={slug}
              options={reportOptions}
              onChange={(e) => handleSelectReport(e.target.value as ReportSlug)}
              className="min-h-[44px]"
            />
          </div>

          {/* Filter bar */}
          <Panel data-print-hide>
            <div className="flex flex-col gap-md">
              <div className="flex flex-wrap gap-xs" role="group" aria-label="Date range presets">
                {PRESET_OPTIONS.map((opt) => {
                  const active = preset === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleSelectPreset(opt.value)}
                      className={cn(
                        'min-h-[44px] rounded-control border px-md py-xs text-label-md transition-colors duration-state-change',
                        active
                          ? 'border-pine bg-pine text-on-primary'
                          : 'border-border bg-white text-ink hover:bg-surface-subtle',
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 gap-md sm:grid-cols-2 xl:grid-cols-4">
                <TextField
                  label="From"
                  type="date"
                  value={from}
                  max={today}
                  onChange={(e) => handleCustomDateChange('from', e.target.value)}
                  className="min-h-[44px]"
                />
                <TextField
                  label="To"
                  type="date"
                  value={to}
                  max={today}
                  onChange={(e) => handleCustomDateChange('to', e.target.value)}
                  className="min-h-[44px]"
                />
                {supportsFlockFilter ? (
                  <SelectField
                    label="Flock"
                    value={flockId ? String(flockId) : ''}
                    options={flockOptions}
                    onChange={(e) => handleFlockChange(e.target.value)}
                    className="min-h-[44px]"
                  />
                ) : null}
                <div className="flex items-end">
                  <label className="flex min-h-[44px] w-full cursor-pointer items-center gap-sm rounded-control border border-border bg-white px-md text-body-md text-ink">
                    <input
                      type="checkbox"
                      checked={compare}
                      onChange={(e) => handleCompareToggle(e.target.checked)}
                      className="h-4 w-4 accent-pine"
                    />
                    <span>Compare with previous period</span>
                  </label>
                </div>
              </div>

              {dateValidationError ? (
                <div
                  role="alert"
                  className="rounded-control border border-brick bg-surface-subtle px-md py-sm text-body-sm text-brick-text"
                >
                  {dateValidationError}
                </div>
              ) : null}

              {exportError ? (
                <div
                  role="alert"
                  className="rounded-control border border-brick bg-surface-subtle px-md py-sm text-body-sm text-brick-text"
                >
                  {exportError}
                </div>
              ) : null}
            </div>
          </Panel>

          {/* Main report body */}
          {dateValidationError ? null : reportQuery.isLoading ? (
            <Panel>
              <div role="status" aria-live="polite" className="flex flex-col gap-md">
                <p className="text-body-md text-ink-muted">Loading report…</p>
                <div className="grid grid-cols-1 gap-md sm:grid-cols-2 xl:grid-cols-3">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="h-24 animate-pulse rounded-control bg-surface-subtle" />
                  ))}
                </div>
                <div className="h-56 animate-pulse rounded-control bg-surface-subtle" />
              </div>
            </Panel>
          ) : reportQuery.isError ? (
            <Panel>
              <div role="alert" className="flex flex-col items-start gap-md">
                <p className="text-body-md text-brick-text">
                  {reportQuery.error instanceof ApiError
                    ? reportQuery.error.message
                    : 'Could not load this report. Try again.'}
                </p>
                <Button
                  variant="secondary"
                  className="min-h-[44px]"
                  onClick={() => void reportQuery.refetch()}
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  Retry
                </Button>
              </div>
            </Panel>
          ) : report ? (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-sm">
                <h2 className="text-section-title text-ink">{report.title}</h2>
                <p className="text-label-sm text-ink-muted">
                  {formatDate(report.range.from)} to {formatDate(report.range.to)} ({report.range.days} days)
                  {report.comparisonRange
                    ? ` · vs ${formatDate(report.comparisonRange.from)} to ${formatDate(report.comparisonRange.to)}`
                    : ''}
                </p>
              </div>

              {/* Summary strip */}
              <section
                aria-label="Report summary"
                className="grid grid-cols-1 gap-md sm:grid-cols-2 xl:grid-cols-3"
              >
                {report.summary.map((metric) => {
                  const badge = compare ? formatComparisonBadge(metric) : null;
                  return (
                    <div
                      key={metric.key}
                      className="rounded-panel border border-border bg-white p-lg"
                    >
                      <p className="text-label-sm text-ink-muted">{metric.label}</p>
                      <p className="mt-xs text-section-title tabular-nums text-ink">
                        {formatMetricValue(metric.value, metric.format)}
                      </p>
                      {compare ? (
                        <div className="mt-xs flex flex-wrap items-center gap-xs text-label-sm">
                          <span className="text-ink-muted">
                            Previous: {formatMetricValue(metric.previousValue, metric.format)}
                          </span>
                          {badge ? (
                            <span
                              className={cn(
                                'inline-flex items-center gap-1 font-medium',
                                badge.toneClass,
                              )}
                            >
                              {badge.direction === 'up' ? (
                                <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : badge.direction === 'down' ? (
                                <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : (
                                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              <span>{badge.text}</span>
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </section>

              {/* Trend chart */}
              <Panel title={report.granularity === 'daily' ? 'Daily trend' : 'Monthly trend'}>
                {report.granularity === 'daily' && seriesList.length > 1 ? (
                  <div className="mb-md flex flex-wrap gap-xs" role="group" aria-label="Chart series">
                    {seriesList.map((s) => {
                      const active = selectedSeries?.key === s.key;
                      return (
                        <button
                          key={s.key}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setActiveSeriesKey(s.key)}
                          className={cn(
                            'min-h-[44px] rounded-control border px-sm py-xs text-label-sm transition-colors duration-state-change',
                            active
                              ? 'border-pine bg-pine text-on-primary'
                              : 'border-border bg-white text-ink hover:bg-surface-subtle',
                          )}
                        >
                          {s.label}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
                <p className="mb-md text-body-sm text-ink-muted">{chartSummaryText}</p>
                <div ref={chartContainerRef}>
                  {report.series.points.length === 0 ? (
                    <p className="text-body-sm text-ink-muted">No chart points for this period.</p>
                  ) : report.granularity === 'daily' ? (
                    <LineChart
                      data={lineData}
                      ariaLabel={chartSummaryText}
                      formatValue={(v) => formatChartValue(report.series.unit, v)}
                    />
                  ) : (
                    <BarChart
                      series={report.series.series.map((s) => ({ name: s.label, color: s.color }))}
                      data={barData}
                      ariaLabel={chartSummaryText}
                      formatValue={(v) => formatChartValue(report.series.unit, v)}
                    />
                  )}
                </div>
              </Panel>

              {/* Data table */}
              <Panel title="Detailed breakdown" flush>
                {report.rows.length > 0 && sortOptions.length > 0 ? (
                  <div data-print-hide className="flex flex-wrap items-end gap-sm border-b border-border px-lg py-md">
                    <div className="min-w-[160px] flex-1 sm:flex-none">
                      <SelectField
                        label="Sort by"
                        value={effectiveSortKey}
                        options={sortOptions}
                        onChange={(e) => setSortKey(e.target.value)}
                        className="min-h-[44px]"
                      />
                    </div>
                    <Button
                      variant="secondary"
                      className="min-h-[44px]"
                      onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                    >
                      {sortDir === 'asc' ? 'Ascending' : 'Descending'}
                    </Button>
                  </div>
                ) : null}
                <DataTable
                  columns={tableColumns}
                  rows={pagedRows}
                  rowKey={(row) => {
                    const base = report.columns.map((c) => String(row[c.key] ?? '')).join('|');
                    return `${safePage}-${pagedRows.indexOf(row)}-${base}`;
                  }}
                  caption={`${report.title} breakdown table`}
                  empty={
                    <div className="p-lg">
                      <EmptyState title={emptyCopy.title} description={emptyCopy.description} />
                    </div>
                  }
                />

                {report.rows.length > 0 && totalEntries.length > 0 ? (
                  <div
                    aria-label="Report totals"
                    className="flex flex-wrap items-center gap-x-lg gap-y-xs border-t border-border bg-surface-subtle px-lg py-md"
                  >
                    <span className="text-label-md font-medium text-ink">Totals</span>
                    {totalEntries.map((item) => (
                      <span key={item.key} className="text-body-sm text-ink tabular-nums">
                        <span className="text-ink-muted">{item.label}: </span>
                        <span className="font-medium">{item.formatted}</span>
                      </span>
                    ))}
                  </div>
                ) : null}

                {totalPages > 1 ? (
                  <div data-print-hide className="flex items-center justify-between gap-md border-t border-border px-lg py-md">
                    <span className="text-body-sm text-ink-muted">
                      Page {safePage} of {totalPages}
                    </span>
                    <div className="flex gap-xs">
                      <Button
                        variant="secondary"
                        className="min-h-[44px]"
                        disabled={safePage <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                      >
                        Previous
                      </Button>
                      <Button
                        variant="secondary"
                        className="min-h-[44px]"
                        disabled={safePage >= totalPages}
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      >
                        Next
                      </Button>
                    </div>
                  </div>
                ) : null}
              </Panel>

              {/* Collapsible calculation notes */}
              <section className="rounded-panel border border-border bg-white">
                <button
                  type="button"
                  aria-expanded={defsOpen}
                  onClick={() => setDefsOpen((open) => !open)}
                  className="flex min-h-[44px] w-full items-center justify-between gap-md px-lg py-md text-left text-section-title text-ink"
                >
                  <span>How this is calculated</span>
                  {defsOpen ? (
                    <ChevronUp data-print-hide className="h-5 w-5 text-ink-muted" aria-hidden="true" />
                  ) : (
                    <ChevronDown data-print-hide className="h-5 w-5 text-ink-muted" aria-hidden="true" />
                  )}
                </button>
                {defsOpen ? (
                  <div className="flex flex-col gap-md border-t border-border p-lg text-body-sm text-ink">
                    <p className="text-ink-muted">{definitions.summary}</p>
                    <div>
                      <h3 className="mb-xs text-label-md font-medium text-ink">Metrics</h3>
                      <ul className="flex flex-col gap-xs">
                        {definitions.metrics.map((m) => (
                          <li key={m.name}>
                            <span className="font-medium">{m.name}:</span> {m.formula}
                          </li>
                        ))}
                      </ul>
                    </div>
                    {definitions.limitations.length > 0 ? (
                      <div>
                        <h3 className="mb-xs text-label-md font-medium text-ink">Limitations</h3>
                        <ul className="list-disc space-y-1 pl-5 text-ink-muted">
                          {definitions.limitations.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {definitions.cannotTellYou.length > 0 ? (
                      <div>
                        <h3 className="mb-xs text-label-md font-medium text-ink">
                          What this report cannot tell you
                        </h3>
                        <ul className="list-disc space-y-1 pl-5 text-ink-muted">
                          {definitions.cannotTellYou.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {report.notes.length > 0 ? (
                      <div>
                        <h3 className="mb-xs text-label-md font-medium text-ink">Notes</h3>
                        <ul className="list-disc space-y-1 pl-5 text-ink-muted">
                          {report.notes.map((note) => (
                            <li key={note}>{note}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </section>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
