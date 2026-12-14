import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatKsh } from '@ziwani/shared';
import { ArrowLeft, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, EmptyState, Panel, StatusDot, useToast } from '../components';
import { CatalogueImage } from '../features/catalogue/CatalogueImage';
import { QuantityStepper } from '../features/catalogue/QuantityStepper';
import { cartService, mapCartError } from '../services/cart';

export function CartPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [actionError, setActionError] = useState<string | null>(null);

  const cartQuery = useQuery({
    queryKey: ['customer-cart'],
    queryFn: cartService.get,
  });

  const updateMutation = useMutation({
    mutationFn: ({ productId, quantityUnits }: { productId: number; quantityUnits: number }) =>
      cartService.upsertItem(productId, quantityUnits),
    onSuccess: (cart) => {
      setActionError(null);
      queryClient.setQueryData(['customer-cart'], cart);
    },
    onError: (err) => {
      const msg = mapCartError(err);
      setActionError(msg);
      toast.show(msg, 'error');
    },
  });

  const removeMutation = useMutation({
    mutationFn: (productId: number) => cartService.removeItem(productId),
    onSuccess: (cart) => {
      setActionError(null);
      queryClient.setQueryData(['customer-cart'], cart);
      toast.show('Item removed from cart');
    },
    onError: (err) => {
      const msg = mapCartError(err);
      setActionError(msg);
      toast.show(msg, 'error');
    },
  });

  if (cartQuery.isLoading) {
    return (
      <Panel className="p-xl">
        <p className="text-center text-body-md text-ink-muted" role="status">
          Loading your cart...
        </p>
      </Panel>
    );
  }

  if (cartQuery.isError || !cartQuery.data) {
    return (
      <Panel className="p-xl">
        <div className="flex flex-col items-center gap-md text-center">
          <p className="text-body-md text-brick-text" role="alert">
            Could not load your cart. Please try again.
          </p>
          <Button variant="secondary" onClick={() => void cartQuery.refetch()}>
            Retry
          </Button>
        </div>
      </Panel>
    );
  }

  const cart = cartQuery.data;

  return (
    <div className="flex flex-col gap-lg">
      <div className="flex flex-wrap items-center justify-between gap-sm border-b border-border pb-md">
        <div>
          <h1 className="text-page-title font-bold text-pine">Your Cart</h1>
          <p className="mt-xs text-body-md text-ink-muted">
            Review your items and quantities before placing your order.
          </p>
        </div>
        <Link
          to="/home/products"
          className="inline-flex min-h-[44px] items-center gap-xs rounded-control border border-border bg-white px-4 py-2 text-label-md font-semibold text-ink transition-colors hover:bg-surface-subtle"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Continue shopping
        </Link>
      </div>

      {actionError ? (
        <p role="alert" className="rounded-control border border-brick bg-brick-tint px-md py-sm text-body-md text-brick-text">
          {actionError}
        </p>
      ) : null}

      {cart.items.length === 0 ? (
        <Panel>
          <EmptyState
            title="Your cart is empty"
            description="Browse our farm products to add items to your cart."
            action={
              <Link
                to="/home/products"
                className="inline-flex min-h-[44px] items-center justify-center rounded-control bg-pine px-4 py-2 text-label-md font-semibold text-white hover:bg-pine-hover"
              >
                Browse products
              </Link>
            }
          />
        </Panel>
      ) : (
        <div className="grid grid-cols-1 gap-lg lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
          <Panel flush>
            <ul className="divide-y divide-border">
              {cart.items.map((item) => {
                const available = item.availabilityStatus !== 'OUT_OF_STOCK';
                return (
                  <li key={item.id} className="flex flex-col gap-md p-lg sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-start gap-md">
                      <div className="w-20 shrink-0 overflow-hidden rounded-control border border-border">
                        <CatalogueImage src={null} alt={item.name} className="border-0" />
                      </div>
                      <div className="min-w-0">
                        <Link to={`/home/products/${item.productId}`} className="text-section-title font-semibold text-ink hover:text-pine hover:underline">
                          {item.name}
                        </Link>
                        <p className="mt-xs text-body-sm tabular-nums text-ink-muted">
                          {formatKsh(item.unitPriceMinor)} per {item.saleUnitLabel}
                        </p>
                        <div className="mt-xs">
                          <StatusDot
                            tone={available ? 'green' : 'grey'}
                            label={available ? 'Available' : 'Out of stock'}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-md sm:justify-end">
                      <QuantityStepper
                        value={item.quantityUnits}
                        disabled={updateMutation.isPending || removeMutation.isPending}
                        label={`Quantity for ${item.name}`}
                        onChange={(qty) =>
                          updateMutation.mutate({ productId: item.productId, quantityUnits: qty })
                        }
                      />

                      <p className="min-w-[96px] text-right text-section-title font-bold tabular-nums text-pine">
                        {formatKsh(item.lineTotalMinor)}
                      </p>

                      <button
                        type="button"
                        disabled={removeMutation.isPending || updateMutation.isPending}
                        onClick={() => removeMutation.mutate(item.productId)}
                        aria-label={`Remove ${item.name}`}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-xs rounded-control border border-border bg-white px-3 text-label-md font-medium text-brick-text hover:bg-brick-tint disabled:opacity-50"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                        <span>Remove</span>
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Panel>

          <Panel title="Order summary" className="p-lg">
            <dl className="flex flex-col gap-sm text-body-md">
              <div className="flex items-center justify-between gap-sm">
                <dt className="text-ink-muted">Items ({cart.itemCount})</dt>
                <dd className="font-semibold tabular-nums text-ink">{formatKsh(cart.subtotalMinor)}</dd>
              </div>
              <div className="flex items-center justify-between gap-sm border-t border-border pt-md">
                <dt className="text-section-title font-semibold text-ink">Cart total</dt>
                <dd className="text-section-title font-bold tabular-nums text-pine">
                  {formatKsh(cart.subtotalMinor)}
                </dd>
              </div>
            </dl>
            <Link
              to="/home/checkout"
              className="mt-lg inline-flex min-h-[44px] w-full items-center justify-center rounded-control bg-pine px-4 py-2 text-label-md font-semibold text-white transition-colors hover:bg-pine-hover"
            >
              Proceed to checkout
            </Link>
          </Panel>
        </div>
      )}
    </div>
  );
}
