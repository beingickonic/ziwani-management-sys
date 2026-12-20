import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  REPORT_DEFINITIONS,
  REPORT_SLUGS,
  type ReportResponse,
  type ReportSlug,
  type Role,
} from '@ziwani/shared';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RequireRole } from '../app/RouteGuards';
import { ToastProvider } from '../components';
import { ApiError } from '../lib/api';
import { flatNav } from '../lib/navigation';
import { flocksService } from '../services/flocks';
import { reportsService } from '../services/reports';
import { ReportsPage } from './ReportsPage';

const useAuthMock = vi.fn();
vi.mock('../features/auth/AuthContext', () => ({ useAuth: () => useAuthMock() }));

const exportReportPdfMock = vi.fn();
vi.mock('../lib/reportPdf', () => ({
  exportReportPdf: (...args: unknown[]) => exportReportPdfMock(...args),
}));

function makeReport(slug: ReportSlug, overrides: Partial<ReportResponse> = {}): ReportResponse {
  const def = REPORT_DEFINITIONS[slug];
  return {
    slug,
    title: def.title,
    range: { from: '2026-11-21', to: '2026-12-20', days: 30, clampedToToday: false },
    comparisonRange: null,
    granularity: slug === 'finance-pnl' ? 'monthly' : 'daily',
    generatedAt: '2026-12-20T10:00:00.000Z',
    queryCount: 3,
    summary: [
      {
        key: 'primaryMetric',
        label: 'Primary metric',
        format: slug === 'finance-pnl' || slug === 'sales' || slug === 'suppliers' ? 'currency_minor' : 'integer',
        value: slug === 'finance-pnl' || slug === 'sales' || slug === 'suppliers' ? 250_000 : 1200,
        previousValue: null,
        change: null,
        changePct: null,
        polarity: 'higher_is_better',
      },
    ],
    series: {
      granularity: slug === 'finance-pnl' ? 'monthly' : 'daily',
      unit: slug === 'finance-pnl' || slug === 'sales' || slug === 'suppliers' ? 'KES_minor' : 'eggs',
      series: [{ key: 'main', label: 'Main', color: '#1F4D3A' }],
      points: [
        { bucket: '2026-12-19', label: '19/12', values: { main: 100 } },
        { bucket: '2026-12-20', label: '20/12', values: { main: 150 } },
      ],
    },
    columns: [
      { key: 'label', label: 'Item', format: 'text' },
      { key: 'amount', label: 'Value', format: 'integer' },
    ],
    rows: [{ label: `${def.title} row 1`, amount: 42 }],
    totals: { label: 'All items', amount: 42 },
    notes: [`Server note for ${slug}.`],
    definitions: def,
    ...overrides,
  };
}

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location-probe">{`${location.pathname}${location.search}`}</div>;
}

