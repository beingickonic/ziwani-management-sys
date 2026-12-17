import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CartSummary, CustomerCatalogueItem, Role } from '@ziwani/shared';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RequireRole } from '../app/RouteGuards';
import { ToastProvider } from '../components';
import { ApiError } from '../lib/api';
import { flatNav } from '../lib/navigation';
import { cartService } from '../services/cart';
import { catalogueService } from '../services/catalogue';
import { CartPage } from './CartPage';
import { CustomerCataloguePage } from './CustomerCataloguePage';
import { CustomerProductDetailPage } from './CustomerProductDetailPage';

const useAuthMock = vi.fn();
vi.mock('../features/auth/AuthContext', () => ({ useAuth: () => useAuthMock() }));

const sampleItems: CustomerCatalogueItem[] = [
  {
    id: 1,
    sku: 'EGG-30',
    name: '30-Egg Farm Tray',
    category: 'EGGS',
    description: 'Fresh grade-A eggs in 30-egg tray.',
    imageUrl: 'https://example.com/eggs.jpg',
    saleUnitLabel: '30-Egg Tray',
    unitPriceMinor: 45000,
    availabilityStatus: 'IN_STOCK',
  },
  {
    id: 2,
    sku: 'BIRD-1',
    name: 'Dressed Broiler',
    category: 'POULTRY',
    description: 'Whole dressed broiler chicken.',
    imageUrl: null,
    saleUnitLabel: 'Bird',
    unitPriceMinor: 65050,
    availabilityStatus: 'LOW_STOCK',
  },
  {
    id: 3,
    sku: 'MAN-50',
    name: 'Composted Manure 50kg',
    category: 'MANURE',
    description: null,
    imageUrl: 'https://example.com/broken.jpg',
    saleUnitLabel: '50 kg bag',
    unitPriceMinor: 25000,
    availabilityStatus: 'OUT_OF_STOCK',
  },
];

