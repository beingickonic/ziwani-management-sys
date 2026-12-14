import { useQuery } from '@tanstack/react-query';
import { formatKsh, type ProductAvailabilityStatus } from '@ziwani/shared';
import { ArrowLeft } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { Button, EmptyState, Panel, StatusDot, type StatusTone } from '../components';
import { CatalogueImage } from '../features/catalogue/CatalogueImage';
import { PRODUCT_CATEGORY_LABEL } from '../features/products/productLabels';
import { ApiError } from '../lib/api';
import { catalogueService } from '../services/catalogue';

const AVAILABILITY_LABEL: Record<ProductAvailabilityStatus, string> = {
  IN_STOCK: 'In Stock',
  LOW_STOCK: 'Low Stock',
  OUT_OF_STOCK: 'Out of Stock',
};

const AVAILABILITY_TONE: Record<ProductAvailabilityStatus, StatusTone> = {
  IN_STOCK: 'green',
  LOW_STOCK: 'amber',
  OUT_OF_STOCK: 'grey',
};

export function CustomerProductDetailPage() {
  const { id } = useParams();
  const productId = Number(id);

  const itemQuery = useQuery({
    queryKey: ['customer-catalogue-item', productId],
    queryFn: () => catalogueService.get(productId),
    enabled: Number.isInteger(productId) && productId > 0,
  });

  if (!Number.isInteger(productId) || productId <= 0) {
    return (
      <Panel>
        <EmptyState
          title="Invalid product"
          description="Check the product link and return to the catalogue."
          action={
            <Link to="/home/products" className="text-label-md font-semibold text-pine underline">
              Back to catalogue
            </Link>
          }
        />
      </Panel>
    );
  }

  if (itemQuery.isLoading) {
    return (
      <Panel className="p-xl">
        <p className="text-center text-body-md text-ink-muted" role="status">
          Loading product details...
        </p>
      </Panel>
    );
  }

  if (itemQuery.isError || !itemQuery.data) {
    const isNotFound = itemQuery.error instanceof ApiError && itemQuery.error.status === 404;
    return (
      <Panel className="p-xl">
        <EmptyState
          title={isNotFound ? 'Product not found' : 'Could not load product'}
          description={
            isNotFound
              ? 'This product is not currently available in the customer catalogue.'
              : 'Please check your connection and try again.'
          }
          action={
            <div className="flex flex-wrap items-center justify-center gap-sm">
              {!isNotFound ? (
                <Button variant="secondary" onClick={() => void itemQuery.refetch()}>
                  Retry
                </Button>
              ) : null}
              <Link to="/home/products" className="text-label-md font-semibold text-pine underline">
                Back to catalogue
              </Link>
            </div>
          }
        />
      </Panel>
    );
  }

  const item = itemQuery.data;

  return (
    <div className="flex flex-col gap-lg">
      <div className="flex flex-wrap items-center justify-between gap-sm border-b border-border pb-md">
        <Link
          to="/home/products"
          className="inline-flex min-h-[40px] items-center gap-xs rounded-control border border-border bg-white px-4 py-2 text-label-md font-semibold text-pine transition-colors hover:bg-surface-subtle"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to catalogue
        </Link>
        <span className="text-label-sm font-medium uppercase tracking-wide text-field">
          {PRODUCT_CATEGORY_LABEL[item.category]}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-lg lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:items-start">
        <div className="overflow-hidden rounded-card border border-border bg-white">
          <CatalogueImage
            src={item.imageUrl}
            alt={item.name}
            className="rounded-none border-0"
          />
        </div>

        <Panel className="flex flex-col justify-between gap-lg p-lg sm:p-xl">
          <div className="flex flex-col gap-md">
            <div className="flex flex-wrap items-center justify-between gap-sm">
              <span className="text-label-md font-medium text-field">
                {PRODUCT_CATEGORY_LABEL[item.category]}
              </span>
              <StatusDot
                tone={AVAILABILITY_TONE[item.availabilityStatus]}
                label={AVAILABILITY_LABEL[item.availabilityStatus]}
              />
            </div>

            <h1 className="text-page-title font-bold text-ink">{item.name}</h1>

            <div className="rounded-control border border-border bg-paper p-md">
              <p className="text-page-title font-bold tabular-nums text-pine">
                {formatKsh(item.unitPriceMinor)}
              </p>
              <p className="mt-xs text-body-md text-ink-muted">per {item.saleUnitLabel}</p>
            </div>

            <dl className="grid grid-cols-1 gap-sm border-t border-border pt-md sm:grid-cols-2">
              <div>
                <dt className="text-label-sm text-ink-muted">SKU</dt>
                <dd className="text-body-md font-medium text-ink">{item.sku}</dd>
              </div>
              <div>
                <dt className="text-label-sm text-ink-muted">Sale unit</dt>
                <dd className="text-body-md font-medium text-ink">{item.saleUnitLabel}</dd>
              </div>
            </dl>

            <div className="border-t border-border pt-md">
              <h2 className="text-label-md font-semibold text-ink">Description</h2>
              <p className="mt-xs text-body-md text-ink-muted">
                {item.description ?? 'No additional product description provided.'}
              </p>
            </div>
          </div>

          <div className="rounded-control border border-border bg-surface-subtle p-md text-body-sm text-ink-muted">
            Online ordering and checkout will be available in a future release. Please contact Ziwani Poultry Farm for direct inquiries.
          </div>
        </Panel>
      </div>
    </div>
  );
}
