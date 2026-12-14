import { useQuery } from '@tanstack/react-query';
import {
  formatKsh,
  PRODUCT_AVAILABILITY_STATUSES,
  PRODUCT_CATEGORIES,
  type ProductAvailabilityStatus,
  type ProductCategory,
  type ProductItem,
} from '@ziwani/shared';
import { Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Button,
  DataTable,
  EmptyState,
  PageHeader,
  Panel,
  SelectField,
  StatusDot,
  TextField,
  type Column,
} from '../components';
import { useAuth } from '../features/auth/AuthContext';
import { CreateProductModal } from '../features/products/CreateProductModal';
import { EditProductModal } from '../features/products/EditProductModal';
import {
  PRODUCT_AVAILABILITY_LABEL,
  PRODUCT_AVAILABILITY_TONE,
  PRODUCT_CATEGORY_LABEL,
} from '../features/products/productLabels';
import { ReconciliationModal } from '../features/products/ReconciliationModal';
import { formatNumber } from '../lib/format';
import { productsService } from '../services/products';

const CATEGORY_OPTIONS = [
  { value: '', label: 'All categories' },
  ...PRODUCT_CATEGORIES.map((c) => ({ value: c, label: PRODUCT_CATEGORY_LABEL[c] })),
];

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'true', label: 'Active' },
  { value: 'false', label: 'Inactive' },
];

const AVAILABILITY_OPTIONS = [
  { value: '', label: 'All availability' },
  ...PRODUCT_AVAILABILITY_STATUSES.map((s) => ({ value: s, label: PRODUCT_AVAILABILITY_LABEL[s] })),
];

