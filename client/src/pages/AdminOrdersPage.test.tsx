import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { OrderDetail, OrderSummary, Role } from '@ziwani/shared';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components';
import { ordersService } from '../services/orders';
import { OrderDetailPage } from './OrderDetailPage';
import { OrdersPage } from './OrdersPage';

const useAuthMock = vi.fn();
vi.mock('../features/auth/AuthContext', () => ({ useAuth: () => useAuthMock() }));

const sampleSummary: OrderSummary = {
  id: 10,
  orderNumber: 'ZWN-20261215-ADM01',
  customerId: 5,
  customerName: 'Jane Buyer',
  status: 'PENDING_PAYMENT',
  paymentStatus: 'UNPAID',
  hasReportedPayment: true,
  pendingPaymentCode: 'QWE1234567',
  customerPhone: '254712345678',
  fulfilmentMethod: 'FARM_COLLECTION',
  paymentMethod: 'MPESA_MANUAL',
  subtotalMinor: 45000,
  deliveryFeeMinor: 0,
  totalMinor: 45000,
  reservationExpiresAt: '2099-12-16T12:00:00.000Z',
  createdAt: '2026-12-15T00:00:00.000Z',
};

const sampleDetail: OrderDetail = {
  ...sampleSummary,
  verifiedPaidMinor: 0,
  overpaidMinor: 5000,
  customerPhone: '254712345678',
  deliveryZoneId: null,
  deliveryZoneName: null,
  deliveryZoneDescription: null,
  deliveryAddress: null,
  deliveryPhone: null,
  notes: null,
  items: [
    {
      id: 1,
      orderId: 10,
      productId: 1,
      skuSnapshot: 'EGG-30',
      nameSnapshot: '30-Egg Farm Tray',
      saleUnitLabelSnapshot: '30-Egg Tray',
      unitPriceMinorSnapshot: 45000,
      quantityUnits: 1,
      lineTotalMinor: 45000,
    },
  ],
  statusHistory: [],
  payments: [
    {
      id: 99,
      orderId: 10,
      method: 'MPESA_MANUAL',
      status: 'PENDING',
      amountMinor: 40000,
      externalRef: 'QWE1234567',
      checkoutRequestId: null,
      payerPhone: '254700111222',
      verifiedAt: null,
      failureReason: null,
      createdAt: '2026-12-15T01:00:00.000Z',
    },
  ],
  refunds: [],
  delivery: null,
};

