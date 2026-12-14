import { useQuery } from '@tanstack/react-query';
import {
  formatKsh,
  PRODUCT_AVAILABILITY_STATUSES,
  PRODUCT_CATEGORIES,
  type ProductAvailabilityStatus,
  type ProductCategory,
} from '@ziwani/shared';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Button,
  EmptyState,
  Panel,
  SelectField,
  StatusDot,
  type StatusTone,
} from '../components';
import { CatalogueImage } from '../features/catalogue/CatalogueImage';
import { PRODUCT_CATEGORY_LABEL } from '../features/products/productLabels';
import { catalogueService } from '../services/catalogue';

type SortOption = 'NAME_ASC' | 'PRICE_ASC' | 'PRICE_DESC';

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

const CATEGORY_OPTIONS: { value: ProductCategory | ''; label: string }[] = [
  { value: '', label: 'All categories' },
  ...PRODUCT_CATEGORIES.map((c) => ({ value: c, label: PRODUCT_CATEGORY_LABEL[c] })),
];

const AVAILABILITY_OPTIONS: { value: ProductAvailabilityStatus | ''; label: string }[] = [
  { value: '', label: 'All availability' },
  ...PRODUCT_AVAILABILITY_STATUSES.map((s) => ({ value: s, label: AVAILABILITY_LABEL[s] })),
];

const SORT_OPTIONS: { value: SortOption; label: string }[] = [
  { value: 'NAME_ASC', label: 'Name (A–Z)' },
  { value: 'PRICE_ASC', label: 'Price: lowest first' },
  { value: 'PRICE_DESC', label: 'Price: highest first' },
];

