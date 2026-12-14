import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CustomerCatalogueItem, Role } from '@ziwani/shared';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RequireRole } from '../app/RouteGuards';
import { ToastProvider } from '../components';
import { ApiError } from '../lib/api';
import { flatNav } from '../lib/navigation';
import { catalogueService } from '../services/catalogue';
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
    expect(screen.getByRole('heading', { name: 'Shop Our Products' })).toBeInTheDocument();
    expect(screen.getByText('Quality poultry products from Ziwani Poultry Farm.')).toBeInTheDocument();
    expect(screen.getByText('Dressed Broiler')).toBeInTheDocument();
    expect(screen.getByText('Composted Manure 50kg')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'View Product' })).toHaveLength(3);

    expect(screen.getByText('KSh 450')).toBeInTheDocument();
    expect(screen.getByText('KSh 650.50')).toBeInTheDocument();
    expect(screen.getByText('KSh 250')).toBeInTheDocument();

    const listing = screen.getByRole('region', { name: 'Product listing' });
    expect(within(listing).getByText('In Stock', { selector: 'span' })).toBeInTheDocument();
    expect(within(listing).getByText('Low Stock', { selector: 'span' })).toBeInTheDocument();
    expect(within(listing).getByText('Out of Stock', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByText('Showing 3 products')).toBeInTheDocument();

    // Neutral placeholder for null image, and broken image fallback on error
    expect(screen.getByLabelText('Dressed Broiler placeholder')).toBeInTheDocument();
    const brokenImg = screen.getByAltText('Composted Manure 50kg');
    fireEvent.error(brokenImg);
    expect(await screen.findByLabelText('Composted Manure 50kg placeholder')).toBeInTheDocument();

    // Zero internal stock/ledger/cart leakage
    expect(screen.queryByText(/availableUnits|eggCollection|sourceFlock|add to cart|checkout/i)).not.toBeInTheDocument();
  });

  it('supports search, category filter, availability filter, sorting, and empty search reset', async () => {
    const listSpy = vi.spyOn(catalogueService, 'list').mockResolvedValue(sampleItems);
    const user = userEvent.setup();
    renderCatalogue();

    await screen.findByText('30-Egg Farm Tray');

    // Sort price descending -> Dressed Broiler (650.50) first
    await user.selectOptions(screen.getByLabelText(/sort by/i), 'PRICE_DESC');
    const headingsDesc = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headingsDesc[0]).toBe('Dressed Broiler');

    // Sort price ascending -> Composted Manure 50kg (250) first
    await user.selectOptions(screen.getByLabelText(/sort by/i), 'PRICE_ASC');
    const headingsAsc = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headingsAsc[0]).toBe('Composted Manure 50kg');

    // Availability filter -> Low Stock only
    await user.click(screen.getByRole('button', { name: 'Low Stock' }));
    expect(screen.getByText('Showing 1 product')).toBeInTheDocument();
    expect(screen.queryByText('30-Egg Farm Tray')).not.toBeInTheDocument();

    // Clear filters restores all 3
    await user.click(screen.getAllByRole('button', { name: /clear filters/i })[0]!);
    expect(screen.getByText('Showing 3 products')).toBeInTheDocument();

    // Category filter passes to API and search empty state works
    listSpy.mockResolvedValueOnce([]);
    await user.click(screen.getByRole('button', { name: 'By-product' }));
    await waitFor(() => expect(listSpy).toHaveBeenCalledWith({ category: 'BY_PRODUCT' }));
    expect(await screen.findByText(/no matching products/i)).toBeInTheDocument();

    // Search passes search query
    listSpy.mockResolvedValueOnce([]);
    await user.type(screen.getByLabelText(/search products/i), 'nonexistent');
    await waitFor(() => expect(listSpy).toHaveBeenCalledWith({ search: 'nonexistent', category: 'BY_PRODUCT' }));
  });

  it('renders empty catalogue state and API error with retry (never empty state on failure)', async () => {
    const listSpy = vi.spyOn(catalogueService, 'list').mockRejectedValueOnce(new ApiError(500, 'Server down'));
    const user = userEvent.setup();
    renderCatalogue();

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not load the product catalogue/i);
    expect(screen.queryByText(/no products available yet/i)).not.toBeInTheDocument();

    listSpy.mockResolvedValueOnce([]);
    await user.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByText(/no products available yet/i)).toBeInTheDocument();
  });

  it('renders customer-safe product detail page and navigates back to catalogue', async () => {
    const user = userEvent.setup();
    renderCatalogue('/home/products/1', 'CUSTOMER');

    expect(await screen.findByRole('heading', { name: '30-Egg Farm Tray' })).toBeInTheDocument();
    expect(screen.getByText('KSh 450')).toBeInTheDocument();
    expect(screen.getByText('In Stock')).toBeInTheDocument();
    expect(screen.getByText('Fresh grade-A eggs in 30-egg tray.')).toBeInTheDocument();
    expect(screen.queryByText(/availableUnits|eggCollection|sourceFlock|add to cart/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: /back to catalogue/i }));
    expect(await screen.findByText('Showing 3 products')).toBeInTheDocument();
  });
});
