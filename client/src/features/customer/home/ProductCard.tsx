import { formatKsh, type CustomerCatalogueItem } from '@ziwani/shared';
import { Check, ShoppingCart } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button, Skeleton } from '../../../components';
import { CatalogueImage } from '../../catalogue/CatalogueImage';
import { QuantityStepper } from '../../catalogue/QuantityStepper';

export const CATEGORY_LABELS: Record<string, string> = {
  EGGS: 'Eggs',
  POULTRY: 'Poultry',
  MANURE: 'Manure',
  BY_PRODUCT: 'By-products',
  OTHER: 'Other',
};

export function getCategoryLabel(category: string): string {
  return CATEGORY_LABELS[category] ?? 'Other';
}

interface ProductCardProps {
  product: CustomerCatalogueItem;
  quantity: number;
  isAdding: boolean;
  justAdded: boolean;
  onQuantityChange: (next: number) => void;
  onAdd: () => void;
}

export function ProductCard({
  product,
  quantity,
  isAdding,
  justAdded,
  onQuantityChange,
  onAdd,
}: ProductCardProps) {
  const isOutOfStock = product.availabilityStatus === 'OUT_OF_STOCK';
  const categoryLabel = getCategoryLabel(product.category);
  const priceText =
    Number.isFinite(product.unitPriceMinor) && product.unitPriceMinor > 0
      ? formatKsh(product.unitPriceMinor)
      : null;

  return (
    <article className="flex h-full flex-col gap-sm rounded-control border border-border bg-white p-md">
      <Link to={`/home/products/${product.id}`} className="block focus-visible:outline-pine">
        <CatalogueImage src={product.imageUrl} alt={product.name} categoryLabel={categoryLabel} />
      </Link>
      <div className="flex flex-1 flex-col gap-xs">
        <Link
          to={`/home/products/${product.id}`}
          className="text-[15px] font-medium leading-snug text-ink hover:text-pine hover:underline"
        >
          {product.name}
        </Link>
        {priceText ? (
          <p className="text-body-md font-semibold tabular-nums text-pine">
            {priceText}{' '}
            <span className="text-body-sm font-normal text-ink-muted">per {product.saleUnitLabel}</span>
          </p>
        ) : null}
        {isOutOfStock ? (
          <p className="text-label-sm font-medium text-brick-text">Out of stock</p>
        ) : null}
      </div>
      <div className="mt-auto flex flex-col gap-xs pt-xs">
        <div className="flex justify-start">
          <QuantityStepper
            value={quantity}
            label={`${product.name} quantity`}
            onChange={onQuantityChange}
            disabled={isAdding || isOutOfStock}
          />
        </div>
        <Button
          className="min-h-[44px] w-full"
          disabled={isAdding || isOutOfStock}
          onClick={onAdd}
        >
          {justAdded ? (
            <>
              <Check className="h-4 w-4" aria-hidden="true" />
              Added
            </>
          ) : (
            <>
              <ShoppingCart className="h-4 w-4" aria-hidden="true" />
              {isOutOfStock ? 'Out of stock' : isAdding ? 'Adding...' : 'Add to cart'}
            </>
          )}
        </Button>
      </div>
    </article>
  );
}

export function ProductCardSkeleton() {
  return (
    <div className="flex h-full flex-col gap-sm rounded-control border border-border bg-white p-md">
      <Skeleton className="aspect-[4/3] w-full" />
      <Skeleton className="h-5 w-3/4" />
      <Skeleton className="h-4 w-1/2" />
      <div className="mt-auto flex flex-col gap-xs pt-xs">
        <Skeleton className="h-11 w-28" />
        <Skeleton className="h-11 w-full" />
      </div>
    </div>
  );
}
