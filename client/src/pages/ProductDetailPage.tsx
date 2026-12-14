import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  formatKsh,
  PRODUCT_MOVEMENT_TYPES,
  type ProductAllocationMovementItem,
  type ProductMovementType,
} from '@ziwani/shared';
import { ArrowLeft, Pencil, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Button,
  DataTable,
  EmptyState,
  Modal,
  PageHeader,
  Panel,
  SelectField,
  StatusDot,
  TextField,
  useToast,
  type Column,
} from '../components';
import { useAuth } from '../features/auth/AuthContext';
import { AdjustStockModal } from '../features/products/AdjustStockModal';
import { AllocateStockModal } from '../features/products/AllocateStockModal';
import { EditProductModal } from '../features/products/EditProductModal';
import {
  PRODUCT_AVAILABILITY_LABEL,
  PRODUCT_AVAILABILITY_TONE,
  PRODUCT_BASE_UNIT_LABEL,
  PRODUCT_CATEGORY_LABEL,
  PRODUCT_MOVEMENT_LABEL,
  PRODUCT_MOVEMENT_TONE,
} from '../features/products/productLabels';
import { ReverseMovementModal } from '../features/products/ReverseMovementModal';
import { ApiError } from '../lib/api';
import { formatDate, formatNumber } from '../lib/format';
import { productsService } from '../services/products';

const MOVEMENT_FILTER_OPTIONS = [
  { value: '', label: 'All movement types' },
  ...PRODUCT_MOVEMENT_TYPES.map((t) => ({ value: t, label: PRODUCT_MOVEMENT_LABEL[t] })),
];

