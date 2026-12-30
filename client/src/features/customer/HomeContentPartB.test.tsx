import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AuthUser, CustomerCatalogueItem, DeliveryZoneItem, OrderDetail, OrderSummary } from '@ziwani/shared';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components';
import { ApiError } from '../../lib/api';
import { siteConfig } from '../../lib/siteConfig';
import { CheckoutPage } from '../../pages/CheckoutPage';
import { CustomerSupportPage, HomePage } from '../../pages/HomePage';
import { cartService } from '../../services/cart';
import { catalogueService } from '../../services/catalogue';
import { ordersService } from '../../services/orders';
import { CustomerFaq } from './CustomerFaq';

const useAuthMock = vi.fn();
vi.mock('../auth/AuthContext', () => ({ useAuth: () => useAuthMock() }));

const customerWithAddress: AuthUser = {
  id: 12,
  email: 'jane@example.com',
  fullName: 'Jane Doe',
  phone: '0712345678',
  address: 'Makutano, Meru',
  role: 'CUSTOMER',
  status: 'ACTIVE',
  createdAt: '2026-12-01T10:00:00.000Z',
};

const sampleCatalogue: CustomerCatalogueItem[] = [
  { id: 1, sku: 'EGG-30', name: 'Eggs Tray 30', category: 'EGGS', description: null, imageUrl: null, saleUnitLabel: 'tray', unitPriceMinor: 45000, availabilityStatus: 'IN_STOCK' },
  { id: 2, sku: 'EGG-15', name: 'Eggs Half Tray', category: 'EGGS', description: null, imageUrl: null, saleUnitLabel: 'half tray', unitPriceMinor: 24000, availabilityStatus: 'IN_STOCK' },
  { id: 3, sku: 'KNY-1', name: 'Kienyeji Chicken', category: 'POULTRY', description: null, imageUrl: null, saleUnitLabel: 'bird', unitPriceMinor: 120000, availabilityStatus: 'LOW_STOCK' },
  { id: 4, sku: 'BRL-1', name: 'Broiler Chicken', category: 'POULTRY', description: null, imageUrl: null, saleUnitLabel: 'bird', unitPriceMinor: 75000, availabilityStatus: 'IN_STOCK' },
  { id: 5, sku: 'MAN-1', name: 'Manure Bag', category: 'MANURE', description: null, imageUrl: null, saleUnitLabel: 'bag', unitPriceMinor: 30000, availabilityStatus: 'IN_STOCK' },
  { id: 6, sku: 'OUT-1', name: 'Sold Out Item', category: 'OTHER', description: null, imageUrl: null, saleUnitLabel: 'unit', unitPriceMinor: 10000, availabilityStatus: 'OUT_OF_STOCK' },
];

