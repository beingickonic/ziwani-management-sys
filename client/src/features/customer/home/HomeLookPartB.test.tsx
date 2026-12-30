import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { CartSummary, CustomerCatalogueItem, DeliveryZoneItem, OrderSummary } from '@ziwani/shared';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../../components';
import { HomePage } from '../../../pages/HomePage';
import { cartService } from '../../../services/cart';
import { catalogueService } from '../../../services/catalogue';
import { ordersService } from '../../../services/orders';

const useAuthMock = vi.fn();
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => useAuthMock() }));

const customer = {
  id: 7,
  email: 'grace@example.com',
  fullName: 'Grace Mutua',
  phone: '0712345678',
  address: 'Meru Town',
  role: 'CUSTOMER' as const,
  status: 'ACTIVE' as const,
  codApproved: false,
  lastLoginAt: null,
  createdAt: '2026-12-01T00:00:00.000Z',
};

function makeProduct(overrides: Partial<CustomerCatalogueItem> = {}): CustomerCatalogueItem {
  return {
    id: 1,
    sku: 'EGG-30',
    name: 'Fresh Tray Eggs',
    category: 'EGGS',
    description: null,
    saleUnitLabel: 'tray',
    unitPriceMinor: 45000,
    imageUrl: null,
    availabilityStatus: 'IN_STOCK',
    ...overrides,
  };
}

function makeOrder(overrides: Partial<OrderSummary> = {}): OrderSummary {
  return {
    id: 10,
    orderNumber: 'ORD-0010',
    customerId: 7,
    customerName: 'Grace Mutua',
    status: 'PENDING_PAYMENT',
    paymentStatus: 'UNPAID',
    fulfilmentMethod: 'FARM_DELIVERY',
    paymentMethod: 'MPESA_MANUAL',
    totalMinor: 90000,
    subtotalMinor: 70000,
    deliveryFeeMinor: 20000,
    hasReportedPayment: false,
    itemCount: 2,
    createdAt: '2026-12-20T09:00:00.000Z',
    updatedAt: '2026-12-20T09:00:00.000Z',
    ...overrides,
  } as OrderSummary;
}

function renderHome() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, retryDelay: 0 } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ToastProvider>
          <HomePage />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
  useAuthMock.mockReturnValue({ user: customer, setAuthUser: vi.fn() });
  vi.spyOn(ordersService, 'listMine').mockResolvedValue({
    items: [],
    total: 0,
    page: 1,
    pageSize: 10,
  });
  vi.spyOn(catalogueService, 'list').mockResolvedValue([makeProduct()]);
  vi.spyOn(ordersService, 'listDeliveryZones').mockResolvedValue([]);
  vi.spyOn(cartService, 'get').mockResolvedValue({
    items: [],
    itemCount: 0,
    subtotalMinor: 0,
  } as unknown as CartSummary);
});

