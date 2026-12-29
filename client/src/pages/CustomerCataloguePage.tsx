import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  formatKsh,
  PRODUCT_CATEGORIES,
  type CustomerCatalogueItem,
  type ProductCategory,
} from '@ziwani/shared';
import { Search, ShoppingCart } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, EmptyState, Panel, StatusDot, useToast } from '../components';
import { CatalogueImage } from '../features/catalogue/CatalogueImage';
import { QuantityStepper } from '../features/catalogue/QuantityStepper';
import { PRODUCT_CATEGORY_LABEL } from '../features/products/productLabels';
import { cartService, mapCartError } from '../services/cart';
import { catalogueService } from '../services/catalogue';

const CATEGORY_CHIPS: { value: ProductCategory | ''; label: string }[] = [
  { value: '', label: 'All' },
  ...PRODUCT_CATEGORIES.map((c) => ({ value: c, label: PRODUCT_CATEGORY_LABEL[c] })),
];

export function CustomerCataloguePage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const urlSearch = searchParams.get('search') ?? '';
  const [search, setSearch] = useState(urlSearch);

  useEffect(() => {
    setSearch(urlSearch);
  }, [urlSearch]);
  const [category, setCategory] = useState<ProductCategory | ''>('');
  const [quantities, setQuantities] = useState<Record<number, number>>({});
  const [cartError, setCartError] = useState<string | null>(null);
  const [addingId, setAddingId] = useState<number | null>(null);

  const catalogueQuery = useQuery({
    queryKey: ['customer-catalogue', search, category],
    queryFn: () =>
      catalogueService.list({
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(category ? { category } : {}),
      }),
  });

  const addMutation = useMutation({
    mutationFn: ({ productId, quantityUnits }: { productId: number; quantityUnits: number }) =>
      cartService.upsertItem(productId, quantityUnits),
    onMutate: ({ productId }) => {
      setAddingId(productId);
      setCartError(null);
    },
    onSuccess: (cart) => {
      queryClient.setQueryData(['customer-cart'], cart);
      toast.show('Added to cart');
    },
    onError: (err) => {
      const msg = mapCartError(err);
      setCartError(msg);
      toast.show(msg, 'error');
    },
    onSettled: () => setAddingId(null),
  });

  const items = useMemo(() => {
    const raw = catalogueQuery.data ?? [];
    return [...raw].sort((a, b) => a.name.localeCompare(b.name));
  }, [catalogueQuery.data]);

  const showSearch = items.length > 12 || search.trim().length > 0;
  const hasFilters = Boolean(search.trim() || category);

  function clearFilters() {
    setSearch('');
    setCategory('');
  }

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    void catalogueQuery.refetch();
  }

  function getQty(item: CustomerCatalogueItem): number {
    return quantities[item.id] ?? 1;
  }

  return (
    <div className="flex flex-col gap-lg">
      <div className="flex flex-wrap items-end justify-between gap-md border-b border-border pb-md">
        <div>
          <h1 className="text-page-title font-bold text-pine">Products</h1>
          <p className="mt-xs text-body-md text-ink-muted">
            Quality poultry products from Ziwani Poultry Farm.
          </p>
        </div>
        <Link
          to="/home/cart"
          className="inline-flex min-h-[44px] shrink-0 items-center gap-xs rounded-control border border-border bg-white px-4 py-2 text-label-md font-semibold text-ink transition-colors hover:bg-surface-subtle"
        >
          <ShoppingCart className="h-4 w-4 text-pine" aria-hidden="true" />
          <span>View cart</span>
        </Link>
      </div>

      {/* Category chips + conditional search (only when > 12 products or search active) */}
      <div className="flex flex-col gap-md">
        {showSearch ? (
          <form onSubmit={handleSearchSubmit} className="flex max-w-md items-stretch gap-xs">
            <div className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle"
                aria-hidden="true"
              />
              <input
                id="catalogue-search"
                type="search"
                aria-label="Search products"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search products"
                className="min-h-[44px] w-full rounded-control border border-border bg-white pl-9 pr-3 text-body-md text-ink placeholder:text-ink-subtle focus:border-pine focus:outline-none focus:ring-2 focus:ring-pine/20"
              />
            </div>
            <button
              type="submit"
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-control bg-pine px-4 text-label-md font-semibold text-white transition-colors hover:bg-pine-hover"
            >
              Search
            </button>
          </form>
        ) : null}

        <div className="flex flex-wrap items-center gap-sm" role="group" aria-label="Product categories">
          {CATEGORY_CHIPS.map((chip) => {
            const selected = category === chip.value;
            return (
              <button
                key={chip.value || 'ALL'}
                type="button"
                aria-pressed={selected}
                onClick={() => setCategory(chip.value)}
                className={`inline-flex min-h-[44px] items-center rounded-control border px-4 py-2 text-label-md font-semibold transition-colors ${
                  selected
                    ? 'border-pine bg-pine text-white'
                    : 'border-border bg-white text-ink hover:bg-surface-subtle'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
          {hasFilters ? (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex min-h-[44px] items-center px-3 text-label-md font-semibold text-pine hover:underline"
            >
              Clear filters
            </button>
          ) : null}
        </div>
      </div>

      {cartError ? (
        <p role="alert" className="rounded-control border border-brick bg-brick-tint px-md py-sm text-body-md text-brick-text">
          {cartError}
        </p>
      ) : null}

      {catalogueQuery.isLoading ? (
        <Panel className="p-xl">
          <p className="text-center text-body-md text-ink-muted" role="status">
            Loading available farm products...
          </p>
        </Panel>
      ) : catalogueQuery.isError ? (
        <Panel className="p-xl">
          <div className="flex flex-col items-center gap-md text-center">
            <p className="text-body-md text-brick-text" role="alert">
              Could not load the product catalogue. Please try again.
            </p>
            <Button variant="secondary" onClick={() => void catalogueQuery.refetch()}>
              Retry
            </Button>
          </div>
        </Panel>
      ) : items.length === 0 ? (
        <Panel>
          <EmptyState
            title={hasFilters ? 'No matching products' : 'No products available yet'}
            description={
              hasFilters
                ? 'No products match your search or selected category.'
                : 'No active farm products are currently published in the customer catalogue.'
            }
            action={
              hasFilters ? (
                <Button variant="secondary" onClick={clearFilters}>
                  Clear filters
                </Button>
              ) : (
                <Link to="/home" className="text-label-md font-semibold text-pine underline">
                  Back to Home
                </Link>
              )
            }
          />
        </Panel>
      ) : (
        <div className="grid grid-cols-1 gap-lg md:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => {
            const isAvailable = item.availabilityStatus !== 'OUT_OF_STOCK';
            const qty = getQty(item);
            const isAddingThis = addingId === item.id && addMutation.isPending;

            return (
              <article
                key={item.id}
                className="flex flex-col overflow-hidden rounded-card border border-border bg-white transition-colors hover:border-pine/40"
              >
                <CatalogueImage
                  src={item.imageUrl}
                  alt={item.name}
                  className="rounded-none border-0 border-b border-border"
                />

                <div className="flex flex-1 flex-col justify-between p-lg">
                  <div>
                    <div className="flex items-center justify-between gap-sm">
                      <span className="text-label-sm font-medium uppercase tracking-wide text-field">
                        {PRODUCT_CATEGORY_LABEL[item.category]}
                      </span>
                      <StatusDot
                        tone={isAvailable ? 'green' : 'grey'}
                        label={isAvailable ? 'Available' : 'Out of stock'}
                      />
                    </div>

                    <h2 className="mt-xs text-section-title font-semibold text-ink">
                      <Link to={`/home/products/${item.id}`} className="hover:text-pine hover:underline">
                        {item.name}
                      </Link>
                    </h2>

                    {item.description ? (
                      <p className="mt-xs line-clamp-2 text-body-sm text-ink-muted">
                        {item.description}
                      </p>
                    ) : null}
                  </div>

                  <div className="mt-lg flex flex-col gap-md border-t border-border pt-md">
                    <p className="text-body-md font-semibold tabular-nums text-pine">
                      <span className="text-section-title font-bold">{formatKsh(item.unitPriceMinor)}</span>{' '}
                      <span className="text-body-sm font-normal text-ink-muted">per {item.saleUnitLabel}</span>
                    </p>

                    <div className="flex flex-wrap items-center gap-sm">
                      <QuantityStepper
                        value={qty}
                        disabled={!isAvailable || isAddingThis}
                        label={`Quantity for ${item.name}`}
                        onChange={(next) => setQuantities((prev) => ({ ...prev, [item.id]: next }))}
                      />
                      <button
                        type="button"
                        disabled={!isAvailable || isAddingThis}
                        onClick={() => addMutation.mutate({ productId: item.id, quantityUnits: qty })}
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-control bg-pine px-4 py-2 text-label-md font-semibold text-white transition-colors hover:bg-pine-hover disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isAddingThis ? 'Adding...' : 'Add to cart'}
                      </button>
                    </div>

                    <Link
                      to={`/home/products/${item.id}`}
                      className="inline-flex min-h-[44px] w-full items-center justify-center rounded-control border border-border bg-white px-4 py-2 text-label-md font-semibold text-ink transition-colors hover:bg-surface-subtle"
                    >
                      View Product
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