const sampleZones: DeliveryZoneItem[] = [
  { id: 1, name: 'Meru Town', deliveryMode: 'BODA', description: 'Rider delivers to your door.', feeMinor: 20000, isActive: true, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' },
  { id: 2, name: 'Nairobi Parcel', deliveryMode: 'PARCEL', description: 'Buyer pays stage pickup fee.', feeMinor: 35000, isActive: true, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' },
  { id: 3, name: 'No Fee Zone', deliveryMode: 'BODA', description: 'Hidden.', feeMinor: null, isActive: true, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' },
  { id: 4, name: 'Inactive Zone', deliveryMode: 'BODA', description: 'Hidden.', feeMinor: 15000, isActive: false, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' },
];

const completedOrderSummary: OrderSummary = {
  id: 42,
  orderNumber: 'ZWN-PAST-042',
  customerId: 12,
  customerName: 'Jane Doe',
  status: 'COMPLETED',
  paymentStatus: 'PAID',
  hasReportedPayment: true,
  fulfilmentMethod: 'FARM_COLLECTION',
  paymentMethod: 'MPESA_MANUAL',
  subtotalMinor: 90000,
  deliveryFeeMinor: 0,
  totalMinor: 90000,
  reservationExpiresAt: null,
  createdAt: '2026-12-10T00:00:00.000Z',
};

function renderWithProviders(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ToastProvider>{ui}</ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
  useAuthMock.mockReturnValue({ user: customerWithAddress, setAuthUser: vi.fn() });
  vi.spyOn(catalogueService, 'list').mockResolvedValue(sampleCatalogue);
  vi.spyOn(ordersService, 'listDeliveryZones').mockResolvedValue(sampleZones);
  vi.spyOn(ordersService, 'listMine').mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 10 });
});

describe('Part B — HomePage content', () => {
  it('reorders past completed items via cart endpoint at current prices and reports skipped unavailable items', async () => {
    vi.spyOn(ordersService, 'listMine').mockResolvedValue({ items: [completedOrderSummary], total: 1, page: 1, pageSize: 10 });
    vi.spyOn(ordersService, 'getMine').mockResolvedValue({
      ...completedOrderSummary,
      items: [
        { id: 1, orderId: 42, productId: 1, skuSnapshot: 'EGG-30', nameSnapshot: 'Eggs Tray 30', saleUnitLabelSnapshot: 'tray', unitPriceMinorSnapshot: 10000, quantityUnits: 2, lineTotalMinor: 20000 },
        { id: 2, orderId: 42, productId: 6, skuSnapshot: 'OUT-1', nameSnapshot: 'Sold Out Item', saleUnitLabelSnapshot: 'unit', unitPriceMinorSnapshot: 5000, quantityUnits: 1, lineTotalMinor: 5000 },
      ],
    } as unknown as OrderDetail);

    const upsertSpy = vi
      .spyOn(cartService, 'upsertItem')
      .mockResolvedValueOnce({ itemCount: 2, items: [], totalMinor: 90000 } as never)
      .mockRejectedValueOnce(new ApiError(404, 'Not available'));

    renderWithProviders(<HomePage />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Order again/i }));

    await waitFor(() => expect(upsertSpy).toHaveBeenCalledTimes(2));
    expect(upsertSpy).toHaveBeenNthCalledWith(1, 1, 2);
    expect(upsertSpy).toHaveBeenNthCalledWith(2, 6, 1);
    expect(await screen.findByText(/1 item added to your cart at current prices/i)).toBeInTheDocument();
    expect(screen.getByText(/Skipped unavailable items: Sold Out Item/i)).toBeInTheDocument();
    expect(screen.queryByText(/availableUnits|reservedUnits/i)).not.toBeInTheDocument();
  });

  it('distinguishes network and server failures from unavailable items without aborting remaining items', async () => {
    vi.spyOn(ordersService, 'listMine').mockResolvedValue({ items: [completedOrderSummary], total: 1, page: 1, pageSize: 10 });
    vi.spyOn(ordersService, 'getMine').mockResolvedValue({
      ...completedOrderSummary,
      items: [
        { id: 1, orderId: 42, productId: 1, skuSnapshot: 'EGG-30', nameSnapshot: 'Eggs Tray 30', saleUnitLabelSnapshot: 'tray', unitPriceMinorSnapshot: 10000, quantityUnits: 1, lineTotalMinor: 10000 },
        { id: 2, orderId: 42, productId: 2, skuSnapshot: 'EGG-15', nameSnapshot: 'Eggs Half Tray', saleUnitLabelSnapshot: 'half tray', unitPriceMinorSnapshot: 5000, quantityUnits: 1, lineTotalMinor: 5000 },
        { id: 3, orderId: 42, productId: 3, skuSnapshot: 'KNY-1', nameSnapshot: 'Kienyeji Chicken', saleUnitLabelSnapshot: 'bird', unitPriceMinorSnapshot: 9000, quantityUnits: 1, lineTotalMinor: 9000 },
        { id: 4, orderId: 42, productId: 4, skuSnapshot: 'BRL-1', nameSnapshot: 'Broiler Chicken', saleUnitLabelSnapshot: 'bird', unitPriceMinorSnapshot: 8000, quantityUnits: 1, lineTotalMinor: 8000 },
      ],
    } as unknown as OrderDetail);

    vi.spyOn(cartService, 'upsertItem')
      .mockRejectedValueOnce(new ApiError(0, 'Cannot reach the server.'))
      .mockRejectedValueOnce(new ApiError(500, 'Something went wrong on our side.'))
      .mockRejectedValueOnce(new ApiError(409, 'Conflict'))
      .mockResolvedValueOnce({ itemCount: 1, items: [], totalMinor: 75000 } as never);

    renderWithProviders(<HomePage />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Order again/i }));

    expect(await screen.findByText(/1 item added to your cart at current prices/i)).toBeInTheDocument();
    expect(screen.getByText(/Skipped unavailable items: Kienyeji Chicken/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Could not add due to a temporary connection or server error \(try again\): Eggs Tray 30, Eggs Half Tray/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open cart' })).toHaveAttribute('href', '/home/cart');
  });

  it('shows clear all-skipped message with no Open cart link when nothing could be added', async () => {
    vi.spyOn(ordersService, 'listMine').mockResolvedValue({ items: [completedOrderSummary], total: 1, page: 1, pageSize: 10 });
    vi.spyOn(ordersService, 'getMine').mockResolvedValue({
      ...completedOrderSummary,
      items: [
        { id: 1, orderId: 42, productId: 6, skuSnapshot: 'OUT-1', nameSnapshot: 'Sold Out Item', saleUnitLabelSnapshot: 'unit', unitPriceMinorSnapshot: 5000, quantityUnits: 1, lineTotalMinor: 5000 },
      ],
    } as unknown as OrderDetail);
    vi.spyOn(cartService, 'upsertItem').mockRejectedValueOnce(new ApiError(404, 'Not available'));

    renderWithProviders(<HomePage />);
    await userEvent.click(await screen.findByRole('button', { name: /Order again/i }));

    expect(await screen.findByText('No items from that order could be added right now.')).toBeInTheDocument();
    expect(screen.getByText(/Skipped unavailable items: Sold Out Item/i)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open cart' })).not.toBeInTheDocument();
  });

  it('omits delivery mode label when deliveryMode is missing or unrecognized', async () => {
    vi.spyOn(ordersService, 'listDeliveryZones').mockResolvedValue([
      { id: 9, name: 'Unknown Mode Zone', description: 'Check details.', feeMinor: 25000, isActive: true, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' },
    ]);
    renderWithProviders(<HomePage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Where we deliver' }));
    expect(await screen.findByText('Unknown Mode Zone')).toBeInTheDocument();
    expect(screen.queryByText('Boda delivery to the door')).not.toBeInTheDocument();
    expect(screen.queryByText('Parcel to a stage')).not.toBeInTheDocument();
  });

  it('hides Order again when there is no delivered or completed order', async () => {
    renderWithProviders(<HomePage />);
    await screen.findByRole('heading', { name: 'Hello, Jane' });
    expect(screen.queryByRole('button', { name: /Order again/i })).not.toBeInTheDocument();
  });

  it('shows catalogue products with Out of stock label and no stock numbers', async () => {
    renderWithProviders(<HomePage />);
    expect(await screen.findByText('Eggs Tray 30')).toBeInTheDocument();
    expect(screen.getByText('Broiler Chicken')).toBeInTheDocument();
    expect(screen.getByText('Manure Bag')).toBeInTheDocument();
    expect(screen.getByText('Sold Out Item')).toBeInTheDocument();
    expect(screen.queryByText(/\bin stock\b|\bremaining\b|\bleft\b/i)).not.toBeInTheDocument();
  });

  it('shows only active delivery zones with a fee and hides zones without a fee', async () => {
    renderWithProviders(<HomePage />);
    const toggle = await screen.findByRole('button', { name: 'Where we deliver' });
    await userEvent.click(toggle);
    expect(await screen.findByText('Meru Town')).toBeInTheDocument();
    expect(screen.getByText('Boda to your door')).toBeInTheDocument();
    expect(screen.getByText('Parcel to a stage')).toBeInTheDocument();
    expect(screen.queryByText('No Fee Zone')).not.toBeInTheDocument();
    expect(screen.queryByText('Inactive Zone')).not.toBeInTheDocument();
    expect(screen.getByText(/Farm pickup is available/i)).toBeInTheDocument();
  });

  it('shows How ordering works only before the first order and expands on click', async () => {
    renderWithProviders(<HomePage />);
    const btn = await screen.findByRole('button', { name: 'How ordering works' });
    await userEvent.click(btn);
    expect(await screen.findByText(new RegExp(siteConfig.paymentMethodLabel))).toBeInTheDocument();
  });

  it('hides How ordering works once the customer has placed an order', async () => {
    vi.spyOn(ordersService, 'listMine').mockResolvedValue({ items: [completedOrderSummary], total: 1, page: 1, pageSize: 10 });
    renderWithProviders(<HomePage />);
    await screen.findByRole('button', { name: /Order again/i });
    expect(screen.queryByRole('button', { name: 'How ordering works' })).not.toBeInTheDocument();
  });

  it('hides View orders and Active orders strip when customer has no orders', async () => {
    renderWithProviders(<HomePage />);
    expect(await screen.findByRole('heading', { name: 'Hello, Jane' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'View orders' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Active orders' })).not.toBeInTheDocument();
  });

  it('shows profile nudge when address is missing and hides it when set', async () => {
    useAuthMock.mockReturnValue({ user: { ...customerWithAddress, address: '' }, setAuthUser: vi.fn() });
    const { unmount } = renderWithProviders(<HomePage />);
    expect(await screen.findByText('Add your delivery address to check out faster.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Go to My account/i })).toHaveAttribute('href', '/home/account');
    unmount();

    useAuthMock.mockReturnValue({ user: customerWithAddress, setAuthUser: vi.fn() });
    renderWithProviders(<HomePage />);
    await screen.findByRole('heading', { name: 'Hello, Jane' });
    expect(screen.queryByText('Add your delivery address to check out faster.')).not.toBeInTheDocument();
  });
});

describe('Part B — Checkout address prefill & FAQ', () => {
  it('prefills checkout delivery address from the customer profile', async () => {
    vi.spyOn(cartService, 'get').mockResolvedValue({
      itemCount: 1,
      items: [{ id: 1, productId: 1, name: 'Eggs Tray 30', saleUnitLabel: 'tray', unitPriceMinor: 45000, quantityUnits: 1, lineTotalMinor: 45000 }],
      subtotalMinor: 45000,
      totalMinor: 45000,
    } as never);
    renderWithProviders(<CheckoutPage />);
    expect(await screen.findByDisplayValue('Makutano, Meru')).toBeInTheDocument();
  });

  it('opens FAQ items via keyboard and makes no refund, SMS, or rewards promises', async () => {
    render(<CustomerFaq />);
    const btn = screen.getByRole('button', { name: 'How do I pay for my order?' });
    btn.focus();
    await userEvent.keyboard('{Enter}');
    expect(btn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(new RegExp(siteConfig.mpesaNumberDisplay))).toBeInTheDocument();
    expect(screen.queryByText(/refund|sms|loyalty|rewards/i)).not.toBeInTheDocument();
  });

  it('renders Help and support page with clarified cancellation rule and FAQ', async () => {
    renderWithProviders(<CustomerSupportPage />);
    expect(screen.getByRole('heading', { name: 'Help and support' })).toBeInTheDocument();
    const cancelBtn = screen.getByRole('button', { name: 'Can I cancel my order?' });
    await userEvent.click(cancelBtn);
    expect(screen.getByText(/waiting for payment \(unpaid\)/i)).toBeInTheDocument();
    expect(screen.queryByText(/PENDING_PAYMENT|UNPAID/)).not.toBeInTheDocument();
    expect(screen.getByText(/contact the farm office to request cancellation/i)).toBeInTheDocument();
  });
});