export function ProductDetailPage() {
  const { id } = useParams();
  const productId = Number(id);
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const canManage = user?.role === 'ADMIN' || user?.role === 'MANAGER';

  const [tab, setTab] = useState<'overview' | 'movements'>('overview');
  const [editOpen, setEditOpen] = useState(false);
  const [allocMode, setAllocMode] = useState<'ALLOCATE_IN' | 'DEALLOCATE_OUT' | null>(null);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [reversingMovement, setReversingMovement] = useState<ProductAllocationMovementItem | null>(null);
  const [confirmToggle, setConfirmToggle] = useState<'active' | 'visibility' | null>(null);

  const [page, setPage] = useState(1);
  const [movementTypeFilter, setMovementTypeFilter] = useState<ProductMovementType | ''>('');
  const [movementDateFilter, setMovementDateFilter] = useState('');

  const productQuery = useQuery({
    queryKey: ['product', productId],
    queryFn: () => productsService.get(productId),
    enabled: Number.isInteger(productId) && productId > 0,
  });

  const movementsQuery = useQuery({
    queryKey: ['product-movements', productId, page],
    queryFn: () => productsService.listMovements(productId, { page, pageSize: 20 }),
    enabled: Number.isInteger(productId) && productId > 0,
  });

  const toggleMutation = useMutation({
    mutationFn: (patch: { isActive?: boolean; isCustomerVisible?: boolean }) =>
      productsService.update(productId, patch),
    onSuccess: async (updated) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['products'] }),
        qc.invalidateQueries({ queryKey: ['products-summary'] }),
        qc.invalidateQueries({ queryKey: ['product', productId] }),
      ]);
      toast.show(`Updated ${updated.sku}`);
      setConfirmToggle(null);
    },
    onError: (err) => {
      toast.show(err instanceof ApiError ? err.message : 'Could not update product status.', 'error');
      setConfirmToggle(null);
    },
  });

  const filteredMovements = useMemo(() => {
    const rows = movementsQuery.data?.items ?? [];
    return rows.filter((m) => {
      if (movementTypeFilter && m.movementType !== movementTypeFilter) return false;
      if (movementDateFilter && m.movementDate !== movementDateFilter) return false;
      return true;
    });
  }, [movementsQuery.data?.items, movementTypeFilter, movementDateFilter]);

  if (!Number.isInteger(productId) || productId <= 0) {
    return <EmptyState title="Invalid product" description="Check the product link and try again." />;
  }

  if (productQuery.isLoading) {
    return (
      <p className="py-xl text-center text-body-md text-ink-muted" role="status">
        Loading product details...
      </p>
    );
  }

  if (productQuery.isError || !productQuery.data) {
    return (
      <EmptyState
        title="Product not found"
        description={productQuery.error instanceof ApiError ? productQuery.error.message : 'Could not load product.'}
        action={
          <Link to="/products" className="text-label-md font-semibold text-pine hover:underline">
            Back to products
          </Link>
        }
      />
    );
  }

  const product = productQuery.data;
  const totalMovements = movementsQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalMovements / 20));

  const movementColumns: Column<ProductAllocationMovementItem>[] = [
    {
      key: 'date',
      header: 'Date',
      primary: true,
      render: (m) => (
        <div>
          <span className="font-medium text-ink">{formatDate(m.movementDate)}</span>
          <p className="text-label-sm text-ink-muted">#{m.id}</p>
        </div>
      ),
    },
    {
      key: 'type',
      header: 'Movement',
      render: (m) => (
        <div className="flex flex-col gap-0.5">
          <StatusDot tone={PRODUCT_MOVEMENT_TONE[m.movementType]} label={PRODUCT_MOVEMENT_LABEL[m.movementType]} />
          {m.reversedMovementId ? (
            <span className="text-label-sm text-ink-muted">Reverses #{m.reversedMovementId}</span>
          ) : m.isReversed ? (
            <span className="text-label-sm text-brick-text">Reversed</span>
          ) : null}
        </div>
      ),
    },
    {
      key: 'delta',
      header: 'Change',
      align: 'right',
      render: (m) => (
        <span className="font-semibold tabular-nums">
          {m.quantityDeltaUnits > 0 ? `+${formatNumber(m.quantityDeltaUnits)}` : formatNumber(m.quantityDeltaUnits)}
        </span>
      ),
    },
    {
      key: 'balances',
      header: 'Before → After',
      align: 'right',
      render: (m) => (
        <span className="tabular-nums text-ink-muted">
          {formatNumber(m.balanceBeforeUnits)} → <strong className="text-ink">{formatNumber(m.balanceAfterUnits)}</strong>
        </span>
      ),
    },
    {
      key: 'sources',
      header: 'Traceability',
      render: (m) => (
        <div className="text-body-sm text-ink-muted">
          {m.sourceFlockReference ? <p>Flock: {m.sourceFlockReference}</p> : null}
          {m.eggAllocations.length > 0 ? (
            <p>
              Eggs:{' '}
              {m.eggAllocations
                .map((a) => `#${a.eggCollectionId} (${a.allocatedEggs > 0 ? `+${a.allocatedEggs}` : a.allocatedEggs})`)
                .join(', ')}
            </p>
          ) : null}
          {!m.sourceFlockReference && m.eggAllocations.length === 0 ? '—' : null}
        </div>
      ),
    },
    {
      key: 'reason',
      header: 'Reason & actor',
      render: (m) => (
        <div className="text-body-sm">
          <p className="text-ink">{m.reason ?? '—'}</p>
          <p className="text-label-sm text-ink-muted">{m.recordedByName}</p>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (m) =>
        canManage && m.movementType !== 'REVERSAL' && !m.isReversed ? (
          <Button variant="secondary" onClick={() => setReversingMovement(m)}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reverse
          </Button>
        ) : (
          <span className="text-label-sm text-ink-subtle">—</span>
        ),
    },
  ];

  return (
    <div className="flex flex-col gap-lg">
      <div>
        <Link to="/products" className="inline-flex items-center gap-xs text-label-md font-medium text-pine hover:underline">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to products
        </Link>
      </div>

      <PageHeader
        title={product.name}
        description={`${product.sku} · ${PRODUCT_CATEGORY_LABEL[product.category]} · ${formatKsh(product.unitPriceMinor)} per ${product.saleUnitLabel}`}
        actions={
          canManage ? (
            <>
              <Button variant="secondary" onClick={() => setEditOpen(true)}>
                <Pencil className="h-4 w-4" aria-hidden="true" />
                Edit details
              </Button>
              <Button variant="secondary" onClick={() => setConfirmToggle('active')}>
                {product.isActive ? 'Deactivate' : 'Activate'}
              </Button>
              <Button variant="secondary" onClick={() => setConfirmToggle('visibility')}>
                {product.isCustomerVisible ? 'Unpublish' : 'Publish'}
              </Button>
            </>
          ) : null
        }
      />

      <div className="flex flex-wrap gap-sm border-b border-border pb-sm" role="tablist" aria-label="Product sections">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'overview'}
          onClick={() => setTab('overview')}
          className={`rounded-control px-md py-sm text-label-md font-semibold ${
            tab === 'overview' ? 'bg-pine text-white' : 'text-ink-muted hover:bg-surface-subtle'
          }`}
        >
          Overview &amp; Stock
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'movements'}
          onClick={() => setTab('movements')}
          className={`rounded-control px-md py-sm text-label-md font-semibold ${
            tab === 'movements' ? 'bg-pine text-white' : 'text-ink-muted hover:bg-surface-subtle'
          }`}
        >
          Movement history ({formatNumber(totalMovements)})
        </button>
      </div>

      {tab === 'overview' ? (
        <div className="grid grid-cols-1 gap-lg lg:grid-cols-3">
          <Panel className="p-lg lg:col-span-2">
            <h2 className="text-section-title text-ink">Product configuration</h2>
            <dl className="mt-md grid grid-cols-1 gap-md sm:grid-cols-2">
              <div>
                <dt className="text-label-sm text-ink-muted">SKU</dt>
                <dd className="text-body-md font-medium text-ink">{product.sku}</dd>
              </div>
              <div>
                <dt className="text-label-sm text-ink-muted">Category</dt>
                <dd className="text-body-md text-ink">{PRODUCT_CATEGORY_LABEL[product.category]}</dd>
              </div>
              <div>
                <dt className="text-label-sm text-ink-muted">Selling price</dt>
                <dd className="text-body-md font-semibold text-ink">{formatKsh(product.unitPriceMinor)}</dd>
              </div>
              <div>
                <dt className="text-label-sm text-ink-muted">Sale unit &amp; conversion</dt>
                <dd className="text-body-md text-ink">
                  {product.saleUnitLabel} ({formatNumber(product.baseUnitsPerSaleUnit)}{' '}
                  {PRODUCT_BASE_UNIT_LABEL[product.baseUnitType].toLowerCase()})
                  {product.eggPackagingCode ? ` · ${product.eggPackagingCode}` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-label-sm text-ink-muted">Operational status (Active)</dt>
                <dd className="mt-xs">
                  <StatusDot tone={product.isActive ? 'green' : 'grey'} label={product.isActive ? 'Active internally' : 'Inactive'} />
                </dd>
              </div>
              <div>
                <dt className="text-label-sm text-ink-muted">Customer catalogue visibility</dt>
                <dd className="mt-xs">
                  <StatusDot
                    tone={product.isActive && product.isCustomerVisible ? 'green' : product.isCustomerVisible ? 'amber' : 'grey'}
                    label={
                      product.isActive && product.isCustomerVisible
                        ? 'Published to customers'
                        : product.isCustomerVisible
                          ? 'Visible flag on, hidden while inactive'
                          : 'Internal only'
                    }
                  />
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-label-sm text-ink-muted">Description</dt>
                <dd className="text-body-md text-ink">{product.description ?? 'No description provided.'}</dd>
              </div>
            </dl>
            <p className="mt-lg rounded-control border border-border bg-surface-subtle p-md text-body-sm text-ink-muted">
              Active controls whether stock can be allocated internally. Customer visible publishes the product to the customer catalogue only when Active is also enabled.
            </p>
          </Panel>

          <Panel className="flex flex-col gap-md p-lg">
            <h2 className="text-section-title text-ink">Saleable stock</h2>
            <div>
              <p className="text-label-sm text-ink-muted">Current balance</p>
              <p className="mt-xs text-page-title font-semibold tabular-nums text-ink">
                {formatNumber(product.availableUnits)} <span className="text-body-md font-normal text-ink-muted">{product.saleUnitLabel}(s)</span>
              </p>
              <div className="mt-xs">
                <StatusDot
                  tone={PRODUCT_AVAILABILITY_TONE[product.availabilityStatus]}
                  label={PRODUCT_AVAILABILITY_LABEL[product.availabilityStatus]}
                />
              </div>
              <p className="mt-xs text-label-sm text-ink-muted">
                Low-stock threshold: {product.lowStockThresholdUnits !== null ? `${formatNumber(product.lowStockThresholdUnits)} unit(s)` : 'Not set'}
              </p>
            </div>

            {canManage ? (
              <div className="flex flex-col gap-sm border-t border-border pt-md">
                <Button onClick={() => setAllocMode('ALLOCATE_IN')} disabled={!product.isActive}>
                  Allocate stock
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => setAllocMode('DEALLOCATE_OUT')}
                  disabled={!product.isActive || product.availableUnits === 0}
                >
                  Deallocate stock
                </Button>
                {product.category !== 'EGGS' ? (
                  <Button variant="secondary" onClick={() => setAdjustOpen(true)} disabled={!product.isActive}>
                    Adjust stock
                  </Button>
                ) : (
                  <p className="text-label-sm text-ink-muted">
                    Egg stock changes require source egg collection traceability (Allocate, Deallocate, or Reverse).
                  </p>
                )}
              </div>
            ) : null}
          </Panel>
        </div>
      ) : (
        <Panel className="p-lg">
          <div className="mb-lg grid grid-cols-1 gap-md sm:grid-cols-2">
            <SelectField
              label="Movement type"
              value={movementTypeFilter}
              onChange={(e) => setMovementTypeFilter(e.target.value as ProductMovementType | '')}
              options={MOVEMENT_FILTER_OPTIONS}
            />
            <TextField
              label="Movement date"
              type="date"
              value={movementDateFilter}
              onChange={(e) => setMovementDateFilter(e.target.value)}
            />
          </div>

          {movementsQuery.isLoading ? (
            <p className="py-xl text-center text-body-md text-ink-muted" role="status">
              Loading movement history...
            </p>
          ) : movementsQuery.isError ? (
            <div className="py-xl text-center">
              <p className="text-body-md text-brick-text" role="alert">
                Could not load movement history.
              </p>
            </div>
          ) : (
            <>
              <DataTable
                columns={movementColumns}
                rows={filteredMovements}
                rowKey={(m) => m.id}
                caption="Immutable product stock ledger"
                empty={<EmptyState title="No movements found" description="No stock movements have been recorded for this product yet." />}
              />
              {totalPages > 1 ? (
                <div className="mt-md flex items-center justify-between border-t border-border pt-md">
                  <span className="text-body-sm text-ink-muted">
                    Page {page} of {totalPages}
                  </span>
                  <div className="flex gap-sm">
                    <Button variant="secondary" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}>
                      Previous
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      disabled={page >= totalPages}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </Panel>
      )}

      {canManage ? (
        <>
          <EditProductModal product={product} open={editOpen} onClose={() => setEditOpen(false)} />
          {allocMode ? (
            <AllocateStockModal product={product} mode={allocMode} open={Boolean(allocMode)} onClose={() => setAllocMode(null)} />
          ) : null}
          <AdjustStockModal product={product} open={adjustOpen} onClose={() => setAdjustOpen(false)} />
          <ReverseMovementModal
            movement={reversingMovement}
            open={Boolean(reversingMovement)}
            onClose={() => setReversingMovement(null)}
          />
          <Modal
            open={Boolean(confirmToggle)}
            onClose={() => setConfirmToggle(null)}
            title={
              confirmToggle === 'active'
                ? product.isActive
                  ? `Deactivate ${product.sku}?`
                  : `Activate ${product.sku}?`
                : product.isCustomerVisible
                  ? `Unpublish ${product.sku}?`
                  : `Publish ${product.sku} to customer catalogue?`
            }
            description={
              confirmToggle === 'active'
                ? product.isActive
                  ? 'Deactivating blocks new stock allocations and hides the product from the customer catalogue.'
                  : 'Activating allows operational stock allocations.'
                : product.isCustomerVisible
                  ? 'Customers will no longer see this product in the catalogue.'
                  : product.isActive
                    ? 'Customers will see this product and its availability badge in the catalogue.'
                    : 'This sets Customer Visible to true, though it remains hidden until Active is also enabled.'
            }
            footer={
              <>
                <Button variant="secondary" onClick={() => setConfirmToggle(null)} disabled={toggleMutation.isPending}>
                  Cancel
                </Button>
                <Button
                  disabled={toggleMutation.isPending}
                  onClick={() => {
                    if (confirmToggle === 'active') {
                      toggleMutation.mutate({ isActive: !product.isActive });
                    } else if (confirmToggle === 'visibility') {
                      toggleMutation.mutate({ isCustomerVisible: !product.isCustomerVisible });
                    }
                  }}
                >
                  {toggleMutation.isPending ? 'Saving...' : 'Confirm'}
                </Button>
              </>
            }
          >
            <p className="text-body-md text-ink-muted">
              Current state: <strong>{product.isActive ? 'Active' : 'Inactive'}</strong> ·{' '}
              <strong>{product.isCustomerVisible ? 'Customer visible' : 'Internal only'}</strong>
            </p>
          </Modal>
        </>
      ) : null}
    </div>
  );
}
