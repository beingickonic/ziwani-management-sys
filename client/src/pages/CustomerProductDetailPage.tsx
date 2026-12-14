import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatKsh } from '@ziwani/shared';
import { ArrowLeft, ShoppingCart } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button, EmptyState, Panel, StatusDot, useToast } from '../components';
import { CatalogueImage } from '../features/catalogue/CatalogueImage';
import { QuantityStepper } from '../features/catalogue/QuantityStepper';
import { PRODUCT_CATEGORY_LABEL } from '../features/products/productLabels';
import { ApiError } from '../lib/api';
import { cartService, mapCartError } from '../services/cart';
import { catalogueService } from '../services/catalogue';

export function CustomerProductDetailPage() {
  const { id } = useParams();
  const productId = Number(id);
  const queryClient = useQueryClient();
  const toast = useToast();
  const [quantity, setQuantity] = useState(1);
  const [cartError, setCartError] = useState<string | null>(null);

  const itemQuery = useQuery({
    queryKey: ['customer-catalogue-item', productId],
    queryFn: () => catalogueService.get(productId),
    enabled: Number.isInteger(productId) && productId > 0,
  });

  const addMutation = useMutation({
    mutationFn: () => cartService.upsertItem(productId, quantity),
    onSuccess: (cart) => {
      setCartError(null);
      queryClient.setQueryData(['customer-cart'], cart);
      toast.show('Added to cart');
    },
    onError: (err) => {
      const msg = mapCartError(err);
      setCartError(msg);
      toast.show(msg, 'error');
    },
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
  const isAvailable = item.availabilityStatus !== 'OUT_OF_STOCK';

  return (
    <div className="flex flex-col gap-lg">
      <div className="flex flex-wrap items-center justify-between gap-sm border-b border-border pb-md">
        <Link
          to="/home/products"
          className="inline-flex min-h-[44px] items-center gap-xs rounded-control border border-border bg-white px-4 py-2 text-label-md font-semibold text-pine transition-colors hover:bg-surface-subtle"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to catalogue
        </Link>
        <Link
          to="/home/cart"
          className="inline-flex min-h-[44px] items-center gap-xs rounded-control border border-border bg-white px-4 py-2 text-label-md font-semibold text-ink transition-colors hover:bg-surface-subtle"
        >
          <ShoppingCart className="h-4 w-4 text-pine" aria-hidden="true" />
          View cart
        </Link>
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
                tone={isAvailable ? 'green' : 'grey'}
                label={isAvailable ? 'Available' : 'Out of stock'}
              />
            </div>

            <h1 className="text-page-title font-bold text-ink">{item.name}</h1>

            <div className="rounded-control border border-border bg-paper p-md">
              <p className="text-body-md font-semibold tabular-nums text-pine">
                <span className="text-page-title font-bold">{formatKsh(item.unitPriceMinor)}</span>{' '}
                <span className="text-body-md font-normal text-ink-muted">per {item.saleUnitLabel}</span>
              </p>
            </div>

            <div>
              <h2 className="text-label-md font-semibold text-ink">Sale unit</h2>
              <p className="mt-xs text-body-md text-ink">{item.saleUnitLabel}</p>
            </div>

            <div className="border-t border-border pt-md">
              <h2 className="text-label-md font-semibold text-ink">Description</h2>
              <p className="mt-xs text-body-md text-ink-muted">
                {item.description ?? 'No additional product description provided.'}
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-sm border-t border-border pt-md">
            <div className="flex flex-wrap items-center gap-sm">
              <QuantityStepper
                value={quantity}
                disabled={!isAvailable || addMutation.isPending}
                label="Quantity"
                onChange={setQuantity}
              />
              <button
                type="button"
                disabled={!isAvailable || addMutation.isPending}
                onClick={() => addMutation.mutate()}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-control bg-pine px-4 py-2 text-label-md font-semibold text-white transition-colors hover:bg-pine-hover disabled:cursor-not-allowed disabled:opacity-50"
              >
                {addMutation.isPending ? 'Adding...' : 'Add to cart'}
              </button>
            </div>
            {cartError ? (
              <p role="alert" className="rounded-control border border-brick bg-brick-tint px-md py-sm text-body-md text-brick-text">
                {cartError}
              </p>
            ) : null}
          </div>
        </Panel>
      </div>
    </div>
  );
}
