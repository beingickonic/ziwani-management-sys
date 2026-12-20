import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FinanceCategoryRecord, FinanceEntryRecord, FinanceSummaryResponse, Role } from '@ziwani/shared';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components';
import { buildFinanceCsv } from '../lib/financeCsv';
import { flatNav } from '../lib/navigation';
import { financeService } from '../services/finance';
import { FinancePage } from './FinancePage';

const sampleCategories: FinanceCategoryRecord[] = [
  {
    id: 1,
    name: 'Product sales',
    type: 'INCOME',
    isActive: true,
    entryCount: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 2,
    name: 'Feed purchases',
    type: 'EXPENSE',
    isActive: true,
    entryCount: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
];

const sampleEntries: FinanceEntryRecord[] = [
  {
    id: 10,
    entryDate: '2026-12-15T00:00:00.000Z',
    nairobiDate: '2026-12-15',
    type: 'INCOME',
    categoryId: 1,
    categoryName: 'Product sales',
    amountMinor: 45000,
    description: 'Order ZWN-10 payment',
    sourceType: 'ORDER_PAYMENT',
    sourceId: 55,
    createdById: 1,
    createdByName: 'Farm admin',
    voidedAt: null,
    voidedById: null,
    voidedByName: null,
    voidReason: null,
    orderCancelledRefundArranged: true,
    createdAt: '2026-12-15T00:00:00.000Z',
    updatedAt: '2026-12-15T00:00:00.000Z',
  },
];

const sampleSummary: FinanceSummaryResponse = {
  from: '2026-12-01',
  to: '2026-12-31',
  year: 2026,
  totalIncomeMinor: 45000,
  totalExpenseMinor: 0,
  netProfitMinor: 45000,
  byCategory: [
    { categoryId: 1, categoryName: 'Product sales', type: 'INCOME', totalMinor: 45000, entryCount: 1 },
  ],
  monthlyByYear: Array.from({ length: 12 }, (_, i) => ({
    month: `2026-${String(i + 1).padStart(2, '0')}`,
    incomeMinor: i === 11 ? 45000 : 0,
    expenseMinor: 0,
    netProfitMinor: i === 11 ? 45000 : 0,
  })),
};

function renderFinance() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ToastProvider>
          <FinancePage />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Phase 5A Finance UI & CSV Export', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders FinancePage summary, category breakdown, 6-month chart, and Order cancelled, refund arranged flag', async () => {
    vi.spyOn(financeService, 'listCategories').mockResolvedValue(sampleCategories);
    vi.spyOn(financeService, 'listEntries').mockResolvedValue({
      items: sampleEntries,
      total: 1,
      page: 1,
      pageSize: 50,
    });
    vi.spyOn(financeService, 'getSummary').mockResolvedValue(sampleSummary);

    renderFinance();

    expect((await screen.findAllByText('Order cancelled, refund arranged')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('KSh 450').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Category breakdown')).toBeInTheDocument();
    expect(screen.getByText('6-month income vs expenses')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  });

  it('adds income via drawer with KSh-to-minor-unit rounding', async () => {
    vi.spyOn(financeService, 'listCategories').mockResolvedValue(sampleCategories);
    vi.spyOn(financeService, 'listEntries').mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pageSize: 50,
    });
    vi.spyOn(financeService, 'getSummary').mockResolvedValue({
      ...sampleSummary,
      totalIncomeMinor: 0,
      netProfitMinor: 0,
      byCategory: [],
    });
    const createSpy = vi.spyOn(financeService, 'createEntry').mockResolvedValue(sampleEntries[0]!);

    const user = userEvent.setup();
    renderFinance();

    await user.click(await screen.findByRole('button', { name: 'Add income' }));
    await user.type(screen.getByLabelText('Amount (KSh)'), '19.995');
    await user.type(screen.getByLabelText('Description'), 'Egg tray cash sale');
    await user.click(screen.getByRole('button', { name: 'Save entry' }));

    await waitFor(() =>
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'INCOME',
          categoryId: 1,
          amountMinor: 2000,
          description: 'Egg tray cash sale',
        }),
      ),
    );
  });

  it('escapes quotes and leading = + - @ spreadsheet formula characters in CSV export', () => {
    const csv = buildFinanceCsv([
      {
        ...sampleEntries[0]!,
        description: '=SUM(A1:A2) "quoted"',
        categoryName: '+Formula',
        voidReason: '@cmd',
        voidedAt: '2026-12-15T12:00:00.000Z',
      },
    ]);
    expect(csv).toContain('"\'=SUM(A1:A2) ""quoted"""');
    expect(csv).toContain('"\'+Formula"');
  });

  it('hides Finance navigation item from WORKER, DISPATCHER, DRIVER, and CUSTOMER while showing it for ADMIN and MANAGER', () => {
    const hasFinance = (role: Role) => flatNav(role).some((i) => i.to === '/finance');

    expect(hasFinance('ADMIN')).toBe(true);
    expect(hasFinance('MANAGER')).toBe(true);
    expect(hasFinance('WORKER')).toBe(false);
    expect(hasFinance('DISPATCHER')).toBe(false);
    expect(hasFinance('DRIVER')).toBe(false);
    expect(hasFinance('CUSTOMER')).toBe(false);
  });

  it('displays SUPPLIER_PAYMENT as "Supplier payment" in FinancePage source column, filter, and CSV export', async () => {
    const supplierEntry = {
      ...sampleEntries[0]!,
      id: 99,
      type: 'EXPENSE' as const,
      sourceType: 'SUPPLIER_PAYMENT' as const,
      sourceId: 42,
      description: 'Supplier payment: Meru Millers',
    };
    vi.spyOn(financeService, 'listCategories').mockResolvedValue(sampleCategories);
    vi.spyOn(financeService, 'getSummary').mockResolvedValue(sampleSummary);
    vi.spyOn(financeService, 'listEntries').mockResolvedValue({
      items: [supplierEntry],
      total: 1,
      page: 1,
      pageSize: 50,
    });

    renderFinance();

    expect((await screen.findAllByText('Supplier payment: Meru Millers')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('option', { name: 'Supplier payment' })).toBeInTheDocument();
    expect(screen.getAllByText('Supplier payment').length).toBeGreaterThanOrEqual(2);
    const csv = buildFinanceCsv([supplierEntry]);
    expect(csv).toContain('"Supplier payment"');
  });

  it('hides Void button and shows supplier Payments tab hint on SUPPLIER_PAYMENT rows', async () => {
    const supplierEntry = {
      ...sampleEntries[0]!,
      id: 100,
      type: 'EXPENSE' as const,
      sourceType: 'SUPPLIER_PAYMENT' as const,
      sourceId: 43,
      description: 'Supplier payment: Highland Feeds',
    };
    vi.spyOn(financeService, 'listCategories').mockResolvedValue(sampleCategories);
    vi.spyOn(financeService, 'getSummary').mockResolvedValue(sampleSummary);
    vi.spyOn(financeService, 'listEntries').mockResolvedValue({
      items: [supplierEntry],
      total: 1,
      page: 1,
      pageSize: 50,
    });

    renderFinance();

    expect((await screen.findAllByText("Void it from the supplier's Payments tab.")).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByRole('button', { name: 'Void' })).not.toBeInTheDocument();
  });

  it('hides Void button on ORDER_PAYMENT rows', async () => {
    vi.spyOn(financeService, 'listCategories').mockResolvedValue(sampleCategories);
    vi.spyOn(financeService, 'getSummary').mockResolvedValue(sampleSummary);
    vi.spyOn(financeService, 'listEntries').mockResolvedValue({
      items: sampleEntries,
      total: 1,
      page: 1,
      pageSize: 50,
    });

    renderFinance();

    expect((await screen.findAllByText('Manage from the order.')).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByRole('button', { name: 'Void' })).not.toBeInTheDocument();
  });
});
