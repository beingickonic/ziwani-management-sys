import { useQuery } from '@tanstack/react-query';
import { formatKsh, type OrderStatus, type OrderSummary } from '@ziwani/shared';
import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Button,
  DataTable,
  EmptyState,
  PageHeader,
  Panel,
  StatusDot,
  TextField,
  buttonClasses,
  type Column,
} from '../components';
import {
  getCustomerOrderStatusDisplay,
  getCustomerPaymentStatusDisplay,
} from '../features/catalogue/orderStatusLabels';
import { formatDate } from '../lib/format';
import { ordersService } from '../services/orders';

const STATUS_CHIPS: { value: OrderStatus | ''; label: string }[] = [
  { value: '', label: 'All' },
  { value: 'PENDING_PAYMENT', label: 'Requested' },
  { value: 'CONFIRMED', label: 'Confirmed' },
  { value: 'DISPATCHED', label: 'Dispatched' },
  { value: 'DELIVERED', label: 'Delivered' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

export function OrdersPage() {
  const [statusFilter, setStatusFilter] = useState<OrderStatus | ''>('');
  const [paymentReportedOnly, setPaymentReportedOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const listQuery = useQuery({
    queryKey: ['internal-orders', statusFilter, paymentReportedOnly, search, page],
    queryFn: () =>
      ordersService.listInternal({
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(paymentReportedOnly ? { paymentReported: true } : {}),
        ...(search.trim() ? { search: search.trim() } : {}),
        page,
        pageSize: 15,
      }),
  });

  const columns: Column<OrderSummary>[] = [
    {
      key: 'orderNumber',
      header: 'Order',
      primary: true,
      render: (o) => (
        <Link to={`/orders/${o.id}`} className="font-semibold text-pine underline">
          {o.orderNumber}
        </Link>
      ),
    },
    { key: 'customer', header: 'Customer', render: (o) => o.customerName },
    {
      key: 'date',
      header: 'Date',
      render: (o) => formatDate(o.createdAt.slice(0, 10)),
    },
    {
      key: 'fulfilment',
      header: 'Fulfilment',
      render: (o) => (o.fulfilmentMethod === 'FARM_DELIVERY' ? 'Delivery' : 'Pickup'),
    },
    {
      key: 'total',
      header: 'Total',
      align: 'right',
      render: (o) => formatKsh(o.totalMinor),
    },
    {
      key: 'orderStatus',
      header: 'Order status',
      render: (o) => {
        const d = getCustomerOrderStatusDisplay(o.status, o.fulfilmentMethod);
        return <StatusDot tone={d.tone} hollow={d.hollow} label={d.label} />;
      },
    },
    {
      key: 'paymentStatus',
      header: 'Payment status',
      render: (o) => {
        const p = getCustomerPaymentStatusDisplay(o.paymentStatus, o.hasReportedPayment);
        return (
          <div className="flex flex-col gap-xs">
            <StatusDot tone={p.tone} hollow={p.hollow} label={p.label} />
            {o.pendingPaymentCode ? (
              <span className="font-mono text-label-sm text-ink">{o.pendingPaymentCode}</span>
            ) : null}
            {o.hasReportedPayment && o.customerPhone ? (
              <span className="text-label-sm text-ink-muted">{o.customerPhone}</span>
            ) : null}
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'Action',
      align: 'right',
      render: (o) => (
        <Link to={`/orders/${o.id}`} className={buttonClasses('secondary')}>
          View
        </Link>
      ),
    },
  ];

  const totalPages = listQuery.data ? Math.max(1, Math.ceil(listQuery.data.total / listQuery.data.pageSize)) : 1;

  return (
    <>
      <PageHeader
        description="Review customer orders, verify manual M-Pesa payments, and manage dispatch or pickup."
        actions={
          <Button variant="secondary" onClick={() => void listQuery.refetch()}>
            <RefreshCw size={16} aria-hidden="true" />
            Refresh
          </Button>
        }
      />

      <Panel title="Order queue" flush>
        <div className="flex flex-col gap-md border-b border-border bg-surface-subtle p-lg">
          <div className="flex flex-wrap items-center gap-sm" role="group" aria-label="Order status filters">
            {STATUS_CHIPS.map((chip) => {
              const selected = statusFilter === chip.value;
              return (
                <button
                  key={chip.value || 'ALL'}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    setStatusFilter(chip.value);
                    setPage(1);
                  }}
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

            <button
              type="button"
              aria-pressed={paymentReportedOnly}
              onClick={() => {
                setPaymentReportedOnly((prev) => !prev);
                setPage(1);
              }}
              className={`inline-flex min-h-[44px] items-center rounded-control border px-4 py-2 text-label-md font-semibold transition-colors ${
                paymentReportedOnly
                  ? 'border-grain-amber bg-amber-tint text-ink'
                  : 'border-border bg-white text-ink hover:bg-surface-subtle'
              }`}
            >
              Pending verification
            </button>
          </div>

          <div className="max-w-sm">
            <TextField
              label="Search orders"
              placeholder="Order number or customer name"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
        </div>

        {listQuery.isLoading ? (
          <p className="p-lg text-body-md text-ink-muted" role="status">
            Loading orders...
          </p>
        ) : listQuery.isError ? (
          <div className="flex flex-col items-start gap-md p-lg">
            <p role="alert" className="text-body-md text-brick-text">
              Could not load orders. Please try again.
            </p>
            <Button variant="secondary" onClick={() => void listQuery.refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <>
            <DataTable
              caption="Customer orders"
              columns={columns}
              rows={listQuery.data?.items ?? []}
              rowKey={(o) => o.id}
              empty={
                <EmptyState
                  title="No matching orders"
                  description={
                    statusFilter || paymentReportedOnly || search
                      ? 'Adjust your filters or search query.'
                      : 'Customer orders will appear here once placed.'
                  }
                />
              }
            />
            {listQuery.data && listQuery.data.total > listQuery.data.pageSize ? (
              <div className="flex flex-wrap items-center justify-between gap-sm border-t border-border px-lg py-md text-body-md text-ink-muted">
                <span className="tabular-nums">{`Page ${page} of ${totalPages} (${listQuery.data.total} orders)`}</span>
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
          </>
        )}
      </Panel>
    </>
  );
}
