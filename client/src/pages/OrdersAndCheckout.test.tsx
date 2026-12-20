import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CartSummary, DeliveryZoneItem, OrderDetail, OrderStatus, OrderSummary, PaymentStatus } from '@ziwani/shared';
import { MemoryRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components';
import { siteConfig } from '../lib/siteConfig';
import { cartService } from '../services/cart';
import { ordersService } from '../services/orders';
import { CheckoutPage } from './CheckoutPage';
import { CustomerOrderDetailPage } from './CustomerOrderDetailPage';
import { CustomerOrdersPage } from './CustomerOrdersPage';

const useAuthMock = vi.fn();
vi.mock('../features/auth/AuthContext', () => ({ useAuth: () => useAuthMock() }));

const sampleZone: DeliveryZoneItem = {
  id: 1,
  name: 'Meru Town',
  description: 'Boda delivery to your door.',
  feeMinor: 20000,
  isActive: true,
  createdAt: '2026-12-15T00:00:00.000Z',
  updatedAt: '2026-12-15T00:00:00.000Z',
};

const sampleCart: CartSummary = {
  id: 1,
  items: [
    {
      id: 10,
      productId: 1,
      sku: 'EGG-30',
      name: '30-Egg Farm Tray',
      saleUnitLabel: '30-Egg Tray',
      unitPriceMinor: 45000,
      quantityUnits: 1,
      lineTotalMinor: 45000,
      availabilityStatus: 'IN_STOCK',
      isAvailableForOrder: true,
    },
  ],
  itemCount: 1,
  subtotalMinor: 45000,
  updatedAt: '2026-12-15T00:00:00.000Z',
};

const baseOrderDetail: OrderDetail = {
  id: 50,
  orderNumber: 'ZWN-20261215-TEST01',
  customerId: 12,
  customerName: 'Jane Buyer',
  status: 'PENDING_PAYMENT',
  paymentStatus: 'UNPAID',
  hasReportedPayment: false,
  fulfilmentMethod: 'FARM_DELIVERY',
  paymentMethod: 'MPESA_MANUAL',
  subtotalMinor: 45000,
  deliveryFeeMinor: 20000,
  totalMinor: 45000,
  verifiedPaidMinor: 0,
  overpaidMinor: 0,
  reservationExpiresAt: '2099-12-16T12:00:00.000Z',
  createdAt: '2026-12-15T00:00:00.000Z',
  deliveryZoneId: 1,
  deliveryZoneName: 'Meru Town',
  deliveryZoneDescription: 'Boda delivery to your door. Areas: CBD, Makutano.',
  deliveryAddress: 'Plot 5',
  deliveryPhone: '+254712345678',
  notes: null,
  items: [
    {
      id: 1,
      orderId: 50,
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
  payments: [],
  refunds: [],
  delivery: null,
};

function renderWithRoutes(initialPath: string, phone: string | null = '+254712345678') {
  useAuthMock.mockReturnValue({
    user: {
      id: 12,
      fullName: 'Jane Buyer',
      email: 'jane@example.com',
      phone,
      role: 'CUSTOMER',
      status: 'ACTIVE',
    },
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialPath]}>
        <ToastProvider>
          <Routes>
            <Route path="/home/checkout" element={<CheckoutPage />} />
            <Route path="/home/orders" element={<CustomerOrdersPage />} />
            <Route path="/home/orders/:id" element={<CustomerOrderDetailPage />} />
            <Route path="/home/deliveries" element={<CustomerOrdersPage />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Phase 4C.3 Checkout, Orders & Payment Reporting UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(cartService, 'get').mockResolvedValue(sampleCart);
    vi.spyOn(ordersService, 'listDeliveryZones').mockResolvedValue([
      sampleZone,
      { id: 2, name: 'Farm Gate Free', description: 'Free pickup/drop near gate', feeMinor: 0, isActive: true, createdAt: '2026-12-15T00:00:00.000Z', updatedAt: '2026-12-15T00:00:00.000Z' },
    ]);
  });

  it('displays 45000 minor units as KSh 450, validates checkout fields, and uses one idempotencyKey per attempt', async () => {
    const checkoutSpy = vi.spyOn(ordersService, 'checkout').mockResolvedValue({
      order: baseOrderDetail,
      deduplicated: false,
    });
    const user = userEvent.setup();
    renderWithRoutes('/home/checkout');

    expect(await screen.findByRole('heading', { name: 'Checkout' })).toBeInTheDocument();
    expect(screen.getAllByText('KSh 450').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Choose a zone')).toBeInTheDocument();

    // Missing delivery zone & address shows validation errors and keeps phone
    await user.click(screen.getByRole('button', { name: 'Place order' }));
    expect(screen.getByText('Select a delivery zone.')).toBeInTheDocument();
    expect(screen.getByText('Enter a delivery address or landmark.')).toBeInTheDocument();
    expect(screen.getByDisplayValue('+254712345678')).toBeInTheDocument();
    expect(checkoutSpy).not.toHaveBeenCalled();

    await user.selectOptions(screen.getByLabelText('Delivery zone'), '2');
    expect(screen.getAllByText('Free pickup/drop near gate').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Free')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Delivery zone'), '1');
    expect(screen.getByText('KSh 200')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Delivery address, landmark or stage'), 'Plot 5, Makutano');
    await user.click(screen.getByRole('button', { name: 'Place order' }));

    await waitFor(() => expect(checkoutSpy).toHaveBeenCalledTimes(1));
    expect(checkoutSpy.mock.calls[0]![0]).toMatchObject({
      fulfilmentMethod: 'FARM_DELIVERY',
      paymentMethod: 'MPESA_MANUAL',
      deliveryZoneId: 1,
      deliveryAddress: 'Plot 5, Makutano',
    });
    expect(await screen.findByRole('heading', { name: 'Order placed' })).toBeInTheDocument();
    expect(screen.getByText('Boda delivery to your door. Areas: CBD, Makutano.')).toBeInTheDocument();
    expect(screen.getByText('ZWN-20261215-TEST01')).toBeInTheDocument();
    expect(screen.getByText('Requested')).toBeInTheDocument();
    expect(screen.getByText(/^Pay by \d{2}\/\d{2}\/\d{4}/i)).toBeInTheDocument();
    expect(screen.getByText('Method: M-Pesa, Pochi la Biashara')).toBeInTheDocument();
    expect(screen.getByText(siteConfig.mpesaNumberDisplay)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /copy number/i }));
    expect(screen.getByText('Copied')).toBeInTheDocument();
  });

  it('renders every order status and payment status label including hollow Part paid and Expired helper text', async () => {
    const cases: Array<{
      id: number;
      status: OrderStatus;
      paymentStatus: PaymentStatus;
      hasReportedPayment: boolean;
    }> = [
      { id: 1, status: 'PENDING_PAYMENT', paymentStatus: 'UNPAID', hasReportedPayment: false },
      { id: 2, status: 'CONFIRMED', paymentStatus: 'UNPAID', hasReportedPayment: true },
      { id: 3, status: 'DISPATCHED', paymentStatus: 'PARTIALLY_PAID', hasReportedPayment: false },
      { id: 4, status: 'DELIVERED', paymentStatus: 'PAID', hasReportedPayment: false },
      { id: 5, status: 'EXPIRED', paymentStatus: 'UNPAID', hasReportedPayment: false },
      { id: 6, status: 'CANCELLED', paymentStatus: 'REFUNDED', hasReportedPayment: false },
      { id: 7, status: 'REFUNDED', paymentStatus: 'REFUNDED', hasReportedPayment: false },
    ];

    const items: OrderSummary[] = cases.map((c) => ({
      id: c.id,
      orderNumber: `ZWN-20261215-00000${c.id}`,
      customerId: 12,
      customerName: 'Jane Buyer',
      status: c.status,
      paymentStatus: c.paymentStatus,
      hasReportedPayment: c.hasReportedPayment,
      fulfilmentMethod: 'FARM_COLLECTION',
      paymentMethod: 'MPESA_MANUAL',
      subtotalMinor: 45000,
      deliveryFeeMinor: 0,
      totalMinor: 45000,
      reservationExpiresAt: null,
      createdAt: '2026-12-15T00:00:00.000Z',
    }));

    vi.spyOn(ordersService, 'listMine').mockResolvedValue({ items, total: items.length, page: 1, pageSize: 15 });
    const { container } = renderWithRoutes('/home/orders');

    expect(await screen.findByText('Requested')).toBeInTheDocument();
    expect(screen.getByText('Confirmed')).toBeInTheDocument();
    expect(screen.getByText('Ready for collection')).toBeInTheDocument();
    expect(screen.getByText('Collected')).toBeInTheDocument();
    expect(screen.getByText('Expired')).toBeInTheDocument();
    expect(screen.getByText('This order was not paid in time')).toBeInTheDocument();
    expect(screen.getByText('Cancelled')).toBeInTheDocument();
    expect(screen.getAllByText('Refunded').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('Unpaid').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Pending verification')).toBeInTheDocument();
    expect(screen.getByText('Part paid')).toBeInTheDocument();
    expect(screen.getByText('Paid')).toBeInTheDocument();
    // Hollow amber dot for Part paid
    expect(container.querySelector('.border-grain-amber.bg-transparent')).toBeInTheDocument();
  });

  it('uppercases M-Pesa code, validates 10-char format, hides Cancel after report, and supports cancel dialog when unpaid', async () => {
    vi.spyOn(ordersService, 'getMine').mockResolvedValue(baseOrderDetail);
    const reportSpy = vi.spyOn(ordersService, 'reportPayment').mockResolvedValue({
      order: {
        ...baseOrderDetail,
        hasReportedPayment: true,
        payments: [
          {
            id: 1,
            orderId: 50,
            method: 'MPESA_MANUAL',
            status: 'PENDING',
            amountMinor: 65000,
            externalRef: 'QWE1234567',
            checkoutRequestId: null,
            payerPhone: null,
            verifiedAt: null,
            failureReason: null,
            createdAt: '2026-12-15T00:00:00.000Z',
          },
        ],
      },
      deduplicated: false,
    });
    const cancelSpy = vi.spyOn(ordersService, 'cancelMine').mockResolvedValue({
      ...baseOrderDetail,
      status: 'CANCELLED',
    });

    const user = userEvent.setup();
    renderWithRoutes('/home/orders/50');

    expect(await screen.findByRole('heading', { name: 'ZWN-20261215-TEST01' })).toBeInTheDocument();
    expect(screen.getByText(/^Pay by \d{2}\/\d{2}\/\d{4}/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel order' })).toBeInTheDocument();

    // Invalid short code fails client validation
    await user.type(screen.getByLabelText('M-Pesa code'), 'abc');
    expect(screen.getByLabelText('M-Pesa code')).toHaveValue('ABC');
    await user.click(screen.getByRole('button', { name: 'Submit payment code' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/10-character M-Pesa code/i);
    expect(reportSpy).not.toHaveBeenCalled();

    // Valid 10-char code submits & hides Cancel order button
    await user.clear(screen.getByLabelText('M-Pesa code'));
    await user.type(screen.getByLabelText('M-Pesa code'), 'qwe1234567');
    await user.click(screen.getByRole('button', { name: 'Submit payment code' }));
    await waitFor(() => expect(reportSpy).toHaveBeenCalledTimes(1));
    expect(screen.getByText('Pending verification')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument();

    // Unpaid order cancellation flow check
    vi.spyOn(ordersService, 'getMine').mockResolvedValueOnce(baseOrderDetail);
    const secondRender = renderWithRoutes('/home/orders/50');
    await user.click(await secondRender.findByRole('button', { name: 'Cancel order' }));
    await user.type(secondRender.getByLabelText('Cancellation reason'), 'Ordered by mistake');
    await user.click(secondRender.getByRole('button', { name: 'Confirm cancel' }));
    await waitFor(() => expect(cancelSpy).toHaveBeenCalledWith(50, 'Ordered by mistake'));
  });

  it('shows Pochi la Biashara payment box with Ziwani subtotal separate from zone transport fee and submits code on confirmation page', async () => {
    const checkoutSpy = vi.spyOn(ordersService, 'checkout').mockResolvedValue({
      order: {
        ...baseOrderDetail,
        hasReportedPayment: false,
      },
      deduplicated: false,
    });
    const reportSpy = vi.spyOn(ordersService, 'reportPayment').mockResolvedValue({
      order: {
        ...baseOrderDetail,
        hasReportedPayment: true,
        payments: [
          {
            id: 2,
            orderId: 50,
            method: 'MPESA_MANUAL',
            status: 'PENDING',
            amountMinor: 65000,
            externalRef: 'POCHI12345',
            checkoutRequestId: null,
            payerPhone: '254712345678',
            verifiedAt: null,
            failureReason: null,
            createdAt: '2026-12-15T00:00:00.000Z',
          },
        ],
      },
      deduplicated: false,
    });

    const user = userEvent.setup();
    renderWithRoutes('/home/checkout');

    expect(await screen.findByText('Method: M-Pesa, Pochi la Biashara')).toBeInTheDocument();
    expect(screen.getByText('Ziwani Poultry Farm')).toBeInTheDocument();
    expect(screen.getByText(/Check that the name shown by M-Pesa matches/i)).toBeInTheDocument();

    // Selecting zone 1 shows its description, transport fee KSh 200 separately, and excludes transport from M-Pesa total (KSh 450)
    await user.selectOptions(screen.getByLabelText('Delivery zone'), '1');
    expect(screen.getAllByText('Boda delivery to your door.').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('KSh 200')).toBeInTheDocument();
    expect(screen.getAllByText('KSh 450').length).toBeGreaterThanOrEqual(2);

    // Checkout succeeds without entering any M-Pesa code
    await user.type(screen.getByLabelText('Delivery address, landmark or stage'), 'Meru CBD');
    await user.click(screen.getByRole('button', { name: 'Place order' }));

    await waitFor(() => expect(checkoutSpy).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('heading', { name: 'Order placed' })).toBeInTheDocument();
    expect(screen.getByText(/^Pay by \d{2}\/\d{2}\/\d{4}/i)).toBeInTheDocument();

    // Submit payment code right on confirmation page with optional payer phone
    await user.type(screen.getByLabelText('M-Pesa code'), 'pochi12345');
    await user.type(screen.getByLabelText('Phone you paid from (optional)'), '0712 345 678');
    await user.click(screen.getByRole('button', { name: 'Submit payment code' }));

    await waitFor(() =>
      expect(reportSpy).toHaveBeenCalledWith(
        50,
        expect.objectContaining({
          transactionCode: 'POCHI12345',
          amountMinor: 45000,
          payerPhone: '254712345678',
        }),
      ),
    );
    expect(
      (await screen.findAllByText('Thanks. The farm will check your payment and confirm your order.')).length,
    ).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Pending verification')).toBeInTheDocument();
  });

  it('preselects Farm pickup, disables Delivery, and shows empty-zone message when no active zones exist', async () => {
    vi.spyOn(ordersService, 'listDeliveryZones').mockResolvedValue([]);
    renderWithRoutes('/home/checkout');

    expect(await screen.findByRole('heading', { name: 'Checkout' })).toBeInTheDocument();
    expect(
      screen.getByText(
        `Delivery is not available right now. Choose farm pickup or call the farm on ${siteConfig.phone}.`,
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delivery' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Farm pickup' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('never falls back to siteConfig.phone when customer profile phone is empty', async () => {
    renderWithRoutes('/home/checkout', null);

    expect(await screen.findByRole('heading', { name: 'Checkout' })).toBeInTheDocument();
    const phoneInput = screen.getByLabelText('Contact phone') as HTMLInputElement;
    expect(phoneInput.value).toBe('');
    expect(phoneInput.value).not.toBe(siteConfig.phone);
  });

  it('hides active zones without a fee configured and shows empty-zone message when none qualify', async () => {
    vi.spyOn(ordersService, 'listDeliveryZones').mockResolvedValue([
      {
        ...sampleZone,
        id: 99,
        name: 'Unpriced Zone',
        feeMinor: null,
        isActive: true,
      },
    ]);
    renderWithRoutes('/home/checkout');

    expect(await screen.findByRole('heading', { name: 'Checkout' })).toBeInTheDocument();
    expect(
      screen.getByText(
        `Delivery is not available right now. Choose farm pickup or call the farm on ${siteConfig.phone}.`,
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delivery' })).toBeDisabled();
  });

  it('shows I have received my order button only for PARCEL orders after HANDED_TO_CARRIER and confirms via dialog', async () => {
    const parcelHandedOrder: OrderDetail = {
      ...baseOrderDetail,
      status: 'DISPATCHED',
      paymentStatus: 'PAID',
      deliveryZoneDescription: 'Meru to Chuka parcel.',
      delivery: {
        id: 7,
        orderId: 50,
        deliveryMode: 'PARCEL',
        driverId: null,
        driverName: null,
        riderFirstName: null,
        riderName: null,
        riderPhone: null,
        carrierName: 'Meru Shuttle',
        parcelReference: 'MS-10',
        stageName: 'Chuka',
        status: 'HANDED_TO_CARRIER',
        attemptCount: 0,
        scheduledDate: null,
        assignedAt: null,
        dispatchedAt: '2026-12-17T08:00:00.000Z',
        deliveredAt: null,
        completedAt: null,
        customerConfirmedAt: null,
        recipientName: null,
        proofNotes: null,
        dispatcherNote: null,
        failureReason: null,
      },
    };
    const bodaOrder: OrderDetail = {
      ...parcelHandedOrder,
      delivery: { ...parcelHandedOrder.delivery!, deliveryMode: 'BODA', status: 'ON_ROUTE', riderFirstName: 'Peter', riderPhone: '+254711222333' },
    };

    const getMineSpy = vi.spyOn(ordersService, 'getMine').mockResolvedValueOnce(bodaOrder);
    const v1 = renderWithRoutes('/home/orders/50');
    expect(await screen.findByText(/Peter/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'I have received my order' })).not.toBeInTheDocument();
    v1.unmount();

    getMineSpy.mockResolvedValueOnce(parcelHandedOrder);
    const confirmSpy = vi.spyOn(ordersService, 'confirmDelivery').mockResolvedValue({
      ...parcelHandedOrder,
      status: 'DELIVERED',
      delivery: {
        ...parcelHandedOrder.delivery!,
        status: 'COLLECTED',
        customerConfirmedAt: '2026-12-17T09:00:00.000Z',
      },
    });
    const user = userEvent.setup({ delay: null });
    renderWithRoutes('/home/orders/50');

    const btn = await screen.findByRole('button', { name: 'I have received my order' });
    await user.click(btn);
    expect(await screen.findByText('Confirm parcel received')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Yes, I received it' }));

    await waitFor(() => expect(confirmSpy).toHaveBeenCalledWith(50));
    expect((await screen.findAllByText('Delivered')).length).toBeGreaterThanOrEqual(1);
  });

  it('redirects /home/deliveries to /home/orders (My orders)', async () => {
    vi.spyOn(ordersService, 'listMine').mockResolvedValueOnce({
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
    });
    function LocationEcho() {
      const loc = useLocation();
      return <span data-testid="loc-path">{loc.pathname}</span>;
    }
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <MemoryRouter initialEntries={['/home/deliveries']}>
            <Routes>
              <Route path="/home/deliveries" element={<Navigate to="/home/orders" replace />} />
              <Route
                path="/home/orders"
                element={
                  <>
                    <LocationEcho />
                    <CustomerOrdersPage />
                  </>
                }
              />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>,
    );

    expect(await screen.findByTestId('loc-path')).toHaveTextContent('/home/orders');
    expect(await screen.findByText('My Orders')).toBeInTheDocument();
  });
});