function renderReports(initialEntry = '/reports') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route element={<RequireRole roles={['ADMIN', 'MANAGER']} />}>
              <Route
                path="/reports"
                element={
                  <>
                    <ReportsPage />
                    <LocationProbe />
                  </>
                }
              />
            </Route>
            <Route path="/denied" element={<p>Denied</p>} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('ReportsPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    exportReportPdfMock.mockReset();
    useAuthMock.mockReturnValue({
      user: { id: 1, fullName: 'Admin User', email: 'admin@ziwani.local', role: 'ADMIN' as Role },
    });
    vi.spyOn(flocksService, 'list').mockResolvedValue({
      items: [
        {
          id: 7,
          reference: 'FLK-2026-01',
          name: 'Layer Batch 1',
          poultryType: 'LAYER',
          breed: 'ISA Brown',
          purpose: 'EGG_PRODUCTION',
          initialPopulation: 500,
          currentPopulation: 480,
          arrivalDate: '2026-06-01',
          sourceName: null,
          houseId: 1,
          houseCode: 'H1',
          houseName: 'House 1',
          status: 'ACTIVE',
          closedAt: null,
          notes: null,
          createdAt: '2026-06-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z',
        },
      ],
      total: 1,
      page: 1,
      pageSize: 100,
    });
  });

  it('shows Reports in navigation and routes only for ADMIN and MANAGER, hiding it from other roles', () => {
    const allowedRoles: Role[] = ['ADMIN', 'MANAGER'];
    const deniedRoles: Role[] = ['WORKER', 'DISPATCHER', 'DRIVER', 'CUSTOMER'];

    for (const role of allowedRoles) {
      expect(flatNav(role).some((item) => item.to === '/reports')).toBe(true);
    }
    for (const role of deniedRoles) {
      expect(flatNav(role).some((item) => item.to === '/reports')).toBe(false);
    }

    vi.spyOn(reportsService, 'get').mockResolvedValue(makeReport('egg-production'));
    const { unmount } = renderReports('/reports');
    expect(screen.getByRole('heading', { name: 'Reports' })).toBeInTheDocument();
    unmount();

    useAuthMock.mockReturnValue({
      user: { id: 2, fullName: 'Worker User', email: 'worker@ziwani.local', role: 'WORKER' as Role },
    });
    renderReports('/reports');
    expect(screen.queryByRole('heading', { name: 'Reports' })).not.toBeInTheDocument();
  });

  it('renders each of the seven reports with summary, chart, and table from mocked responses', async () => {
    const getSpy = vi.spyOn(reportsService, 'get').mockImplementation(async (slug) => makeReport(slug));

    for (const slug of REPORT_SLUGS) {
      const def = REPORT_DEFINITIONS[slug];
      const { unmount } = renderReports(`/reports?report=${slug}`);

      await waitFor(() => {
        expect(getSpy).toHaveBeenCalledWith(slug, expect.any(Object));
      });
      expect(await screen.findByRole('heading', { name: def.title })).toBeInTheDocument();
      expect(screen.getByLabelText('Report summary')).toBeInTheDocument();
      expect(screen.getByRole('img')).toBeInTheDocument();
      expect(screen.getAllByText(`${def.title} row 1`).length).toBeGreaterThanOrEqual(1);
      unmount();
    }
  });

  it('supports preset ranges, custom date range, and blocks future custom dates', async () => {
    const user = userEvent.setup();
    const getSpy = vi.spyOn(reportsService, 'get').mockResolvedValue(makeReport('egg-production'));

    renderReports('/reports');
    await waitFor(() => expect(getSpy).toHaveBeenCalledTimes(1));

    await user.click(screen.getByRole('button', { name: 'Last 7 days' }));
    await waitFor(() => {
      expect(screen.getByTestId('location-probe').textContent).toContain('preset=7d');
    });

    await user.click(screen.getByRole('button', { name: 'Custom' }));
    const fromInput = screen.getByLabelText('From');
    const toInput = screen.getByLabelText('To');
    const callsBeforeFuture = getSpy.mock.calls.length;

    fireEvent.change(fromInput, { target: { value: '2099-01-01' } });
    fireEvent.change(toInput, { target: { value: '2099-01-10' } });

    expect(await screen.findByRole('alert')).toHaveTextContent('Dates cannot be in the future.');
    expect(getSpy.mock.calls.length).toBe(callsBeforeFuture);
  });

  it('displays comparison previous values with directional text and good/bad semantic colors', async () => {
    vi.spyOn(reportsService, 'get').mockResolvedValue(
      makeReport('egg-production', {
        comparisonRange: { from: '2026-10-22', to: '2026-11-20', days: 30 },
        summary: [
          {
            key: 'totalEggs',
            label: 'Total eggs',
            format: 'integer',
            value: 1042,
            previousValue: 1000,
            change: 42,
            changePct: 4.2,
            polarity: 'higher_is_better',
          },
          {
            key: 'mortalityRate',
            label: 'Mortality rate',
            format: 'percent',
            value: 3.5,
            previousValue: 2.0,
            change: 1.5,
            changePct: 75.0,
            polarity: 'lower_is_better',
          },
          {
            key: 'crackedRate',
            label: 'Cracked rate',
            format: 'percent',
            value: 1.8,
            previousValue: 2.5,
            change: -0.7,
            changePct: -28.0,
            polarity: 'lower_is_better',
          },
        ],
      }),
    );

    renderReports('/reports?compare=true');
    const summary = await screen.findByLabelText('Report summary');

    expect(within(summary).getByText('Previous: 1,000')).toBeInTheDocument();
    const upGood = within(summary).getByText('up 4.2%').parentElement;
    expect(upGood).toHaveClass('text-pine');

    const upBad = within(summary).getByText('up 75.0%').parentElement;
    expect(upBad).toHaveClass('text-brick-text');

    const downGood = within(summary).getByText('down 28.0%').parentElement;
    expect(downGood).toHaveClass('text-pine');
  });

  it('round-trips selected report, dates, flockId, and compare flag through URL search params', async () => {
    const getSpy = vi.spyOn(reportsService, 'get').mockResolvedValue(makeReport('mortality'));

    renderReports('/reports?report=mortality&preset=custom&from=2026-11-01&to=2026-11-15&flockId=7&compare=true');

    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith('mortality', {
        from: '2026-11-01',
        to: '2026-11-15',
        flockId: 7,
        compare: true,
      });
    });

    expect(screen.getByLabelText('From')).toHaveValue('2026-11-01');
    expect(screen.getByLabelText('To')).toHaveValue('2026-11-15');
    expect(await screen.findByLabelText('Flock')).toHaveValue('7');
    expect(screen.getByRole('checkbox', { name: /compare with previous period/i })).toBeChecked();
  });

  it('shows "Not enough data" for null summary rates and "—" for null table cells', async () => {
    vi.spyOn(reportsService, 'get').mockResolvedValue(
      makeReport('flock-performance', {
        summary: [
          {
            key: 'layingRate',
            label: 'Laying rate',
            format: 'percent',
            value: null,
            previousValue: null,
            change: null,
            changePct: null,
            polarity: 'higher_is_better',
          },
        ],
        columns: [
          { key: 'flock', label: 'Flock', format: 'text' },
          { key: 'fcr', label: 'Feed per egg', format: 'grams' },
        ],
        rows: [{ flock: 'ROS-01', fcr: null }],
        totals: { flock: 'All flocks', fcr: null },
      }),
    );

    renderReports('/reports?report=flock-performance');
    const summary = await screen.findByLabelText('Report summary');
    expect(within(summary).getByText('Not enough data')).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(1);
  });

  it('renders loading, error with Retry button, and actionable empty state', async () => {
    const user = userEvent.setup();
    let rejectFirst!: (err: Error) => void;
    const getSpy = vi.spyOn(reportsService, 'get').mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectFirst = reject;
        }),
    );

    renderReports('/reports?report=sales');
    expect(screen.getByText('Loading report…').closest('[role="status"]')).toBeInTheDocument();

    rejectFirst(new ApiError(500, 'Could not generate report right now.'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not generate report right now.');

    getSpy.mockResolvedValueOnce(
      makeReport('sales', {
        rows: [],
        totals: {},
        series: { granularity: 'daily', unit: 'KES_minor', series: [], points: [] },
      }),
    );

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('No confirmed sales in this period')).toBeInTheDocument();
    expect(
      screen.getByText(/Confirmed orders and verified payments in this range will appear here/i),
    ).toBeInTheDocument();
  });

  it('toggles collapsible "How this is calculated" section with shared definitions and server notes', async () => {
    const user = userEvent.setup();
    vi.spyOn(reportsService, 'get').mockResolvedValue(
      makeReport('egg-production', {
        notes: ['Default packaging unit: 30-Egg Tray (30 eggs per unit).'],
      }),
    );

    renderReports('/reports?report=egg-production');
    const toggle = await screen.findByRole('button', { name: 'How this is calculated' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText(/Normal eggs \+ small eggs/i)).not.toBeInTheDocument();

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/Normal eggs \+ small eggs/i)).toBeInTheDocument();
    expect(screen.getByText('Default packaging unit: 30-Egg Tray (30 eggs per unit).')).toBeInTheDocument();
    expect(screen.getByText('What this report cannot tell you')).toBeInTheDocument();
  });

  it('triggers CSV download for the active report and current filters when Export CSV is clicked', async () => {
    const user = userEvent.setup();
    vi.spyOn(reportsService, 'get').mockResolvedValue(makeReport('feed-use'));
    const csvSpy = vi
      .spyOn(reportsService, 'downloadCsv')
      .mockResolvedValue('ziwani-feed-use-2026-11-01-to-2026-11-30.csv');

    renderReports('/reports?report=feed-use&preset=custom&from=2026-11-01&to=2026-11-30&flockId=7&compare=true');
    await screen.findByRole('heading', { name: 'Feed use' });

    await user.click(screen.getByRole('button', { name: 'Export CSV' }));

    await waitFor(() => {
      expect(csvSpy).toHaveBeenCalledWith('feed-use', {
        from: '2026-11-01',
        to: '2026-11-30',
        flockId: 7,
        compare: true,
      });
    });
  });

  it('renders mobile report selector and stacked mobile table list', async () => {
    const user = userEvent.setup();
    const getSpy = vi.spyOn(reportsService, 'get').mockImplementation(async (slug) => makeReport(slug));

    renderReports('/reports?report=egg-production');
    await screen.findByRole('heading', { name: 'Egg production' });

    const mobileSelect = screen.getByLabelText('Report');
    expect(mobileSelect).toHaveValue('egg-production');

    await user.selectOptions(mobileSelect, 'suppliers');
    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith('suppliers', expect.any(Object));
    });

    const stackedList = await screen.findByRole('list', { name: 'Supplier payments and balances breakdown table' });
    expect(stackedList).toHaveClass('md:hidden');
    expect(within(stackedList).getByText('Supplier payments and balances row 1')).toBeInTheDocument();
  });

  it('exports PDF via lazy generator, shows loading and disabled state while exporting, and calls audit export-log', async () => {
    const user = userEvent.setup();
    vi.spyOn(reportsService, 'get').mockResolvedValue(makeReport('finance-pnl'));
    const logSpy = vi.spyOn(reportsService, 'logPdfExport').mockResolvedValue(undefined);

    let resolvePdf!: (filename: string) => void;
    exportReportPdfMock.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          resolvePdf = resolve;
        }),
    );

    renderReports('/reports?report=finance-pnl');
    await screen.findByRole('heading', { name: 'Income and expenses (P&L)' });

    const pdfButton = screen.getByRole('button', { name: 'Export PDF' });
    const csvButton = screen.getByRole('button', { name: 'Export CSV' });
    await user.click(pdfButton);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Exporting PDF…' })).toBeDisabled();
    });
    expect(csvButton).toBeDisabled();
    expect(exportReportPdfMock).toHaveBeenCalledWith(
      expect.objectContaining({
        report: expect.objectContaining({ slug: 'finance-pnl' }),
        compare: false,
        generatedBy: 'Admin User',
      }),
    );

    resolvePdf('ziwani-finance-pnl-2026-11-21-to-2026-12-20.pdf');
    await waitFor(() => {
      expect(logSpy).toHaveBeenCalledWith('finance-pnl', {
        from: '2026-11-21',
        to: '2026-12-20',
        rowCount: 1,
      });
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Export PDF' })).not.toBeDisabled();
    });
  });

  it('shows an inline error banner and re-enables Export PDF when PDF generation fails', async () => {
    const user = userEvent.setup();
    vi.spyOn(reportsService, 'get').mockResolvedValue(makeReport('sales'));
    const logSpy = vi.spyOn(reportsService, 'logPdfExport').mockResolvedValue(undefined);
    exportReportPdfMock.mockRejectedValueOnce(new Error('PDF engine failed to render.'));

    renderReports('/reports?report=sales');
    await screen.findByRole('heading', { name: 'Sales' });

    await user.click(screen.getByRole('button', { name: 'Export PDF' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('PDF engine failed to render.');
    expect(screen.getByRole('button', { name: 'Export PDF' })).not.toBeDisabled();
    expect(logSpy).not.toHaveBeenCalled();
  });

  it('still succeeds PDF download when the PDF export audit log request fails', async () => {
    const user = userEvent.setup();
    vi.spyOn(reportsService, 'get').mockResolvedValue(makeReport('suppliers'));
    exportReportPdfMock.mockResolvedValueOnce('ziwani-suppliers-2026-11-21-to-2026-12-20.pdf');
    const logSpy = vi
      .spyOn(reportsService, 'logPdfExport')
      .mockRejectedValueOnce(new ApiError(500, 'Audit unavailable'));

    renderReports('/reports?report=suppliers');
    await screen.findByRole('heading', { name: 'Supplier payments and balances' });

    await user.click(screen.getByRole('button', { name: 'Export PDF' }));

    await waitFor(() => {
      expect(logSpy).toHaveBeenCalledTimes(1);
    });
    expect(
      await screen.findByText('Downloaded ziwani-suppliers-2026-11-21-to-2026-12-20.pdf'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('formats KSh with two decimals and builds deterministic PDF filenames', async () => {
    const actual = await vi.importActual<typeof import('../lib/reportPdf')>('../lib/reportPdf');
    expect(actual.formatKshTwoDecimals(123_400)).toBe('KSh 1,234.00');
    expect(actual.formatKshTwoDecimals(123_450)).toBe('KSh 1,234.50');
    expect(actual.formatKshTwoDecimals(-1_050)).toBe('-KSh 10.50');
    expect(actual.formatKshTwoDecimals(0)).toBe('KSh 0.00');
    expect(actual.buildPdfFilename('finance-pnl', '2026-11-01', '2026-11-30')).toBe(
      'ziwani-finance-pnl-2026-11-01-to-2026-11-30.pdf',
    );
  });

  it('deduplicates identical notes and limitations (trimmed, case-insensitive) in PDF footer notes', async () => {
    const actual = await vi.importActual<typeof import('../lib/reportPdf')>('../lib/reportPdf');
    expect(
      actual.deduplicateNotes(
        ['  Transport fees are excluded.  ', '', 'Note A', 'note a'],
        ['transport fees are excluded.', '  Limit B  ', '   ', 'NOTE A'],
      ),
    ).toEqual(['Transport fees are excluded.', 'Note A', 'Limit B']);
  });
});