export function ProductsPage() {
  const { user } = useAuth();
  const canManage = user?.role === 'ADMIN' || user?.role === 'MANAGER';
  const isAdmin = user?.role === 'ADMIN';

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<ProductCategory | ''>('');
  const [activeFilter, setActiveFilter] = useState<'' | 'true' | 'false'>('');
  const [availabilityFilter, setAvailabilityFilter] = useState<ProductAvailabilityStatus | ''>('');

  const [createOpen, setCreateOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductItem | null>(null);
  const [reconcileOpen, setReconcileOpen] = useState(false);

  const summaryQuery = useQuery({
    queryKey: ['products-summary'],
    queryFn: productsService.summary,
  });

  const productsQuery = useQuery({
    queryKey: ['products', search, category, activeFilter],
    queryFn: () =>
      productsService.list({
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(category ? { category } : {}),
        ...(activeFilter ? { isActive: activeFilter === 'true' } : {}),
      }),
  });

  const filteredProducts = useMemo(() => {
    const list = productsQuery.data ?? [];
    if (!availabilityFilter) return list;
    return list.filter((p) => p.availabilityStatus === availabilityFilter);
  }, [productsQuery.data, availabilityFilter]);

  const summary = summaryQuery.data;

  function handleRefresh() {
    void summaryQuery.refetch();
    void productsQuery.refetch();
  }

  const columns: Column<ProductItem>[] = [
    {
      key: 'name',
      header: 'Product',
      primary: true,
      render: (p) => (
        <div className="min-w-0">
          <Link to={`/products/${p.id}`} className="font-semibold text-pine hover:underline">
            {p.name}
          </Link>
          <p className="text-label-sm text-ink-muted">{p.sku}</p>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Category',
      render: (p) => PRODUCT_CATEGORY_LABEL[p.category],
    },
    {
      key: 'saleUnit',
      header: 'Sale unit',
      render: (p) => p.saleUnitLabel,
    },
    {
      key: 'price',
      header: 'Unit price',
      align: 'right',
      render: (p) => <span className="font-medium tabular-nums">{formatKsh(p.unitPriceMinor)}</span>,
    },
    {
      key: 'availability',
      header: 'Availability',
      render: (p) => (
        <div className="flex flex-col gap-0.5">
          <StatusDot
            tone={PRODUCT_AVAILABILITY_TONE[p.availabilityStatus]}
            label={`${PRODUCT_AVAILABILITY_LABEL[p.availabilityStatus]} (${formatNumber(p.availableUnits)})`}
          />
        </div>
      ),
    },
    {
      key: 'active',
      header: 'Status',
      render: (p) => <StatusDot tone={p.isActive ? 'green' : 'grey'} label={p.isActive ? 'Active' : 'Inactive'} />,
    },
    {
      key: 'visibility',
      header: 'Customer catalogue',
      render: (p) =>
        p.isActive && p.isCustomerVisible ? (
          <StatusDot tone="green" label="Published" />
        ) : p.isCustomerVisible ? (
          <StatusDot tone="amber" label="Hidden (inactive)" />
        ) : (
          <StatusDot tone="grey" label="Internal only" />
        ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (p) => (
        <div className="flex flex-wrap justify-end gap-xs">
          <Link
            to={`/products/${p.id}`}
            className="inline-flex min-h-[36px] items-center rounded-control border border-border-strong bg-white px-sm text-label-md font-medium text-ink hover:bg-surface-subtle"
          >
            View
          </Link>
          {canManage ? (
            <Button variant="secondary" onClick={() => setEditingProduct(p)}>
              Edit
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-lg">
      <PageHeader
        title="Products"
        description="Manage farm products, pricing and available stock."
        actions={
          <>
            <Button variant="secondary" onClick={handleRefresh} disabled={productsQuery.isFetching || summaryQuery.isFetching}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Refresh
            </Button>
            {isAdmin ? (
              <Button variant="secondary" onClick={() => setReconcileOpen(true)}>
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                Reconcile stock
              </Button>
            ) : null}
            {canManage ? (
              <Button onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Create product
              </Button>
            ) : null}
          </>
        }
      />

      {!canManage ? (
        <div className="rounded-control border border-border bg-surface-subtle px-md py-sm text-body-md text-ink-muted">
          Read-only view: product creation, editing, and stock ledger changes are restricted to administrators and managers.
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-md sm:grid-cols-3 lg:grid-cols-5">
        <Panel className="p-md">
          <p className="text-label-sm text-ink-muted">Total products</p>
          <p className="mt-xs text-section-title font-semibold tabular-nums text-ink">
            {summary ? formatNumber(summary.totalProducts) : '—'}
          </p>
        </Panel>
        <Panel className="p-md">
          <p className="text-label-sm text-ink-muted">Active products</p>
          <p className="mt-xs text-section-title font-semibold tabular-nums text-ink">
            {summary ? formatNumber(summary.activeProducts) : '—'}
          </p>
        </Panel>
        <Panel className="p-md">
          <p className="text-label-sm text-ink-muted">Customer-visible</p>
          <p className="mt-xs text-section-title font-semibold tabular-nums text-ink">
            {summary ? formatNumber(summary.customerVisibleProducts) : '—'}
          </p>
        </Panel>
        <Panel className="p-md">
          <p className="text-label-sm text-ink-muted">Low-stock</p>
          <p className="mt-xs text-section-title font-semibold tabular-nums text-grain-amber">
            {summary ? formatNumber(summary.lowStockCount) : '—'}
          </p>
        </Panel>
        <Panel className="p-md">
          <p className="text-label-sm text-ink-muted">Out-of-stock</p>
          <p className="mt-xs text-section-title font-semibold tabular-nums text-ink">
            {summary ? formatNumber(summary.outOfStockCount) : '—'}
          </p>
        </Panel>
      </div>

      <Panel className="p-lg">
        <div className="mb-lg grid grid-cols-1 gap-md sm:grid-cols-2 lg:grid-cols-4">
          <TextField
            label="Search products"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name or SKU"
          />
          <SelectField
            label="Category"
            value={category}
            onChange={(e) => setCategory(e.target.value as ProductCategory | '')}
            options={CATEGORY_OPTIONS}
          />
          <SelectField
            label="Active status"
            value={activeFilter}
            onChange={(e) => setActiveFilter(e.target.value as '' | 'true' | 'false')}
            options={STATUS_OPTIONS}
          />
          <SelectField
            label="Availability"
            value={availabilityFilter}
            onChange={(e) => setAvailabilityFilter(e.target.value as ProductAvailabilityStatus | '')}
            options={AVAILABILITY_OPTIONS}
          />
        </div>

        {productsQuery.isLoading ? (
          <p className="py-xl text-center text-body-md text-ink-muted" role="status">
            Loading products...
          </p>
        ) : productsQuery.isError ? (
          <div className="flex flex-col items-center gap-md py-xl text-center">
            <p className="text-body-md text-brick-text" role="alert">
              Could not load products. Please try again.
            </p>
            <Button variant="secondary" onClick={handleRefresh}>
              Retry
            </Button>
          </div>
        ) : (
          <DataTable
            columns={columns}
            rows={filteredProducts}
            rowKey={(p) => p.id}
            caption="Farm products directory"
            empty={
              <EmptyState
                title="No products found"
                description={
                  search || category || activeFilter || availabilityFilter
                    ? 'No products match the selected filters.'
                    : 'No farm products have been registered yet.'
                }
                action={
                  canManage ? (
                    <Button onClick={() => setCreateOpen(true)}>Create product</Button>
                  ) : undefined
                }
              />
            }
          />
        )}
      </Panel>

      {canManage ? (
        <>
          <CreateProductModal open={createOpen} onClose={() => setCreateOpen(false)} />
          <EditProductModal
            product={editingProduct}
            open={Boolean(editingProduct)}
            onClose={() => setEditingProduct(null)}
          />
        </>
      ) : null}

      {isAdmin ? <ReconciliationModal open={reconcileOpen} onClose={() => setReconcileOpen(false)} /> : null}
    </div>
  );
}