describe('Part B — Shop-first Customer Home', () => {
  it('shows Hello greeting with stored first name and hides View orders when customer has no orders', async () => {
    renderHome();
    expect(await screen.findByRole('heading', { name: 'Hello, Grace' })).toBeInTheDocument();
    expect(screen.getByText('Ziwani Poultry Farm, Meru, Kenya')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'View orders' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Active orders' })).not.toBeInTheDocument();
  });

  it('shows active order strip with View all orders link when multiple active orders exist', async () => {
    vi.spyOn(ordersService, 'listMine').mockResolvedValue({
      items: [
        makeOrder({ id: 1, orderNumber: 'ORD-0001' }),
        makeOrder({ id: 2, orderNumber: 'ORD-0002', status: 'CONFIRMED', paymentStatus: 'PAID' }),
      ],
      total: 2,
      page: 1,
      pageSize: 10,
    });

    renderHome();
    const strip = await screen.findByRole('region', { name: 'Active orders' });
    expect(within(strip).getByText('ORD-0001')).toBeInTheDocument();
    expect(within(strip).getByText('ORD-0002')).toBeInTheDocument();
    expect(within(strip).getByRole('link', { name: 'Report payment' })).toBeInTheDocument();
    expect(within(strip).getByRole('link', { name: 'View order' })).toBeInTheDocument();
    expect(within(strip).getByRole('link', { name: 'View all orders' })).toBeInTheDocument();
  });

  it('uses 2/3/4 responsive grid classes and renders category label text fallback without image', async () => {
    vi.spyOn(catalogueService, 'list').mockResolvedValue([
      makeProduct({ id: 1, name: 'Tray Eggs', category: 'EGGS', imageUrl: null }),
    ]);

    renderHome();
    const card = (await screen.findByText('Tray Eggs')).closest('article')!;
    expect(card.parentElement?.className).toContain('grid-cols-2');
    expect(card.parentElement?.className).toContain('md:grid-cols-3');
    expect(card.parentElement?.className).toContain('xl:grid-cols-4');
    expect(within(card).getByLabelText('Tray Eggs placeholder')).toHaveTextContent('Eggs');
    expect(within(card).getByText(/per tray/)).toBeInTheDocument();
  });

  it('hides category chips when only one category exists and shows them with plain labels when multiple exist', async () => {
    renderHome();
    await screen.findByText('Fresh Tray Eggs');
    expect(screen.queryByRole('group', { name: 'Product categories' })).not.toBeInTheDocument();

    vi.spyOn(catalogueService, 'list').mockResolvedValue([
      makeProduct({ id: 1, category: 'EGGS', name: 'Tray Eggs' }),
      makeProduct({ id: 2, category: 'BY_PRODUCT', name: 'Feather Meal' }),
    ]);
    renderHome();
    const chips = await screen.findByRole('group', { name: 'Product categories' });
    expect(within(chips).getByRole('button', { name: 'All' })).toBeInTheDocument();
    expect(within(chips).getByRole('button', { name: 'Eggs' })).toBeInTheDocument();
    expect(within(chips).getByRole('button', { name: 'By-products' })).toBeInTheDocument();

    fireEvent.click(within(chips).getByRole('button', { name: 'By-products' }));
    expect(screen.getByText('Feather Meal')).toBeInTheDocument();
    expect(screen.queryByText('Tray Eggs')).not.toBeInTheDocument();
  });

  it('calls cart endpoint once on rapid double tap, shows Added state, and displays mobile cart bar with server total', async () => {
    let resolveCart!: (c: CartSummary) => void;
    const upsertSpy = vi.spyOn(cartService, 'upsertItem').mockReturnValue(
      new Promise((resolve) => {
        resolveCart = resolve;
      }),
    );

    renderHome();
    const btn = await screen.findByRole('button', { name: 'Add to cart' });
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(() => {
      expect(upsertSpy).toHaveBeenCalledTimes(1);
    });

    resolveCart({
      items: [],
      itemCount: 2,
      subtotalMinor: 90000,
    } as unknown as CartSummary);

    expect(await screen.findByRole('button', { name: 'Added' })).toBeInTheDocument();
    const bar = await screen.findByTestId('mobile-cart-bar');
    expect(bar).toHaveTextContent('2 items');
    expect(bar).toHaveTextContent('KSh 900');
  });

  it('hides mobile cart bar when cart is empty or total is zero', async () => {
    renderHome();
    await screen.findByText('Fresh Tray Eggs');
    expect(screen.queryByTestId('mobile-cart-bar')).not.toBeInTheDocument();
  });

  it('shows only fee-bearing active delivery zones inside collapsed Where we deliver row with Boda/Parcel wording', async () => {
    vi.spyOn(ordersService, 'listDeliveryZones').mockResolvedValue([
      {
        id: 1,
        name: 'Makutano',
        deliveryMode: 'BODA',
        description: 'Same-day boda',
        feeMinor: 15000,
        isActive: true,
      },
      {
        id: 2,
        name: 'Nairobi Stage',
        deliveryMode: 'PARCEL',
        description: 'Collected at stage',
        feeMinor: 35000,
        isActive: true,
      },
      {
        id: 3,
        name: 'No Fee Zone',
        deliveryMode: 'BODA',
        description: 'Hidden',
        feeMinor: null,
        isActive: true,
      },
    ] as DeliveryZoneItem[]);

    renderHome();
    const toggle = await screen.findByRole('button', { name: 'Where we deliver' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);

    expect(await screen.findByText('Makutano')).toBeInTheDocument();
    expect(screen.getByText('Boda to your door')).toBeInTheDocument();
    expect(screen.getByText('Nairobi Stage')).toBeInTheDocument();
    expect(screen.getByText('Parcel to a stage')).toBeInTheDocument();
    expect(screen.queryByText('No Fee Zone')).not.toBeInTheDocument();
  });

  it('contains no stock numbers, NaN, undefined, or [object Object] across rendered Home states', async () => {
    vi.spyOn(catalogueService, 'list').mockResolvedValue([
      makeProduct({ id: 1, name: 'Available Tray', availabilityStatus: 'IN_STOCK' }),
      makeProduct({ id: 2, name: 'Empty Tray', availabilityStatus: 'OUT_OF_STOCK' }),
    ]);

    const { container } = renderHome();
    await waitFor(() => {
      expect(screen.getByText('Available Tray')).toBeInTheDocument();
    });

    const text = container.textContent ?? '';
    expect(text).not.toMatch(/\bNaN\b/);
    expect(text).not.toMatch(/\bundefined\b/);
    expect(text).not.toContain('[object Object]');
    expect(text).not.toMatch(/stock\s*:\s*\d+/i);
    expect(text).not.toMatch(/reserved/i);
    expect(text).not.toMatch(/cost price/i);
  });

  it('shows Out of stock exactly once and hides the quantity stepper on out-of-stock cards', async () => {
    vi.spyOn(catalogueService, 'list').mockResolvedValue([
      makeProduct({ id: 2, name: 'Empty Tray', availabilityStatus: 'OUT_OF_STOCK' }),
    ]);

    renderHome();
    const card = (await screen.findByText('Empty Tray')).closest('article')!;
    expect(within(card).getAllByText('Out of stock')).toHaveLength(1);
    expect(within(card).getByRole('button', { name: 'Out of stock' })).toBeDisabled();
    expect(within(card).queryByLabelText(/Empty Tray quantity/i)).not.toBeInTheDocument();
  });

  it('uses matching heading typography and padding classes on How ordering works and Where we deliver toggles', async () => {
    renderHome();
    const howToggle = await screen.findByRole('button', { name: 'How ordering works' });
    const deliverToggle = await screen.findByRole('button', { name: 'Where we deliver' });
    expect(howToggle.className).toBe(deliverToggle.className);
  });
});