export function CustomerCataloguePage() {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<ProductCategory | ''>('');
  const [availability, setAvailability] = useState<ProductAvailabilityStatus | ''>('');
  const [sortBy, setSortBy] = useState<SortOption>('NAME_ASC');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const catalogueQuery = useQuery({
    queryKey: ['customer-catalogue', search, category],
    queryFn: () =>
      catalogueService.list({
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(category ? { category } : {}),
      }),
  });

  const filteredItems = useMemo(() => {
    const raw = catalogueQuery.data ?? [];
    const byAvailability = availability ? raw.filter((item) => item.availabilityStatus === availability) : raw;
    return [...byAvailability].sort((a, b) => {
      if (sortBy === 'PRICE_ASC') return a.unitPriceMinor - b.unitPriceMinor || a.name.localeCompare(b.name);
      if (sortBy === 'PRICE_DESC') return b.unitPriceMinor - a.unitPriceMinor || a.name.localeCompare(b.name);
      return a.name.localeCompare(b.name);
    });
  }, [catalogueQuery.data, availability, sortBy]);

  const activeFilterCount = (search.trim() ? 1 : 0) + (category ? 1 : 0) + (availability ? 1 : 0);
  const hasFilters = activeFilterCount > 0;

  function clearFilters() {
    setSearch('');
    setCategory('');
    setAvailability('');
    setSortBy('NAME_ASC');
  }

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    void catalogueQuery.refetch();
  }

  const filterSections = (
    <div className="flex flex-col gap-lg">
      <div>
        <h3 className="text-label-md font-semibold uppercase tracking-wide text-ink-muted">
          Product categories
        </h3>
        <div className="mt-sm flex flex-col gap-xs" role="group" aria-label="Product categories">
          {CATEGORY_OPTIONS.map((opt) => {
            const selected = category === opt.value;
            return (
              <button
                key={opt.value || 'ALL'}
                type="button"
                aria-pressed={selected}
                onClick={() => setCategory(opt.value)}
                className={`flex min-h-[40px] w-full items-center justify-between rounded-control px-3 py-2 text-left text-label-md font-label transition-colors ${
                  selected
                    ? 'bg-pine font-semibold text-white'
                    : 'text-ink hover:bg-surface-subtle'
                }`}
              >
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="border-t border-border pt-md">
        <h3 className="text-label-md font-semibold uppercase tracking-wide text-ink-muted">
          Availability
        </h3>
        <div className="mt-sm flex flex-col gap-xs" role="group" aria-label="Availability">
          {AVAILABILITY_OPTIONS.map((opt) => {
            const selected = availability === opt.value;
            return (
              <button
                key={opt.value || 'ALL_AVAIL'}
                type="button"
                aria-pressed={selected}
                onClick={() => setAvailability(opt.value)}
                className={`flex min-h-[40px] w-full items-center justify-between rounded-control px-3 py-2 text-left text-label-md font-label transition-colors ${
                  selected
                    ? 'bg-pine font-semibold text-white'
                    : 'text-ink hover:bg-surface-subtle'
                }`}
              >
                <span>{opt.label}</span>
                {opt.value && !selected ? (
                  <span
                    className={`h-2 w-2 rounded-full ${
                      opt.value === 'IN_STOCK'
                        ? 'bg-field'
                        : opt.value === 'LOW_STOCK'
                          ? 'bg-amber'
                          : 'bg-ink-subtle'
                    }`}
                    aria-hidden="true"
                  />
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      <div className="border-t border-border pt-md">
        <SelectField
          label="Sort by"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as SortOption)}
          options={SORT_OPTIONS}
        />
      </div>

      {hasFilters ? (
        <div className="border-t border-border pt-md">
          <Button variant="secondary" className="w-full" onClick={clearFilters}>
            Clear filters
          </Button>
        </div>
      ) : null}
    </div>
  );

  return (
    <div className="flex flex-col gap-lg">
      <div className="flex flex-col gap-md border-b border-border pb-md sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-page-title font-bold text-pine">Shop Our Products</h1>
          <p className="mt-xs text-body-md text-ink-muted">
            Quality poultry products from Ziwani Poultry Farm.
          </p>
        </div>
        <Link
          to="/home"
          className="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-control border border-border bg-white px-4 py-2 text-label-md font-label text-ink transition-colors hover:bg-surface-subtle"
        >
          Back to Home
        </Link>
      </div>

      <div className="lg:grid lg:grid-cols-[280px_minmax(0,1fr)] lg:items-start lg:gap-lg">
        {/* Left Sidebar (Desktop) & Compact Search/Filter Drawer (Mobile) */}
        <aside aria-label="Catalogue filters" className="mb-lg lg:mb-0">
          <Panel className="p-md sm:p-lg">
            <form onSubmit={handleSearchSubmit} className="flex flex-col gap-sm">
              <label htmlFor="catalogue-search" className="text-label-md font-semibold text-ink">
                Search products
              </label>
              <div className="flex items-stretch gap-xs">
                <div className="relative min-w-0 flex-1">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle"
                    aria-hidden="true"
                  />
                  <input
                    id="catalogue-search"
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search name or description"
                    className="min-h-[42px] w-full rounded-control border border-border bg-white pl-9 pr-3 text-body-md text-ink placeholder:text-ink-subtle focus:border-pine focus:outline-none focus:ring-2 focus:ring-pine/20"
                  />
                </div>
                <button
                  type="submit"
                  className="inline-flex min-h-[42px] shrink-0 items-center justify-center rounded-control bg-pine px-4 text-label-md font-semibold text-white transition-colors hover:bg-pine-hover"
                >
                  Search
                </button>
              </div>
            </form>

            {/* Mobile Filter Toggle */}
            <div className="mt-md flex items-center justify-between gap-sm border-t border-border pt-md lg:hidden">
              <button
                type="button"
                aria-expanded={mobileFiltersOpen}
                onClick={() => setMobileFiltersOpen((prev) => !prev)}
                className="inline-flex min-h-[42px] items-center gap-xs rounded-control border border-border bg-white px-4 py-2 text-label-md font-semibold text-ink hover:bg-surface-subtle"
              >
                {mobileFiltersOpen ? (
                  <X className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                )}
                <span>Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
              </button>
              {hasFilters ? (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="text-label-md font-semibold text-pine hover:underline"
                >
                  Clear filters
                </button>
              ) : null}
            </div>

            {mobileFiltersOpen ? (
              <div className="mt-md border-t border-border pt-md lg:hidden">{filterSections}</div>
            ) : null}

            <div className="mt-lg hidden border-t border-border pt-md lg:block">{filterSections}</div>
          </Panel>
        </aside>

        {/* Right Product Listing Area */}
        <section aria-label="Product listing" className="min-w-0 flex-1">
          <div className="mb-md flex flex-wrap items-center justify-between gap-sm">
            <p className="text-body-sm font-medium text-ink-muted" aria-live="polite">
              {catalogueQuery.isLoading
                ? 'Loading catalogue...'
                : catalogueQuery.isError
                  ? 'Unable to load catalogue'
                  : `Showing ${filteredItems.length} product${filteredItems.length === 1 ? '' : 's'}`}
            </p>
            {hasFilters ? (
              <button
                type="button"
                onClick={clearFilters}
                className="hidden text-label-md font-semibold text-pine hover:underline lg:inline"
              >
                Clear all filters
              </button>
            ) : null}
          </div>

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
          ) : filteredItems.length === 0 ? (
            <Panel>
              <EmptyState
                title={hasFilters ? 'No matching products' : 'No products available yet'}
                description={
                  hasFilters
                    ? 'No products match your search or selected filters.'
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
            <div className="grid grid-cols-1 gap-lg md:grid-cols-2 xl:grid-cols-3">
              {filteredItems.map((item) => (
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
                          tone={AVAILABILITY_TONE[item.availabilityStatus]}
                          label={AVAILABILITY_LABEL[item.availabilityStatus]}
                        />
                      </div>

                      <h2 className="mt-xs text-section-title font-semibold text-ink">
                        {item.name}
                      </h2>

                      {item.description ? (
                        <p className="mt-xs line-clamp-2 text-body-sm text-ink-muted">
                          {item.description}
                        </p>
                      ) : null}
                    </div>

                    <div className="mt-lg flex flex-col gap-md border-t border-border pt-md">
                      <div className="flex items-baseline justify-between gap-sm">
                        <p className="text-section-title font-bold tabular-nums text-pine">
                          {formatKsh(item.unitPriceMinor)}
                        </p>
                        <p className="text-label-sm text-ink-muted">per {item.saleUnitLabel}</p>
                      </div>

                      <Link
                        to={`/home/products/${item.id}`}
                        className="inline-flex min-h-[42px] w-full items-center justify-center rounded-control bg-pine px-4 py-2 text-label-md font-semibold text-white transition-colors hover:bg-pine-hover"
                      >
                        View Product
                      </Link>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
