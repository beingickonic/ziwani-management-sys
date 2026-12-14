import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  EggCollectionItem,
  EggPackagingUnitItem,
  FlockItem,
  ProductAllocationMovementItem,
  ProductItem,
  ProductReconciliationReport,
  ProductStockSummary,
  Role,
} from '@ziwani/shared';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RequireRole } from '../app/RouteGuards';
import { ToastProvider } from '../components';
import { ApiError } from '../lib/api';
import { eggsService } from '../services/eggs';
import { flocksService } from '../services/flocks';
import { productsService } from '../services/products';
import { ProductDetailPage } from './ProductDetailPage';
import { ProductsPage } from './ProductsPage';

const useAuthMock = vi.fn();
vi.mock('../features/auth/AuthContext', () => ({ useAuth: () => useAuthMock() }));

const sampleEggProduct: ProductItem = {
  id: 1,
  sku: 'EGG-PACK-12',
  name: '12-Egg Farm Pack',
  category: 'EGGS',
  description: 'Fresh farm eggs',
  imageUrl: null,
  saleUnitLabel: '12-Pack',
  eggPackagingUnitId: 2,
  eggPackagingCode: 'PACK12',
  baseUnitType: 'EGG_PIECES',
  baseUnitsPerSaleUnit: 12,
  unitPriceMinor: 25000,
  availableUnits: 10,
  lowStockThresholdUnits: 5,
  availabilityStatus: 'IN_STOCK',
  isActive: true,
  isCustomerVisible: true,
  createdAt: '2026-12-14T00:00:00.000Z',
  updatedAt: '2026-12-14T00:00:00.000Z',
};

const sampleManureProduct: ProductItem = {
  id: 2,
  sku: 'MAN-BAG-50',
  name: 'Organic Manure 50kg',
  category: 'MANURE',
  description: null,
  imageUrl: null,
  saleUnitLabel: '50 kg bag',
  eggPackagingUnitId: null,
  eggPackagingCode: null,
  baseUnitType: 'GRAMS',
  baseUnitsPerSaleUnit: 50000,
  unitPriceMinor: 35000,
  availableUnits: 3,
  lowStockThresholdUnits: 5,
  availabilityStatus: 'LOW_STOCK',
  isActive: true,
  isCustomerVisible: false,
  createdAt: '2026-12-14T00:00:00.000Z',
  updatedAt: '2026-12-14T00:00:00.000Z',
};

const sampleSummary: ProductStockSummary = {
  generatedAt: '2026-12-14T10:00:00.000Z',
  totalProducts: 2,
  activeProducts: 2,
  customerVisibleProducts: 1,
  inStockCount: 1,
  lowStockCount: 1,
  outOfStockCount: 0,
  totalAvailableUnits: 13,
  recentMovements: [],
};

const sampleMovement: ProductAllocationMovementItem = {
  id: 101,
  productId: 1,
  productSku: 'EGG-PACK-12',
  productName: '12-Egg Farm Pack',
  movementType: 'ALLOCATE_IN',
  quantityDeltaUnits: 5,
  balanceBeforeUnits: 5,
  balanceAfterUnits: 10,
  movementDate: '2026-12-14',
  sourceFlockId: null,
  sourceFlockReference: null,
  idempotencyKey: 'key-101',
  reversedMovementId: null,
  isReversed: false,
  reason: 'Morning grading',
  notes: null,
  recordedById: 1,
  recordedByName: 'Farm Admin',
  eggAllocations: [
    {
      id: 1,
      movementId: 101,
      productId: 1,
      eggCollectionId: 77,
      collectionDate: '2026-12-14',
      flockReference: 'FLK-1',
      allocatedEggs: 60,
      createdAt: '2026-12-14T08:00:00.000Z',
    },
  ],
  createdAt: '2026-12-14T08:00:00.000Z',
};

