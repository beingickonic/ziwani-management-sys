import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  FinanceCategoryRecord,
  Role,
  SupplierDeliveryRecord,
  SupplierDetail,
  SupplierPaymentRecord,
  SupplierStatementResponse,
  SupplierSummary,
} from '@ziwani/shared';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RequireRole } from '../app/RouteGuards';
import { ToastProvider } from '../components';
import { ApiError } from '../lib/api';
import { flatNav } from '../lib/navigation';
import { financeService } from '../services/finance';
import { suppliersService } from '../services/suppliers';
import { SupplierDetailPage } from './SupplierDetailPage';
import { SuppliersPage } from './SuppliersPage';
import { todayNairobiDate } from './supplierLabels';

const useAuthMock = vi.fn();
vi.mock('../features/auth/AuthContext', () => ({ useAuth: () => useAuthMock() }));

const sampleCategories: FinanceCategoryRecord[] = [
  {
    id: 1,
    name: 'Product sales',
    type: 'INCOME',
    isActive: true,
    entryCount: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 3,
    name: 'Feed purchases',
    type: 'EXPENSE',
    isActive: true,
    entryCount: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 4,
    name: 'Medication and vaccines',
    type: 'EXPENSE',
    isActive: true,
    entryCount: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 9,
    name: 'Old inactive expense',
    type: 'EXPENSE',
    isActive: false,
    entryCount: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
];

const sampleSupplier: SupplierDetail = {
  id: 1,
  name: 'Meru Millers',
  contactPerson: 'Jane Mwangi',
  phone: '254712345678',
  email: 'sales@merumillers.co.ke',
  category: 'FEED',
  address: 'Meru Town',
  notes: 'Weekly supply',
  isActive: true,
  totalDeliveriesMinor: 100_000,
  totalPaymentsMinor: 25_000,
  outstandingBalanceMinor: 75_000,
  averageRating: 4.5,
  ratingCount: 2,
  defaultFinanceCategoryId: 3,
  defaultFinanceCategoryName: 'Feed purchases',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const sampleDelivery: SupplierDeliveryRecord = {
  id: 10,
  supplierId: 1,
  deliveryDate: '2026-12-10T00:00:00.000+03:00',
  nairobiDate: '2026-12-10',
  reference: 'INV-101',
  description: '50 bags layers mash',
  amountMinor: 100_000,
  notes: null,
  rating: 4,
  ratingNote: 'Good quality',
  voidedAt: null,
  voidedById: null,
  voidedByName: null,
  voidReason: null,
  createdById: 1,
  createdByName: 'Admin',
  createdAt: '2026-12-10T08:00:00.000Z',
  updatedAt: '2026-12-10T08:00:00.000Z',
};

const samplePayment: SupplierPaymentRecord = {
  id: 20,
  supplierId: 1,
  paymentDate: '2026-12-12T00:00:00.000+03:00',
  nairobiDate: '2026-12-12',
  amountMinor: 25_000,
  method: 'MPESA',
  reference: 'TXN12345',
  notes: null,
  financeCategoryId: 3,
  financeCategoryName: 'Feed purchases',
  voidedAt: null,
  voidedById: null,
  voidedByName: null,
  voidReason: null,
  createdById: 1,
  createdByName: 'Admin',
  createdAt: '2026-12-12T09:00:00.000Z',
  updatedAt: '2026-12-12T09:00:00.000Z',
};

const sampleStatement: SupplierStatementResponse = {
  supplierId: 1,
  supplierName: 'Meru Millers',
  from: '2026-12-01',
  to: '2026-12-20',
  openingBalanceMinor: 50_000,
  closingBalanceMinor: 125_000,
  totalDeliveriesMinor: 100_000,
  totalPaymentsMinor: 25_000,
  rows: [
    {
      id: 'DELIVERY-10',
      kind: 'DELIVERY',
      recordId: 10,
      nairobiDate: '2026-12-10',
      reference: 'INV-101',
      description: '50 bags layers mash',
      status: 'Active',
      debitMinor: 100_000,
      creditMinor: 0,
      runningBalanceMinor: 150_000,
      voidReason: null,
    },
    {
      id: 'DELIVERY-11',
      kind: 'DELIVERY',
      recordId: 11,
      nairobiDate: '2026-12-11',
      reference: 'INV-VOID',
      description: 'Duplicate entry',
      status: 'Voided',
      debitMinor: 30_000,
      creditMinor: 0,
      runningBalanceMinor: 150_000,
      voidReason: 'Entered twice',
    },
    {
      id: 'PAYMENT-20',
      kind: 'PAYMENT',
      recordId: 20,
      nairobiDate: '2026-12-12',
      reference: 'TXN12345',
      description: 'Payment (MPESA)',
      status: 'Active',
      debitMinor: 0,
      creditMinor: 25_000,
      runningBalanceMinor: 125_000,
      voidReason: null,
    },
  ],
};

function renderList() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ToastProvider>
          <SuppliersPage />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function renderDetail() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/suppliers/1']}>
        <ToastProvider>
          <Routes>
            <Route path="/suppliers/:id" element={<SupplierDetailPage />} />
            <Route path="/suppliers" element={<div>Suppliers list</div>} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function shiftDays(dateStr: string, delta: number): string {
  const dt = new Date(`${dateStr}T12:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

describe('Phase 5B Step 2 — Suppliers UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAuthMock.mockReturnValue({
      user: { id: 1, role: 'ADMIN', fullName: 'Farm admin', email: 'admin@ziwani.local' },
      loading: false,
      refresh: vi.fn(),
    });
    vi.spyOn(financeService, 'listCategories').mockResolvedValue(sampleCategories);
  });

  it('shows Suppliers nav and routes only for ADMIN and MANAGER and blocks other roles', () => {
    const hasSuppliers = (role: Role) => flatNav(role).some((i) => i.to === '/suppliers');
    expect(hasSuppliers('ADMIN')).toBe(true);
    expect(hasSuppliers('MANAGER')).toBe(true);
    expect(hasSuppliers('WORKER')).toBe(false);
    expect(hasSuppliers('DISPATCHER')).toBe(false);
    expect(hasSuppliers('DRIVER')).toBe(false);
    expect(hasSuppliers('CUSTOMER')).toBe(false);

    useAuthMock.mockReturnValue({
      user: { id: 5, role: 'WORKER', fullName: 'Worker', email: 'worker@ziwani.local' },
      loading: false,
      refresh: vi.fn(),
    });

    function LocationEcho() {
      const loc = useLocation();
      return <span data-testid="loc">{loc.pathname}</span>;
    }

    render(
      <MemoryRouter initialEntries={['/suppliers']}>
        <Routes>
          <Route element={<RequireRole roles={['ADMIN', 'MANAGER']} />}>
            <Route path="/suppliers" element={<SuppliersPage />} />
          </Route>
          <Route path="/today" element={<LocationEcho />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByTestId('loc')).toHaveTextContent('/today');
  });

  it('renders suppliers list with balance in brick colour when above zero and Nil when zero', async () => {
    const zeroSupplier: SupplierSummary = {
      ...sampleSupplier,
      id: 2,
      name: 'Zero Balance Vet',
      category: 'MEDICATION',
      outstandingBalanceMinor: 0,
      averageRating: null,
      ratingCount: 0,
    };
    vi.spyOn(suppliersService, 'list').mockResolvedValue({
      items: [sampleSupplier, zeroSupplier],
      total: 2,
      page: 1,
      pageSize: 100,
    });

    renderList();

    const positiveBalances = await screen.findAllByText('KSh 750');
    expect(positiveBalances.length).toBeGreaterThanOrEqual(1);
    expect(positiveBalances[0]!.className).toContain('text-brick-text');
    expect(screen.getAllByText('Nil').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('No ratings').length).toBeGreaterThanOrEqual(1);
  });

  it('shows suppliers list empty state "No suppliers yet. Add the first one."', async () => {
    vi.spyOn(suppliersService, 'list').mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pageSize: 100,
    });

    renderList();

    expect(await screen.findByText('No suppliers yet. Add the first one.')).toBeInTheDocument();
  });

  it('validates name, category, phone, and email in Add supplier drawer', async () => {
    vi.spyOn(suppliersService, 'list').mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pageSize: 100,
    });
    const createSpy = vi.spyOn(suppliersService, 'create').mockResolvedValue(sampleSupplier);

    const user = userEvent.setup({ delay: null });
    renderList();

    await user.click((await screen.findAllByRole('button', { name: 'Add supplier' }))[0]!);
    const dialog = await screen.findByRole('dialog');

    await user.type(within(dialog).getByLabelText('Phone (optional)'), 'bad');
    await user.type(within(dialog).getByLabelText('Email (optional)'), 'not-an-email');
    await user.click(within(dialog).getByRole('button', { name: 'Save supplier' }));

    expect(await within(dialog).findByText(/at least 2 characters/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/valid Kenyan mobile number/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/valid email address/i)).toBeInTheDocument();
    expect(createSpy).not.toHaveBeenCalled();
  });

  it('shows deliveries, payments, and statement empty states on SupplierDetailPage', async () => {
    vi.spyOn(suppliersService, 'get').mockResolvedValue(sampleSupplier);
    vi.spyOn(suppliersService, 'listDeliveries').mockResolvedValue([]);
    vi.spyOn(suppliersService, 'listPayments').mockResolvedValue([]);
    vi.spyOn(suppliersService, 'getStatement').mockResolvedValue({
      ...sampleStatement,
      rows: [],
    });

    const user = userEvent.setup({ delay: null });
    renderDetail();

    expect(await screen.findByText('No deliveries recorded yet.')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Payments' }));
    expect(await screen.findByText('No payments recorded yet.')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Statement' }));
    expect(await screen.findByText('No activity in this date range.')).toBeInTheDocument();
  });

  it('blocks future delivery dates in Record delivery drawer', async () => {
    vi.spyOn(suppliersService, 'get').mockResolvedValue(sampleSupplier);
    vi.spyOn(suppliersService, 'listDeliveries').mockResolvedValue([]);
    vi.spyOn(suppliersService, 'listPayments').mockResolvedValue([]);
    const createSpy = vi.spyOn(suppliersService, 'createDelivery').mockResolvedValue(sampleDelivery);

    const tomorrow = shiftDays(todayNairobiDate(), 1);
    const user = userEvent.setup({ delay: null });
    renderDetail();

    await user.click((await screen.findAllByRole('button', { name: 'Record delivery' }))[0]!);
    const dialog = await screen.findByRole('dialog');

    const dateInput = within(dialog).getByLabelText('Delivery date');
    await user.clear(dateInput);
    await user.type(dateInput, tomorrow);
    await user.type(within(dialog).getByLabelText('Description'), 'Future bags');
    await user.type(within(dialog).getByLabelText('Amount (KSh)'), '500');
    await user.click(within(dialog).getByRole('button', { name: 'Save delivery' }));

    expect(await within(dialog).findByText('Date cannot be later than today.')).toBeInTheDocument();
    expect(createSpy).not.toHaveBeenCalled();
  });

  it('selects and submits a 1 to 5 star rating in Record delivery drawer', async () => {
    vi.spyOn(suppliersService, 'get').mockResolvedValue(sampleSupplier);
    vi.spyOn(suppliersService, 'listDeliveries').mockResolvedValue([]);
    vi.spyOn(suppliersService, 'listPayments').mockResolvedValue([]);
    const createSpy = vi.spyOn(suppliersService, 'createDelivery').mockResolvedValue(sampleDelivery);

    const user = userEvent.setup({ delay: null });
    renderDetail();

    await user.click((await screen.findAllByRole('button', { name: 'Record delivery' }))[0]!);
    const dialog = await screen.findByRole('dialog');

    await user.type(within(dialog).getByLabelText('Description'), 'Rated mash');
    await user.type(within(dialog).getByLabelText('Amount (KSh)'), '1,234.56');
    await user.click(within(dialog).getByRole('radio', { name: '4 stars' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save delivery' }));

    await waitFor(() =>
      expect(createSpy).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          description: 'Rated mash',
          amountMinor: 123456,
          rating: 4,
        }),
      ),
    );
  });

  it('shows payment limit message under the amount field when amount exceeds current balance', async () => {
    vi.spyOn(suppliersService, 'get').mockResolvedValue(sampleSupplier);
    vi.spyOn(suppliersService, 'listDeliveries').mockResolvedValue([sampleDelivery]);
    vi.spyOn(suppliersService, 'listPayments').mockResolvedValue([samplePayment]);
    const paySpy = vi.spyOn(suppliersService, 'createPayment').mockResolvedValue(samplePayment);

    const user = userEvent.setup({ delay: null });
    renderDetail();

    await user.click(await screen.findByRole('tab', { name: 'Payments' }));
    await user.click(await screen.findByRole('button', { name: 'Record payment' }));
    const dialog = await screen.findByRole('dialog');

    await user.type(within(dialog).getByLabelText('Amount (KSh)'), '800');
    await user.click(within(dialog).getByRole('button', { name: 'Save payment' }));

    expect(
      await within(dialog).findByText('Amount cannot exceed the current balance of KSh 750.'),
    ).toBeInTheDocument();
    expect(paySpy).not.toHaveBeenCalled();
  });

  it('defaults payment finance category from supplier category and shows the Finance expense note', async () => {
    vi.spyOn(suppliersService, 'get').mockResolvedValue(sampleSupplier);
    vi.spyOn(suppliersService, 'listDeliveries').mockResolvedValue([sampleDelivery]);
    vi.spyOn(suppliersService, 'listPayments').mockResolvedValue([]);

    const user = userEvent.setup({ delay: null });
    renderDetail();

    await user.click(await screen.findByRole('tab', { name: 'Payments' }));
    await user.click(await screen.findByRole('button', { name: 'Record payment' }));
    const dialog = await screen.findByRole('dialog');

    expect(within(dialog).getByLabelText('Finance category')).toHaveValue('3');
    expect(within(dialog).queryByRole('option', { name: 'Product sales' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('option', { name: 'Old inactive expense' })).not.toBeInTheDocument();
    expect(
      within(dialog).getByText('This will also be recorded as an expense in Finance.'),
    ).toBeInTheDocument();
  });

  it('requires a reason in delivery and payment void dialogs', async () => {
    vi.spyOn(suppliersService, 'get').mockResolvedValue(sampleSupplier);
    vi.spyOn(suppliersService, 'listDeliveries').mockResolvedValue([sampleDelivery]);
    vi.spyOn(suppliersService, 'listPayments').mockResolvedValue([samplePayment]);
    const voidDelSpy = vi.spyOn(suppliersService, 'voidDelivery').mockResolvedValue(sampleDelivery);
    const voidPaySpy = vi.spyOn(suppliersService, 'voidPayment').mockResolvedValue(samplePayment);

    const user = userEvent.setup({ delay: null });
    renderDetail();

    await user.click((await screen.findAllByRole('button', { name: 'Void' }))[0]!);
    const delDialog = await screen.findByRole('dialog');
    await user.click(within(delDialog).getByRole('button', { name: 'Confirm void' }));
    expect(await within(delDialog).findByText('Enter a reason of at least 3 characters.')).toBeInTheDocument();
    expect(voidDelSpy).not.toHaveBeenCalled();
    await user.click(within(delDialog).getByRole('button', { name: 'Cancel' }));

    await user.click(screen.getByRole('tab', { name: 'Payments' }));
    await user.click((await screen.findAllByRole('button', { name: 'Void' }))[0]!);
    const payDialog = await screen.findByRole('dialog');
    expect(within(payDialog).getByText(/permanent/i)).toBeInTheDocument();
    await user.click(within(payDialog).getByRole('button', { name: 'Confirm void' }));
    expect(await within(payDialog).findByText('Enter a reason of at least 3 characters.')).toBeInTheDocument();
    expect(voidPaySpy).not.toHaveBeenCalled();
  });

  it('shows the server message when deactivating a supplier with a positive balance', async () => {
    vi.spyOn(suppliersService, 'get').mockResolvedValue(sampleSupplier);
    vi.spyOn(suppliersService, 'listDeliveries').mockResolvedValue([sampleDelivery]);
    vi.spyOn(suppliersService, 'listPayments').mockResolvedValue([]);
    vi.spyOn(suppliersService, 'deactivate').mockRejectedValueOnce(
      new ApiError(409, 'Cannot deactivate a supplier while the outstanding balance is above zero.'),
    );

    const user = userEvent.setup({ delay: null });
    renderDetail();

    await user.click(await screen.findByRole('button', { name: 'Deactivate' }));
    expect(
      await screen.findByText('Cannot deactivate a supplier while the outstanding balance is above zero.'),
    ).toBeInTheDocument();
  });

  it('shows the server message when voiding a delivery would cause a negative balance', async () => {
    vi.spyOn(suppliersService, 'get').mockResolvedValue(sampleSupplier);
    vi.spyOn(suppliersService, 'listDeliveries').mockResolvedValue([sampleDelivery]);
    vi.spyOn(suppliersService, 'listPayments').mockResolvedValue([samplePayment]);
    vi.spyOn(suppliersService, 'voidDelivery').mockRejectedValueOnce(
      new ApiError(409, 'Payments already recorded exceed this amount. Void or reduce the payments first.'),
    );

    const user = userEvent.setup({ delay: null });
    renderDetail();

    await user.click((await screen.findAllByRole('button', { name: 'Void' }))[0]!);
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Reason'), 'Duplicate delivery');
    await user.click(within(dialog).getByRole('button', { name: 'Confirm void' }));

    expect(
      await within(dialog).findByText(
        'Payments already recorded exceed this amount. Void or reduce the payments first.',
      ),
    ).toBeInTheDocument();
  });

  it('renders statement opening balance, running balance, voided rows, and closing balance', async () => {
    vi.spyOn(suppliersService, 'get').mockResolvedValue(sampleSupplier);
    vi.spyOn(suppliersService, 'listDeliveries').mockResolvedValue([sampleDelivery]);
    vi.spyOn(suppliersService, 'listPayments').mockResolvedValue([samplePayment]);
    vi.spyOn(suppliersService, 'getStatement').mockResolvedValue(sampleStatement);

    const user = userEvent.setup({ delay: null });
    renderDetail();

    await user.click(await screen.findByRole('tab', { name: 'Statement' }));
    expect(await screen.findByText('KSh 500')).toBeInTheDocument();
    expect(screen.getAllByText('KSh 1,250').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('Duplicate entry').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Voided').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('KSh 1,500').length).toBeGreaterThanOrEqual(2);
  });

  it('calls the statement CSV export endpoint when Export CSV is clicked', async () => {
    vi.spyOn(suppliersService, 'get').mockResolvedValue(sampleSupplier);
    vi.spyOn(suppliersService, 'listDeliveries').mockResolvedValue([sampleDelivery]);
    vi.spyOn(suppliersService, 'listPayments').mockResolvedValue([samplePayment]);
    vi.spyOn(suppliersService, 'getStatement').mockResolvedValue(sampleStatement);
    const csvSpy = vi.spyOn(suppliersService, 'downloadStatementCsv').mockResolvedValue(undefined);

    const user = userEvent.setup({ delay: null });
    renderDetail();

    await user.click(await screen.findByRole('tab', { name: 'Statement' }));
    await user.click(await screen.findByRole('button', { name: 'Export CSV' }));

    await waitFor(() => expect(csvSpy).toHaveBeenCalledTimes(1));
  });

  it('converts formatted KSh amount "1,234.56" to 123456 minor units in the payment form', async () => {
    vi.spyOn(suppliersService, 'get').mockResolvedValue({
      ...sampleSupplier,
      totalDeliveriesMinor: 200_000,
      totalPaymentsMinor: 0,
      outstandingBalanceMinor: 200_000,
    });
    vi.spyOn(suppliersService, 'listDeliveries').mockResolvedValue([sampleDelivery]);
    vi.spyOn(suppliersService, 'listPayments').mockResolvedValue([]);
    const paySpy = vi.spyOn(suppliersService, 'createPayment').mockResolvedValue({
      ...samplePayment,
      amountMinor: 123456,
    });

    const user = userEvent.setup({ delay: null });
    renderDetail();

    await user.click(await screen.findByRole('tab', { name: 'Payments' }));
    await user.click(await screen.findByRole('button', { name: 'Record payment' }));
    const dialog = await screen.findByRole('dialog');

    await user.type(within(dialog).getByLabelText('Amount (KSh)'), '1,234.56');
    await user.click(within(dialog).getByRole('button', { name: 'Save payment' }));

    await waitFor(() =>
      expect(paySpy).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          amountMinor: 123456,
        }),
      ),
    );
  });
});
