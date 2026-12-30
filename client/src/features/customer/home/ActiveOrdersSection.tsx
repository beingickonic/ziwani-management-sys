import { formatKsh, type OrderSummary } from '@ziwani/shared';
import { Link } from 'react-router-dom';
import { Button, Skeleton, StatusDot } from '../../../components';
import {
  getCustomerOrderStatusDisplay,
  getCustomerPaymentStatusDisplay,
} from '../../catalogue/orderStatusLabels';
import { formatDate } from '../../../lib/format';

interface ActiveOrdersSectionProps {
  isLoading: boolean;
  isError: boolean;
  activeOrders: OrderSummary[];
  onRetry: () => void;
}

export function ActiveOrdersSection({
  isLoading,
  isError,
  activeOrders,
  onRetry,
}: ActiveOrdersSectionProps) {
  if (isLoading) {
    return (
      <div
        className="rounded-panel border border-border bg-white p-md"
        role="status"
        aria-label="Loading your orders"
      >
        <div className="flex items-center justify-between gap-md">
          <div className="flex flex-1 flex-col gap-xs">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-4 w-48" />
          </div>
          <Skeleton className="h-11 w-28 shrink-0" />
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <section
        role="alert"
        aria-labelledby="active-orders-error-heading"
        className="flex flex-wrap items-center justify-between gap-sm rounded-panel border border-border bg-white p-md"
      >
        <div>
          <h2 id="active-orders-error-heading" className="text-body-medium text-brick-text">
            Could not load your orders.
          </h2>
        </div>
        <Button variant="secondary" onClick={onRetry}>
          Try again
        </Button>
      </section>
    );
  }

  if (activeOrders.length === 0) return null;

  const visible = activeOrders.slice(0, 2);

  return (
    <section aria-label="Active orders" className="rounded-panel border border-border bg-white">
      <ul className="divide-y divide-border">
        {visible.map((o) => {
          const orderDisp = getCustomerOrderStatusDisplay(o.status, o.fulfilmentMethod);
          const payDisp = getCustomerPaymentStatusDisplay(o.paymentStatus, o.hasReportedPayment);
          const canReportPayment =
            o.status === 'PENDING_PAYMENT' &&
            o.paymentMethod === 'MPESA_MANUAL' &&
            o.paymentStatus === 'UNPAID' &&
            !o.hasReportedPayment;
          return (
            <li
              key={o.id}
              className="flex flex-col gap-sm p-md sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-sm">
                  <Link
                    to={`/home/orders/${o.id}`}
                    className="text-body-medium font-semibold text-pine hover:underline"
                  >
                    {o.orderNumber}
                  </Link>
                  <span className="text-body-sm text-ink-muted">
                    {formatDate(o.createdAt.slice(0, 10))}
                  </span>
                </div>
                <div className="mt-xs flex flex-wrap items-center gap-md">
                  <StatusDot
                    tone={orderDisp.tone}
                    hollow={orderDisp.hollow}
                    label={orderDisp.label}
                  />
                  <StatusDot tone={payDisp.tone} hollow={payDisp.hollow} label={payDisp.label} />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-sm sm:justify-end">
                {Number.isFinite(o.totalMinor) && o.totalMinor > 0 ? (
                  <span className="text-body-md font-semibold tabular-nums text-ink">
                    {formatKsh(o.totalMinor)}
                  </span>
                ) : null}
                <Link
                  to={`/home/orders/${o.id}`}
                  className={
                    canReportPayment
                      ? 'inline-flex min-h-[44px] items-center justify-center rounded-control bg-pine px-4 py-2 text-label-md font-semibold text-white hover:bg-pine-hover'
                      : 'inline-flex min-h-[44px] items-center justify-center rounded-control border border-border bg-white px-4 py-2 text-label-md font-semibold text-ink hover:bg-surface-subtle'
                  }
                >
                  {canReportPayment ? 'Report payment' : 'View order'}
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
      {activeOrders.length > 1 ? (
        <div className="border-t border-border px-md py-xs">
          <Link
            to="/home/orders"
            className="inline-flex min-h-[44px] items-center text-label-md font-medium text-pine underline"
          >
            View all orders
          </Link>
        </div>
      ) : null}
    </section>
  );
}