const samplePackaging: EggPackagingUnitItem = {
  id: 2,
  code: 'PACK12',
  name: '12-Egg Pack',
  eggsPerUnit: 12,
  isDefault: false,
  isActive: true,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const sampleCollection: EggCollectionItem = {
  id: 77,
  collectionDate: '2026-12-14',
  flockId: 10,
  flockReference: 'FLK-1',
  flockName: 'Layer Batch 1',
  poultryType: 'LAYER',
  purpose: 'EGG_PRODUCTION',
  houseId: 1,
  houseCode: 'H-1',
  houseName: 'House 1',
  normalEggs: 40,
  smallEggs: 8,
  crackedEggs: 2,
  damagedEggs: 0,
  totalEggs: 50,
  liveBirdsAtCollection: 200,
  layingRatePct: 25,
  notes: null,
  recordedById: 1,
  recordedByName: 'Manager',
  updatedById: null,
  createdAt: '2026-12-14T06:00:00.000Z',
  updatedAt: '2026-12-14T06:00:00.000Z',
};

function renderWithRoutes(initialPath: string, role: Role = 'ADMIN') {
  useAuthMock.mockReturnValue({
    user: { id: 1, fullName: `Test ${role}`, email: `${role.toLowerCase()}@ziwani.test`, role, status: 'ACTIVE' },
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialPath]}>
        <ToastProvider>
          <Routes>
            <Route element={<RequireRole roles={['ADMIN', 'MANAGER', 'WORKER']} />}>
              <Route path="/products" element={<ProductsPage />} />
              <Route path="/products/:id" element={<ProductDetailPage />} />
            </Route>
            <Route path="/home" element={<div>Customer Home Redirect</div>} />
            <Route path="/orders" element={<div>Orders Redirect</div>} />
            <Route path="/driver" element={<div>Driver Redirect</div>} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Phase 4B.3A Internal Product Management UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(productsService, 'summary').mockResolvedValue(sampleSummary);
    vi.spyOn(productsService, 'list').mockResolvedValue([sampleEggProduct, sampleManureProduct]);
    vi.spyOn(productsService, 'get').mockResolvedValue(sampleEggProduct);
    vi.spyOn(productsService, 'listMovements').mockResolvedValue({
      items: [sampleMovement],
      total: 1,
      page: 1,
      pageSize: 20,
    });
    vi.spyOn(eggsService, 'listPackaging').mockResolvedValue([samplePackaging]);
    vi.spyOn(eggsService, 'listCollections').mockResolvedValue({
      items: [sampleCollection],
      total: 1,
      page: 1,
      pageSize: 50,
    });
    vi.spyOn(flocksService, 'list').mockResolvedValue({
      items: [] as FlockItem[],
      total: 0,
      page: 1,
      pageSize: 100,
    });
  });

  it('renders ADMIN directory, summary metrics, and runs read-only reconciliation', async () => {
    const reconcileReport: ProductReconciliationReport = {
      generatedAt: '2026-12-14T10:00:00.000Z',
      totalProductsChecked: 2,
      totalEggCollectionsChecked: 1,
      discrepanciesCount: 0,
      isReconciled: true,
      mismatches: [],
      eggCollectionDiscrepancies: [],
    };
    const reconcileSpy = vi.spyOn(productsService, 'reconcile').mockResolvedValue(reconcileReport);

    const user = userEvent.setup();
    renderWithRoutes('/products', 'ADMIN');

    expect((await screen.findAllByText('12-Egg Farm Pack')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Organic Manure 50kg').length).toBeGreaterThan(0);
    expect(screen.getAllByText('KSh 250').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /create product/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /reconcile stock/i }));
    await waitFor(() => expect(reconcileSpy).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/all balances and source allocations are reconciled/i)).toBeInTheDocument();
  });

  it('hides ADMIN reconciliation from MANAGER and enforces read-only UI for WORKER', async () => {
    const first = renderWithRoutes('/products', 'MANAGER');
    expect((await screen.findAllByText('12-Egg Farm Pack')).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /create product/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /reconcile stock/i })).not.toBeInTheDocument();
    first.unmount();

    renderWithRoutes('/products', 'WORKER');
    expect(await screen.findAllByText(/read-only view/i)).not.toHaveLength(0);
    expect(screen.queryByRole('button', { name: /create product/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^edit$/i })).not.toBeInTheDocument();
  });

  it('redirects CUSTOMER, DISPATCHER, and DRIVER away from /products', async () => {
    renderWithRoutes('/products', 'CUSTOMER');
    expect(await screen.findByText('Customer Home Redirect')).toBeInTheDocument();

    renderWithRoutes('/products', 'DISPATCHER');
    expect(await screen.findByText('Orders Redirect')).toBeInTheDocument();

    renderWithRoutes('/products', 'DRIVER');
    expect(await screen.findByText('Driver Redirect')).toBeInTheDocument();
  });

  it('handles loading, empty, and error states on /products', async () => {
    vi.spyOn(productsService, 'list').mockRejectedValueOnce(new ApiError(500, 'Server error'));
    renderWithRoutes('/products', 'ADMIN');
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not load products/i);

    vi.spyOn(productsService, 'list').mockResolvedValueOnce([]);
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByText(/no products found/i)).toBeInTheDocument();
  });

  it('validates and creates a product using configured packaging and prevents duplicate submissions', async () => {
    let resolveCreate!: (p: ProductItem) => void;
    const createSpy = vi.spyOn(productsService, 'create').mockImplementation(
      () =>
        new Promise((res) => {
          resolveCreate = res;
        }),
    );

    const user = userEvent.setup();
    renderWithRoutes('/products', 'ADMIN');
    await screen.findAllByText('12-Egg Farm Pack');

    await user.click(screen.getByRole('button', { name: /create product/i }));
    const dialog = await screen.findByRole('dialog');

    await user.type(within(dialog).getByLabelText(/product name/i), 'Test 12 Pack');
    await user.type(within(dialog).getByLabelText(/^sku$/i), 'egg-test-12');
    await user.selectOptions(within(dialog).getByLabelText(/egg packaging unit/i), '2');
    await user.type(within(dialog).getByLabelText(/selling price/i), '250.50');

    const submitBtn = within(dialog).getByRole('button', { name: /create product/i });
    await user.click(submitBtn);

    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1));
    expect(createSpy.mock.calls[0]?.[0]).toMatchObject({
      sku: 'EGG-TEST-12',
      baseUnitsPerSaleUnit: 12,
      unitPriceMinor: 25050,
    });
    expect(within(dialog).getByRole('button', { name: /creating/i })).toBeDisabled();

    resolveCreate({ ...sampleEggProduct, id: 9, sku: 'EGG-TEST-12', name: 'Test 12 Pack' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('supports product detail editing, activation/visibility confirmation, egg allocation validation, deallocation, and reversal', async () => {
    const updateSpy = vi.spyOn(productsService, 'update').mockResolvedValue({ ...sampleEggProduct, isCustomerVisible: false });
    const allocSpy = vi.spyOn(productsService, 'allocate').mockResolvedValue({
      movement: { ...sampleMovement, id: 102, balanceAfterUnits: 14 },
      deduplicated: false,
    });
    const reverseSpy = vi.spyOn(productsService, 'reverseMovement').mockResolvedValue({
      movement: { ...sampleMovement, id: 103, movementType: 'REVERSAL', quantityDeltaUnits: -5, balanceAfterUnits: 5 },
      deduplicated: false,
    });

    const user = userEvent.setup();
    renderWithRoutes('/products/1', 'ADMIN');
    expect(await screen.findByText('12-Egg Farm Pack')).toBeInTheDocument();

    // Edit modal does not expose availableUnits
    await user.click(screen.getByRole('button', { name: /edit details/i }));
    const editDialog = await screen.findByRole('dialog');
    expect(within(editDialog).queryByLabelText(/available/i)).not.toBeInTheDocument();
    await user.click(within(editDialog).getByRole('button', { name: /cancel/i }));

    // Unpublish confirmation
    await user.click(screen.getByRole('button', { name: /unpublish/i }));
    const pubDialog = await screen.findByRole('dialog');
    await user.click(within(pubDialog).getByRole('button', { name: /confirm/i }));
    await waitFor(() => expect(updateSpy).toHaveBeenCalledWith(1, { isCustomerVisible: false }));

    // Egg allocation: 5 packs = 60 eggs > 48 eligible in collection #77 -> blocks with error
    await user.click(screen.getByRole('button', { name: /^allocate stock$/i }));
    const allocDialog = await screen.findByRole('dialog');
    await user.clear(within(allocDialog).getByLabelText(/quantity/i));
    await user.type(within(allocDialog).getByLabelText(/quantity/i), '5');
    await user.selectOptions(within(allocDialog).getByLabelText(/collection 1/i), '77');
    await user.clear(within(allocDialog).getByLabelText(/^eggs$/i));
    await user.type(within(allocDialog).getByLabelText(/^eggs$/i), '60');
    await user.type(within(allocDialog).getByLabelText(/reason/i), 'Pack eggs');
    await user.click(within(allocDialog).getByRole('button', { name: /allocate stock/i }));
    expect(await within(allocDialog).findByRole('alert')).toHaveTextContent(/48 total eligible eggs/i);
    expect(allocSpy).not.toHaveBeenCalled();

    // Valid 4 packs = 48 eggs -> succeeds
    await user.clear(within(allocDialog).getByLabelText(/quantity/i));
    await user.type(within(allocDialog).getByLabelText(/quantity/i), '4');
    await user.clear(within(allocDialog).getByLabelText(/^eggs$/i));
    await user.type(within(allocDialog).getByLabelText(/^eggs$/i), '48');
    await user.click(within(allocDialog).getByRole('button', { name: /allocate stock/i }));
    await waitFor(() => expect(allocSpy).toHaveBeenCalledTimes(1));

    // Movement history tab & reversal
    await user.click(screen.getByRole('tab', { name: /movement history/i }));
    expect((await screen.findAllByText(/morning grading/i)).length).toBeGreaterThan(0);
    await user.click(screen.getAllByRole('button', { name: /reverse/i })[0]!);
    const revDialog = await screen.findByRole('dialog');
    await user.type(within(revDialog).getByLabelText(/reversal reason/i), 'Wrong SKU');
    await user.click(within(revDialog).getByRole('checkbox'));
    await user.click(within(revDialog).getByRole('button', { name: /confirm reversal/i }));
    await waitFor(() => expect(reverseSpy).toHaveBeenCalledTimes(1));
  });

  it('supports stock adjustment for non-EGGS products', async () => {
    vi.spyOn(productsService, 'get').mockResolvedValue(sampleManureProduct);
    const adjSpy = vi.spyOn(productsService, 'adjust').mockResolvedValue({
      movement: { ...sampleMovement, id: 201, productId: 2, movementType: 'ADJUSTMENT', quantityDeltaUnits: 2, balanceAfterUnits: 5 },
      deduplicated: false,
    });

    const user = userEvent.setup();
    renderWithRoutes('/products/2', 'MANAGER');
    expect(await screen.findByText('Organic Manure 50kg')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /adjust stock/i }));
    const adjDialog = await screen.findByRole('dialog');
    await user.clear(within(adjDialog).getByLabelText(/quantity/i));
    await user.type(within(adjDialog).getByLabelText(/quantity/i), '2');
    await user.type(within(adjDialog).getByLabelText(/reason/i), 'Store recount');
    await user.click(within(adjDialog).getByRole('checkbox'));
    await user.click(within(adjDialog).getByRole('button', { name: /confirm adjustment/i }));
    await waitFor(() => expect(adjSpy).toHaveBeenCalledTimes(1));
  });
});