function renderCatalogue(initialPath = '/home/products', role: Role = 'CUSTOMER') {
  useAuthMock.mockReturnValue({
    user: { id: 12, fullName: `Test ${role}`, email: `${role.toLowerCase()}@ziwani.test`, role, status: 'ACTIVE' },
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialPath]}>
        <ToastProvider>
          <Routes>
            <Route element={<RequireRole roles={['CUSTOMER']} />}>
              <Route path="/home/products" element={<CustomerCataloguePage />} />
              <Route path="/home/products/:id" element={<CustomerProductDetailPage />} />
              <Route path="/home/cart" element={<CartPage />} />
            </Route>
            <Route path="/today" element={<div>Staff Today Redirect</div>} />
            <Route path="/orders" element={<div>Orders Redirect</div>} />
            <Route path="/driver" element={<div>Driver Redirect</div>} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Phase 4B.3B Customer-Facing Product Catalogue UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(catalogueService, 'list').mockResolvedValue(sampleItems);
    vi.spyOn(catalogueService, 'get').mockResolvedValue(sampleItems[0]!);
    vi.spyOn(cartService, 'get').mockResolvedValue({
      id: 1,
      items: [],
      itemCount: 0,
      subtotalMinor: 0,
      updatedAt: '2026-12-15T00:00:00.000Z',
    });
  });

  it('includes Products in CUSTOMER navigation and blocks unauthorized roles', async () => {
    const navItems = flatNav('CUSTOMER');
    expect(navItems.some((i) => i.label === 'Products' && i.to === '/home/products')).toBe(true);

    const w = renderCatalogue('/home/products', 'WORKER');
    expect(await screen.findByText('Staff Today Redirect')).toBeInTheDocument();
    w.unmount();

    const d = renderCatalogue('/home/products', 'DISPATCHER');
    expect(await screen.findByText('Orders Redirect')).toBeInTheDocument();
    d.unmount();

    renderCatalogue('/home/products', 'DRIVER');
    expect(await screen.findByText('Driver Redirect')).toBeInTheDocument();
  });

  it('shows loading state, renders customer-safe cards with KSh pricing, availability badges, and broken image fallback', async () => {
    let resolveList!: (items: CustomerCatalogueItem[]) => void;
    vi.spyOn(catalogueService, 'list').mockImplementationOnce(
      () =>
        new Promise((res) => {
          resolveList = res;
        }),
    );

    renderCatalogue();
    expect(screen.getByText(/loading available farm products/i)).toBeInTheDocument();

    resolveList(sampleItems);

    expect(await screen.findByText('30-Egg Farm Tray')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Products' })).toBeInTheDocument();
    expect(screen.getByText('Dressed Broiler')).toBeInTheDocument();
    expect(screen.getByText('Composted Manure 50kg')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'View Product' })).toHaveLength(3);
    expect(screen.getAllByRole('button', { name: 'Add to cart' })).toHaveLength(3);

    expect(screen.getByText('KSh 450')).toBeInTheDocument();
    expect(screen.getByText('KSh 650.50')).toBeInTheDocument();
    expect(screen.getByText('KSh 250')).toBeInTheDocument();

    // Only Available and Out of stock (no Low Stock badge, no search when <= 12 products)
    expect(screen.getAllByText('Available')).toHaveLength(2);
    expect(screen.getByText('Out of stock')).toBeInTheDocument();
    expect(screen.queryByText(/Low stock/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/search products/i)).not.toBeInTheDocument();

    // Neutral placeholder for null image, and broken image fallback on error
    expect(screen.getByLabelText('Dressed Broiler placeholder')).toBeInTheDocument();
    const brokenImg = screen.getByAltText('Composted Manure 50kg');
    fireEvent.error(brokenImg);
    expect(await screen.findByLabelText('Composted Manure 50kg placeholder')).toBeInTheDocument();

    // Zero internal stock/ledger leakage
    expect(screen.queryByText(/availableUnits|eggCollection|sourceFlock/i)).not.toBeInTheDocument();
  });

  it('supports category chips, shows search when > 12 products, and adds to cart with error handling', async () => {
    const manyItems = Array.from({ length: 13 }, (_, idx) => ({
      ...sampleItems[0]!,
      id: idx + 1,
      sku: `EGG-${idx + 1}`,
      name: `Egg Pack ${idx + 1}`,
    }));
    const listSpy = vi.spyOn(catalogueService, 'list').mockResolvedValue(manyItems);
    const upsertSpy = vi.spyOn(cartService, 'upsertItem').mockResolvedValue({
      id: 1,
      items: [
        {
          id: 10,
          productId: 1,
          sku: 'EGG-1',
          name: 'Egg Pack 1',
          saleUnitLabel: '30-Egg Tray',
          unitPriceMinor: 45000,
          quantityUnits: 2,
          lineTotalMinor: 90000,
          availabilityStatus: 'IN_STOCK',
          isAvailableForOrder: true,
        },
      ],
      itemCount: 2,
      subtotalMinor: 90000,
      updatedAt: '2026-12-15T00:00:00.000Z',
    });

    const user = userEvent.setup({ delay: null });
    renderCatalogue();

    await screen.findByText('Egg Pack 1');
    expect(screen.getByLabelText(/search products/i)).toBeInTheDocument();

    // Stepper increment & Add to cart
    await user.click(screen.getByRole('button', { name: /^increase quantity for egg pack 1$/i }));
    await user.click(screen.getAllByRole('button', { name: 'Add to cart' })[0]!);
    await waitFor(() => expect(upsertSpy).toHaveBeenCalledWith(1, 2));

    // Insufficient stock 409 shows customer-safe message without stock counts
    upsertSpy.mockRejectedValueOnce(new ApiError(409, 'Only 1 unit left'));
    await user.click(screen.getAllByRole('button', { name: 'Add to cart' })[0]!);
    expect(await screen.findByRole('alert')).toHaveTextContent('We cannot supply that quantity right now.');

    // Category filter passes to API and empty state works
    listSpy.mockResolvedValueOnce([]);
    await user.click(screen.getByRole('button', { name: 'By-product' }));
    await waitFor(() => expect(listSpy).toHaveBeenCalledWith({ category: 'BY_PRODUCT' }));
    expect(await screen.findByText(/no matching products/i)).toBeInTheDocument();
  }, 15000);

  it('renders empty catalogue state and API error with retry (never empty state on failure)', async () => {
    const listSpy = vi.spyOn(catalogueService, 'list').mockRejectedValueOnce(new ApiError(500, 'Server down'));
    const user = userEvent.setup({ delay: null });
    renderCatalogue();

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not load the product catalogue/i);
    expect(screen.queryByText(/no products available yet/i)).not.toBeInTheDocument();

    listSpy.mockResolvedValueOnce([]);
    await user.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByText(/no products available yet/i)).toBeInTheDocument();
  });

  it('renders customer-safe product detail page without SKU and navigates back to catalogue', async () => {
    const user = userEvent.setup({ delay: null });
    renderCatalogue('/home/products/1', 'CUSTOMER');

    expect(await screen.findByRole('heading', { name: '30-Egg Farm Tray' })).toBeInTheDocument();
    expect(screen.getByText('KSh 450')).toBeInTheDocument();
    expect(screen.getByText('Available')).toBeInTheDocument();
    expect(screen.getByText('Fresh grade-A eggs in 30-egg tray.')).toBeInTheDocument();
    expect(screen.queryByText('EGG-30')).not.toBeInTheDocument();
    expect(screen.queryByText(/availableUnits|eggCollection|sourceFlock/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: /back to catalogue/i }));
    expect(await screen.findByRole('heading', { name: 'Products' })).toBeInTheDocument();
  });

  it('renders cart page with quantity update and item removal', async () => {
    const initialCart: CartSummary = {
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
    vi.spyOn(cartService, 'get').mockResolvedValue(initialCart);
    const upsertSpy = vi.spyOn(cartService, 'upsertItem').mockResolvedValue({
      ...initialCart,
      items: [{ ...initialCart.items[0]!, quantityUnits: 2, lineTotalMinor: 90000 }],
      itemCount: 2,
      subtotalMinor: 90000,
    });
    const removeSpy = vi.spyOn(cartService, 'removeItem').mockResolvedValue({
      ...initialCart,
      items: [],
      itemCount: 0,
      subtotalMinor: 0,
    });

    const user = userEvent.setup({ delay: null });
    renderCatalogue('/home/cart', 'CUSTOMER');

    expect(await screen.findByRole('heading', { name: 'Your Cart' })).toBeInTheDocument();
    expect(screen.getAllByText('KSh 450').length).toBeGreaterThanOrEqual(1);

    await user.click(screen.getByRole('button', { name: /increase quantity for 30-egg farm tray/i }));
    await waitFor(() => expect(upsertSpy).toHaveBeenCalledWith(1, 2));
    expect(await screen.findAllByText('KSh 900')).not.toHaveLength(0);

    await user.click(screen.getByRole('button', { name: /remove 30-egg farm tray/i }));
    await waitFor(() => expect(removeSpy).toHaveBeenCalledWith(1));
    expect(await screen.findByText('Your cart is empty')).toBeInTheDocument();
  });
});