function renderAdminOrders(initialPath: string, role: Role = 'ADMIN') {
  useAuthMock.mockReturnValue({
    user: { id: 1, fullName: `Test ${role}`, email: `${role.toLowerCase()}@ziwani.test`, role, status: 'ACTIVE' },
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialPath]}>
        <ToastProvider>
          <Routes>
            <Route path="/orders" element={<OrdersPage />} />
            <Route path="/orders/:id" element={<OrderDetailPage />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Phase 4C.4 Admin Orders & Payment Verification UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders OrdersPage with status chips, Payment reported filter, and pickup/delivery labels', async () => {
    const listSpy = vi.spyOn(ordersService, 'listInternal').mockResolvedValue({
      items: [sampleSummary],
      total: 1,
      page: 1,
      pageSize: 15,
    });
    const user = userEvent.setup();
    renderAdminOrders('/orders', 'ADMIN');

    expect((await screen.findAllByText('ZWN-20261215-ADM01')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Jane Buyer').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Pickup').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Pending verification').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('QWE1234567').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('254712345678').length).toBeGreaterThanOrEqual(1);

    await user.click(screen.getByRole('button', { name: 'Pending verification' }));
    await waitFor(() => expect(listSpy).toHaveBeenCalledWith(expect.objectContaining({ paymentReported: true })));
  });

  it('renders mismatch warning, overpayment flag, editable Verify payment, and hides admin actions from DISPATCHER', async () => {
    vi.spyOn(ordersService, 'getInternal').mockResolvedValue(sampleDetail);
    const verifySpy = vi.spyOn(ordersService, 'verifyPayment').mockResolvedValue({
      order: { ...sampleDetail, paymentStatus: 'PARTIALLY_PAID', verifiedPaidMinor: 40000, overpaidMinor: 0 },
      deduplicated: false,
    });

    const user = userEvent.setup();
    const adminView = renderAdminOrders('/orders/10', 'ADMIN');

    expect(await screen.findByRole('heading', { name: 'ZWN-20261215-ADM01' })).toBeInTheDocument();
    expect(screen.getByText(/Overpaid by KSh 50/i)).toBeInTheDocument();
    expect(screen.getByText(/Amount mismatch/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Mark as paid' }));
    expect(screen.getByLabelText('Amount received (KSh)')).toHaveValue(400);
    await user.clear(screen.getByLabelText('Amount received (KSh)'));
    await user.type(screen.getByLabelText('Amount received (KSh)'), '425');
    await user.click(screen.getByRole('button', { name: 'Confirm mark as paid' }));
    await waitFor(() => expect(verifySpy).toHaveBeenCalledWith(10, 99, { amountReceivedMinor: 42500 }));
    adminView.unmount();

    // Dispatcher sees paid order with masked payerPhone and no Confirm, Decline, Mark as paid, Reject, or Record payment buttons
    vi.spyOn(ordersService, 'getInternal').mockResolvedValue({
      ...sampleDetail,
      status: 'CONFIRMED',
      paymentStatus: 'PAID',
      verifiedPaidMinor: 45000,
      overpaidMinor: 0,
      deliveryZoneId: 3,
      deliveryZoneName: 'Nkubu and Imenti South',
      deliveryZoneDescription: 'Sent as a matatu parcel. You collect at the stage.',
      payments: [{ ...sampleDetail.payments[0]!, externalRef: '******4567', payerPhone: '*********222' }],
    });
    renderAdminOrders('/orders/10', 'DISPATCHER');
    expect(await screen.findByText('******4567')).toBeInTheDocument();
    expect(screen.getByText(/Payer phone: \*{9}222/)).toBeInTheDocument();
    expect(screen.getByText('Nkubu and Imenti South')).toBeInTheDocument();
    expect(screen.getByText('Sent as a matatu parcel. You collect at the stage.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm order' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark as paid' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record payment' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mark ready for collection' })).toBeEnabled();
  });

  it('shows payment-before-dispatch block message and allows ADMIN override with written reason while hiding override from DISPATCHER', async () => {
    vi.spyOn(ordersService, 'getInternal').mockResolvedValue({
      ...sampleDetail,
      status: 'CONFIRMED',
      paymentStatus: 'UNPAID',
    });
    const transitionSpy = vi.spyOn(ordersService, 'transitionStatus').mockResolvedValue({
      ...sampleDetail,
      status: 'DISPATCHED',
      paymentStatus: 'UNPAID',
    });

    const user = userEvent.setup();
    const adminView = renderAdminOrders('/orders/10', 'ADMIN');

    expect(await screen.findByText(/Payment required before dispatch or handover/i)).toBeInTheDocument();
    const readyButtons = screen.getAllByRole('button', { name: 'Mark ready for collection' });
    expect(readyButtons[0]).toBeDisabled();

    await user.click(screen.getByLabelText(/Override payment check/i));
    await user.type(screen.getByLabelText('Override reason'), 'Credit approved by farm director');
    await user.click(readyButtons[1]!);

    await waitFor(() =>
      expect(transitionSpy).toHaveBeenCalledWith(
        10,
        expect.objectContaining({
          toStatus: 'DISPATCHED',
          paymentOverride: true,
          paymentOverrideReason: 'Credit approved by farm director',
        }),
      ),
    );
    adminView.unmount();

    // Dispatcher sees block message, disabled button, and no override checkbox
    renderAdminOrders('/orders/10', 'DISPATCHER');
    expect(await screen.findByText(/Only an Admin or Manager can override this requirement/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Override payment check/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mark ready for collection' })).toBeDisabled();
  });

  it('lets ADMIN/MANAGER void a verified payment with a required reason and hides Void payment from DISPATCHER', async () => {
    vi.spyOn(ordersService, 'getInternal').mockResolvedValue({
      ...sampleDetail,
      status: 'CONFIRMED',
      paymentStatus: 'PAID',
      verifiedPaidMinor: 40000,
      totalMinor: 40000,
      payments: [
        {
          id: 91,
          orderId: 10,
          method: 'MPESA_MANUAL',
          status: 'VERIFIED',
          amountMinor: 40000,
          externalRef: 'ABC123DEF4',
          checkoutRequestId: null,
          payerPhone: '0712345678',
          failureReason: null,
          verifiedAt: '2026-12-30T08:00:00.000Z',
          createdAt: '2026-12-30T07:55:00.000Z',
        },
      ],
    });
    const rejectSpy = vi.spyOn(ordersService, 'rejectPayment').mockResolvedValue({
      ...sampleDetail,
      paymentStatus: 'UNPAID',
      verifiedPaidMinor: 0,
      payments: [],
    });

    const user = userEvent.setup();
    const adminView = renderAdminOrders('/orders/10', 'ADMIN');

    await user.click(await screen.findByRole('button', { name: 'Void payment' }));
    expect(await screen.findByRole('heading', { name: 'Void verified payment' })).toBeInTheDocument();

    // Required reason check
    await user.click(screen.getByRole('button', { name: 'Confirm void' }));
    expect(screen.getByText('Enter a reason for voiding (at least 3 characters).')).toBeInTheDocument();
    expect(rejectSpy).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText('Reason for voiding'), 'Duplicate payment');
    await user.click(screen.getByRole('button', { name: 'Confirm void' }));

    await waitFor(() =>
      expect(rejectSpy).toHaveBeenCalledWith(10, 91, { reason: 'Duplicate payment' }),
    );
    adminView.unmount();

    // DISPATCHER cannot see Void payment
    renderAdminOrders('/orders/10', 'DISPATCHER');
    expect(await screen.findByText('ABC123DEF4')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Void payment' })).not.toBeInTheDocument();
  });

  it('shows overpayment warnings when recording or verifying a payment exceeding the order total', async () => {
    vi.spyOn(ordersService, 'getInternal').mockResolvedValue({
      ...sampleDetail,
      status: 'CONFIRMED',
      paymentStatus: 'PAID',
      verifiedPaidMinor: 40000,
      totalMinor: 40000,
      payments: [
        {
          id: 92,
          orderId: 10,
          method: 'MPESA_MANUAL',
          status: 'PENDING',
          amountMinor: 40000,
          externalRef: 'DUP123XYZ9',
          checkoutRequestId: null,
          payerPhone: '0712345678',
          failureReason: null,
          verifiedAt: null,
          createdAt: '2026-12-30T08:05:00.000Z',
        },
      ],
    });

    const user = userEvent.setup();
    renderAdminOrders('/orders/10', 'MANAGER');

    // In-person form warning
    const inPersonAmount = await screen.findByLabelText('In-person amount (KSh)');
    await user.clear(inPersonAmount);
    await user.type(inPersonAmount, '400');
    expect(await screen.findByText(/Overpayment warning: this brings verified paid to KSh 800/i)).toBeInTheDocument();

    // Mark as paid modal warning
    await user.click(screen.getByRole('button', { name: 'Mark as paid' }));
    const alerts = await screen.findAllByText(/Overpayment warning: this brings verified paid to KSh 800/i);
    expect(alerts.length).toBeGreaterThanOrEqual(2);
  });
});
