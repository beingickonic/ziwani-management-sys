import type { OrderSummary } from '@ziwani/shared';
import { RotateCcw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button, Panel } from '../../../components';
import { formatDate } from '../../../lib/format';

export interface ReorderResult {
  addedCount: number;
  skippedUnavailable: string[];
  failedTransient: string[];
}

interface OrderAgainSectionProps {
  order: OrderSummary;
  isPending: boolean;
  reorderResult: ReorderResult | null;
  onOrderAgain: () => void;
}

export function OrderAgainSection({
  order,
  isPending,
  reorderResult,
  onOrderAgain,
}: OrderAgainSectionProps) {
  return (
    <Panel title="Order again">
      <div className="flex flex-col gap-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-body-medium text-ink">
            {order.orderNumber} ({formatDate(order.createdAt.slice(0, 10))})
          </p>
          <p className="text-body-sm text-ink-muted">
            Items are added to your cart at current prices. Availability and limits are checked automatically.
          </p>
        </div>
        <Button variant="secondary" disabled={isPending} onClick={onOrderAgain}>
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          {isPending ? 'Adding...' : 'Order again'}
        </Button>
      </div>
      {reorderResult ? (
        <div role="status" className="mt-md rounded-control border border-border bg-paper p-md text-body-sm text-ink">
          <p>
            {reorderResult.addedCount > 0
              ? `${reorderResult.addedCount} ${reorderResult.addedCount === 1 ? 'item' : 'items'} added to your cart at current prices.`
              : 'No items from that order could be added right now.'}
          </p>
          {reorderResult.skippedUnavailable.length > 0 ? (
            <p className="mt-xs text-brick-text">
              Skipped unavailable items: {reorderResult.skippedUnavailable.join(', ')}.
            </p>
          ) : null}
          {reorderResult.failedTransient.length > 0 ? (
            <p className="mt-xs text-brick-text">
              Could not add due to a temporary connection or server error (try again):{' '}
              {reorderResult.failedTransient.join(', ')}.
            </p>
          ) : null}
          {reorderResult.addedCount > 0 ? (
            <Link
              to="/home/cart"
              className="mt-xs inline-flex min-h-[44px] items-center font-semibold text-pine underline"
            >
              Open cart
            </Link>
          ) : null}
        </div>
      ) : null}
    </Panel>
  );
}
