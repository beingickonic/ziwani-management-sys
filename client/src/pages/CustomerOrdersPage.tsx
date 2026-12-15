import { useQuery } from '@tanstack/react-query';
import { formatKsh } from '@ziwani/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, EmptyState, Panel, StatusDot } from '../components';
import {
  getCustomerOrderStatusDisplay,
  getCustomerPaymentStatusDisplay,
} from '../features/catalogue/orderStatusLabels';
import { formatDate } from '../lib/format';
import { ordersService } from '../services/orders';

export function CustomerOrdersPage() {
  const [page, setPage] = useState(1);

  const ordersQuery = useQuery({
    queryKey: ['customer-orders', page],
    queryFn: () => ordersService.listMine({ page, pageSize: 15 }),
  });

  if (ordersQuery.isLoading) {
    return (
      <Panel className="p-xl">
        <p className="text-center text-body-md text-ink-muted" role="status">
          Loading your orders...
        </p>
      </Panel>
    );
  }

  if (ordersQuery.isError || !ordersQuery.data) {
    return (
      <Panel className="p-xl">
        <EmptyState
          title="Could not load your orders"
          description="Please check your connection and try again."
          action={
            <Button variant="secondary" onClick={() => void ordersQuery.refetch()}>
              Retry
            </Button>
          }
        />
      </Panel>
    );
  }

  const { items, total, pageSize } = ordersQuery.data;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="flex flex-col gap-lg">
      <div className="flex flex-wrap items-end justify-between gap-md border-b border-border pb-md">
        <div>
          <h1 className="text-page-title font-bold text-pine">My Orders</h1>
          <p className="mt-xs text-body-md text-ink-muted">
            Track your orders, payment status, and M-Pesa payment confirmations.
          </p>
        </div>
        <Link
          to="/home/products"
          className="inline-flex min-h-[44px] items-center justify-center rounded-control bg-pine px-4 py-2 text-label-md font-semibold text-white hover:bg-pine-hover"
        >
          Shop products
        </Link>
      </div>

      {items.length === 0 ? (
        <Panel>
          <EmptyState
            title="No orders yet"
            description="When you place an order, it will appear here."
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
        <Panel flush>
          <ul className="divide-y divide-border">
            {items.map((o) => {
              const orderDisp = getCustomerOrderStatusDisplay(o.status, o.fulfilmentMethod);
              const payDisp = getCustomerPaymentStatusDisplay(o.paymentStatus, o.hasReportedPayment);

              return (
                <li key={o.id} className="flex flex-col gap-md p-lg sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline gap-sm">
                      <Link to={`/home/orders/${o.id}`} className="text-section-title font-bold text-pine hover:underline">
                        {o.orderNumber}
                      </Link>
                      <span className="text-body-sm tabular-nums text-ink-muted">
                        {formatDate(o.createdAt.slice(0, 10))}
                      </span>
                    </div>

                    <div className="mt-sm flex flex-wrap items-center gap-md">
                      <div className="flex items-center gap-xs">
                        <span className="text-label-sm text-ink-muted">Order:</span>
                        <StatusDot tone={orderDisp.tone} hollow={orderDisp.hollow} label={orderDisp.label} />
                      </div>
                      <div className="flex items-center gap-xs">
                        <span className="text-label-sm text-ink-muted">Payment:</span>
                        <StatusDot tone={payDisp.tone} hollow={payDisp.hollow} label={payDisp.label} />
                      </div>
                    </div>

                    {orderDisp.helperText ? (
                      <p className="mt-xs text-label-sm text-ink-muted">{orderDisp.helperText}</p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-md sm:justify-end">
                    <p className="text-section-title font-bold tabular-nums text-ink">{formatKsh(o.totalMinor)}</p>
                    <Link
                      to={`/home/orders/${o.id}`}
                      className="inline-flex min-h-[44px] items-center justify-center rounded-control border border-border bg-white px-4 py-2 text-label-md font-semibold text-ink hover:bg-surface-subtle"
                    >
                      View order
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>

          {total > pageSize ? (
            <div className="flex flex-wrap items-center justify-between gap-sm border-t border-border px-lg py-md text-body-md text-ink-muted">
              <span className="tabular-nums">{`Page ${page} of ${totalPages}`}</span>
              <div className="flex gap-sm">
                <Button variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  Previous
                </Button>
                <Button variant="secondary" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </Panel>
      )}
    </div>
  );
}
