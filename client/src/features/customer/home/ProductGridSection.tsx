import type { CustomerCatalogueItem } from '@ziwani/shared';
import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '../../../components';
import { getCategoryLabel, ProductCard, ProductCardSkeleton } from './ProductCard';

interface ProductGridSectionProps {
  isLoading: boolean;
  isError: boolean;
  products: CustomerCatalogueItem[];
  quantities: Record<number, number>;
  addingId: number | null;
  justAddedId: number | null;
  onQuantityChange: (productId: number, next: number) => void;
  onAdd: (productId: number, quantityUnits: number) => void;
  onRetry: () => void;
}

export function ProductGridSection({
  isLoading,
  isError,
  products,
  quantities,
  addingId,
  justAddedId,
  onQuantityChange,
  onAdd,
  onRetry,
}: ProductGridSectionProps) {
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [search, setSearch] = useState('');

  const availableCategories = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const p of products) {
      if (!seen.has(p.category)) {
        seen.add(p.category);
        list.push(p.category);
      }
    }
    return list;
  }, [products]);

  const showCategoryChips = availableCategories.length > 1;
  const showSearch = products.length > 12;

  const filteredProducts = useMemo(() => {
    const term = search.trim().toLowerCase();
    return products.filter((p) => {
      if (showCategoryChips && selectedCategory !== 'ALL' && p.category !== selectedCategory) {
        return false;
      }
      if (showSearch && term.length > 0 && !p.name.toLowerCase().includes(term)) {
        return false;
      }
      return true;
    });
  }, [products, selectedCategory, search, showCategoryChips, showSearch]);

  if (isLoading) {
    return (
      <section id="shop" aria-label="Products">
        <div
          className="grid grid-cols-2 gap-md md:grid-cols-3 xl:grid-cols-4"
          role="status"
          aria-label="Loading products"
        >
          {[0, 1, 2, 3].map((i) => (
            <ProductCardSkeleton key={i} />
          ))}
        </div>
      </section>
    );
  }

  if (isError) {
    return (
      <section
        id="shop"
        role="alert"
        aria-labelledby="products-error-heading"
        className="flex flex-col items-start gap-sm rounded-panel border border-border bg-white p-md"
      >
        <h2 id="products-error-heading" className="text-body-medium text-brick-text">
          Could not load products right now.
        </h2>
        <Button variant="secondary" onClick={onRetry}>
          Try again
        </Button>
      </section>
    );
  }

  if (products.length === 0) return null;

  return (
    <section id="shop" aria-label="Products" className="flex flex-col gap-md">
      {showSearch || showCategoryChips ? (
        <div className="flex flex-col gap-sm">
          {showSearch ? (
            <div className="relative max-w-md">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search products"
                aria-label="Search products"
                className="min-h-[44px] w-full rounded-control border border-border bg-white pl-9 pr-3 text-body-md text-ink placeholder:text-ink-subtle"
              />
            </div>
          ) : null}
          {showCategoryChips ? (
            <div
              role="group"
              aria-label="Product categories"
              className="-mx-xs flex flex-nowrap gap-xs overflow-x-auto px-xs pb-xs"
            >
              <button
                type="button"
                aria-pressed={selectedCategory === 'ALL'}
                onClick={() => setSelectedCategory('ALL')}
                className={
                  selectedCategory === 'ALL'
                    ? 'inline-flex min-h-[44px] shrink-0 items-center rounded-control border border-pine bg-pine px-md text-label-md font-semibold text-white'
                    : 'inline-flex min-h-[44px] shrink-0 items-center rounded-control border border-border bg-white px-md text-label-md font-medium text-ink hover:bg-surface-subtle'
                }
              >
                All
              </button>
              {availableCategories.map((cat) => {
                const active = selectedCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedCategory(cat)}
                    className={
                      active
                        ? 'inline-flex min-h-[44px] shrink-0 items-center rounded-control border border-pine bg-pine px-md text-label-md font-semibold text-white'
                        : 'inline-flex min-h-[44px] shrink-0 items-center rounded-control border border-border bg-white px-md text-label-md font-medium text-ink hover:bg-surface-subtle'
                    }
                  >
                    {getCategoryLabel(cat)}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}

      {filteredProducts.length === 0 ? (
        <p className="rounded-panel border border-border bg-white p-md text-body-md text-ink-muted">
          No matching products found.
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-md md:grid-cols-3 xl:grid-cols-4">
          {filteredProducts.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              quantity={quantities[product.id] ?? 1}
              isAdding={addingId === product.id}
              justAdded={justAddedId === product.id}
              onQuantityChange={(next) => onQuantityChange(product.id, next)}
              onAdd={() => onAdd(product.id, quantities[product.id] ?? 1)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
