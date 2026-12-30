import { formatKsh, type CartSummary } from '@ziwani/shared';
import { ShoppingCart } from 'lucide-react';
import { Link } from 'react-router-dom';

interface CartBarProps {
  cart: CartSummary | undefined;
}

/**
 * Mobile fixed cart summary bar positioned above the bottom tab bar and safe-area inset.
 * Uses only server-computed counts and totals; hidden when empty or invalid.
 */
export function CartBar({ cart }: CartBarProps) {
  if (!cart) return null;
  const itemCount = cart.itemCount;
  const totalMinor = cart.subtotalMinor;
  if (!Number.isFinite(itemCount) || itemCount <= 0) return null;
  if (!Number.isFinite(totalMinor) || totalMinor <= 0) return null;

  return (
    <div
      data-testid="mobile-cart-bar"
      className="fixed inset-x-0 bottom-[calc(theme(spacing.bottombar-height)+env(safe-area-inset-bottom))] z-30 border-t border-border bg-pine px-md py-sm text-white lg:hidden"
    >
      <div className="mx-auto flex max-w-screen-sm items-center justify-between gap-md">
        <div className="flex items-center gap-sm text-body-md font-medium">
          <ShoppingCart className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {itemCount} {itemCount === 1 ? 'item' : 'items'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-semibold tabular-nums">{formatKsh(totalMinor)}</span>
        </div>
        <Link
          to="/home/cart"
          className="inline-flex min-h-[44px] items-center justify-center rounded-control bg-white px-md text-label-md font-semibold text-pine hover:bg-paper"
        >
          View cart
        </Link>
      </div>
    </div>
  );
}
