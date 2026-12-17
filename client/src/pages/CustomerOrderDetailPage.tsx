import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatKsh, type OrderStatus } from '@ziwani/shared';
import { ArrowLeft } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button, EmptyState, Modal, Panel, StatusDot, TextField, useToast } from '../components';
import {
  getCustomerOrderStatusDisplay,
  getCustomerPaymentStatusDisplay,
} from '../features/catalogue/orderStatusLabels';
import { MpesaPaymentInstructions } from '../features/catalogue/MpesaPaymentInstructions';
import { ReportPaymentCodeForm } from '../features/catalogue/ReportPaymentCodeForm';
import { ApiError } from '../lib/api';
import { formatDate, formatDateTime } from '../lib/format';
import { ordersService } from '../services/orders';

const DELIVERY_TIMELINE_STEPS: { key: string; label: string }[] = [
  { key: 'REQUESTED', label: 'Requested' },
  { key: 'CONFIRMED', label: 'Confirmed' },
  { key: 'DISPATCHED', label: 'Dispatched' },
  { key: 'DELIVERED', label: 'Delivered' },
];

const PICKUP_TIMELINE_STEPS: { key: string; label: string }[] = [
  { key: 'REQUESTED', label: 'Requested' },
  { key: 'CONFIRMED', label: 'Confirmed' },
  { key: 'DISPATCHED', label: 'Ready for collection' },
  { key: 'DELIVERED', label: 'Collected' },
];

function getTimelineIndex(status: OrderStatus, isPickup: boolean): number {
  if (status === 'PENDING_PAYMENT') return 0;
  if (status === 'CONFIRMED' || status === 'PREPARING') return 1;
  if (status === 'READY_FOR_DISPATCH') return isPickup ? 2 : 1;
  if (status === 'DISPATCHED') return 2;
  if (status === 'DELIVERED' || status === 'COMPLETED') return 3;
  return -1;
}

function makeReportKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `pay-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function CustomerOrderDetailPage() {
  const { id } = useParams();
  const orderId = Number(id);
  const queryClient = useQueryClient();
  const toast = useToast();

  const [code, setCode] = useState('');
  const [amountKsh, setAmountKsh] = useState('');
  const [reportError, setReportError] = useState<string | null>(null);
  const reportIdemKeyRef = useRef<string>(makeReportKey());

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [confirmParcelOpen, setConfirmParcelOpen] = useState(false);
  const [confirmParcelError, setConfirmParcelError] = useState<string | null>(null);

  const orderQuery = useQuery({
    queryKey: ['customer-order', orderId],
    queryFn: () => ordersService.getMine(orderId),
    enabled: Number.isInteger(orderId) && orderId > 0,
  });

  useEffect(() => {
    if (orderQuery.data && !amountKsh) {
      setAmountKsh(String(orderQuery.data.totalMinor / 100));
    }
  }, [orderQuery.data, amountKsh]);

  const reportMutation = useMutation({
    mutationFn: (payload: { transactionCode: string; amountMinor: number; idempotencyKey: string }) =>
      ordersService.reportPayment(orderId, payload),
    onSuccess: (res) => {
      setReportError(null);
      setCode('');
      reportIdemKeyRef.current = makeReportKey();
      queryClient.setQueryData(['customer-order', orderId], res.order);
      void queryClient.invalidateQueries({ queryKey: ['customer-orders'] });
      toast.show('M-Pesa payment reported');
    },
    onError: (err) => {
      setReportError(err instanceof ApiError ? err.message : 'Could not report payment. Please try again.');
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (reason: string) => ordersService.cancelMine(orderId, reason),
    onSuccess: (updated) => {
      setCancelError(null);
      setCancelOpen(false);
      setCancelReason('');
      queryClient.setQueryData(['customer-order', orderId], updated);
      void queryClient.invalidateQueries({ queryKey: ['customer-orders'] });
      toast.show('Order cancelled');
    },
    onError: (err) => {
      setCancelError(err instanceof ApiError ? err.message : 'Could not cancel order.');
    },
  });

  const confirmDeliveryMutation = useMutation({
    mutationFn: () => ordersService.confirmDelivery(orderId),
    onSuccess: (updated) => {
      setConfirmParcelError(null);
      setConfirmParcelOpen(false);
      queryClient.setQueryData(['customer-order', orderId], updated);
      void queryClient.invalidateQueries({ queryKey: ['customer-orders'] });
      toast.show('Parcel receipt confirmed');
    },
    onError: (err) => {
      setConfirmParcelError(err instanceof ApiError ? err.message : 'Could not confirm receipt.');
    },
  });

  if (!Number.isInteger(orderId) || orderId <= 0) {
    return (
      <Panel>
        <EmptyState
          title="Invalid order"
          description="Check the order link and return to your orders."
          action={
            <Link to="/home/orders" className="text-label-md font-semibold text-pine underline">
              Back to my orders
            </Link>
          }
        />
      </Panel>
    );
  }

  if (orderQuery.isLoading) {
    return (
      <Panel className="p-xl">
        <p className="text-center text-body-md text-ink-muted" role="status">
          Loading order details...
        </p>
      </Panel>
    );
  }

  if (orderQuery.isError || !orderQuery.data) {
    const notFound = orderQuery.error instanceof ApiError && orderQuery.error.status === 404;
    return (
      <Panel className="p-xl">
        <EmptyState
          title={notFound ? 'Order not found' : 'Could not load order'}
          description={
            notFound
              ? 'This order could not be found.'
              : 'Please check your connection and try again.'
          }
          action={
            <Link to="/home/orders" className="text-label-md font-semibold text-pine underline">
              Back to my orders
            </Link>
          }
        />
      </Panel>
    );
  }

  const order = orderQuery.data;
  const isPickup = order.fulfilmentMethod === 'FARM_COLLECTION';
  const orderDisp = getCustomerOrderStatusDisplay(order.status, order.fulfilmentMethod);
  const payDisp = getCustomerPaymentStatusDisplay(order.paymentStatus, order.hasReportedPayment);
  const timelineSteps = isPickup ? PICKUP_TIMELINE_STEPS : DELIVERY_TIMELINE_STEPS;
  const timelineIdx = getTimelineIndex(order.status, isPickup);

  const hasPendingOrVerifiedPayment = order.payments.some(
    (p) => p.status === 'VERIFIED' || (p.status === 'PENDING' && Boolean(p.externalRef)),
  );
  const canCancel =
    order.status === 'PENDING_PAYMENT' &&
    order.paymentStatus === 'UNPAID' &&
    !order.hasReportedPayment &&
    !hasPendingOrVerifiedPayment;

  const showReportPayment =
    order.paymentMethod === 'MPESA_MANUAL' &&
    order.paymentStatus !== 'PAID' &&
    order.status !== 'CANCELLED' &&
    order.status !== 'EXPIRED' &&
    order.status !== 'REFUNDED' &&
    order.status !== 'COMPLETED' &&
    order.status !== 'DELIVERED';

  const deadlinePassed =
    Boolean(order.reservationExpiresAt) && new Date(order.reservationExpiresAt!).getTime() <= Date.now();

  function handleReportSubmit(e: FormEvent) {
    e.preventDefault();
    const cleanCode = code.trim().toUpperCase();
    if (!/^[A-Z0-9]{10}$/.test(cleanCode)) {
      setReportError('Enter a valid 10-character M-Pesa code (letters and digits only).');
      return;
    }
    const parsedAmount = Number(amountKsh);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setReportError('Enter a valid amount in KSh.');
      return;
    }
    setReportError(null);
    reportMutation.mutate({
      transactionCode: cleanCode,
      amountMinor: Math.round(parsedAmount * 100),
      idempotencyKey: reportIdemKeyRef.current,
    });
  }

  return (
    <div className="flex flex-col gap-lg">
      <div className="flex flex-wrap items-center justify-between gap-sm border-b border-border pb-md">
        <Link
          to="/home/orders"
          className="inline-flex min-h-[44px] items-center gap-xs rounded-control border border-border bg-white px-4 py-2 text-label-md font-semibold text-pine hover:bg-surface-subtle"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to my orders
        </Link>
        {canCancel ? (
          <Button variant="secondary" onClick={() => setCancelOpen(true)}>
            Cancel order
          </Button>
        ) : null}
      </div>

      {/* Header Summary */}
      <Panel className="p-lg">
        <div className="flex flex-col gap-md sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-page-title font-bold text-ink">{order.orderNumber}</h1>
            <p className="mt-xs text-body-sm text-ink-muted">
              Placed on {formatDate(order.createdAt.slice(0, 10))}
            </p>
            {order.status === 'EXPIRED' || (order.paymentStatus === 'UNPAID' && order.status === 'PENDING_PAYMENT' && deadlinePassed) ? (
              <p className="mt-xs text-body-sm font-medium text-ink-muted">
                Expired — This order was not paid in time.
              </p>
            ) : order.paymentStatus === 'UNPAID' && order.status === 'PENDING_PAYMENT' && order.reservationExpiresAt ? (
              <p className="mt-xs text-body-sm font-medium text-pine">
                Pay by {formatDateTime(order.reservationExpiresAt)}
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-md">
            <div className="rounded-control border border-border bg-surface-subtle px-md py-sm">
              <p className="text-label-sm text-ink-muted">Order status</p>
              <div className="mt-xs">
                <StatusDot tone={orderDisp.tone} hollow={orderDisp.hollow} label={orderDisp.label} />
              </div>
            </div>
            <div className="rounded-control border border-border bg-surface-subtle px-md py-sm">
              <p className="text-label-sm text-ink-muted">Payment status</p>
              <div className="mt-xs">
                <StatusDot tone={payDisp.tone} hollow={payDisp.hollow} label={payDisp.label} />
              </div>
            </div>
          </div>
        </div>
      </Panel>

      <div className="grid grid-cols-1 gap-lg lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        <div className="flex flex-col gap-lg">
          {/* Items */}
          <Panel title="Items" flush>
            <ul className="divide-y divide-border">
              {order.items.map((it) => (
                <li key={it.id} className="flex items-start justify-between gap-sm px-lg py-md">
                  <div>
                    <p className="text-body-medium font-medium text-ink">{it.nameSnapshot}</p>
                    <p className="text-body-sm text-ink-muted">
                      {it.quantityUnits} × {formatKsh(it.unitPriceMinorSnapshot)} per {it.saleUnitLabelSnapshot}
                    </p>
                  </div>
                  <p className="text-body-medium font-semibold tabular-nums text-ink">
                    {formatKsh(it.lineTotalMinor)}
                  </p>
                </li>
              ))}
            </ul>
            <dl className="flex flex-col gap-xs border-t border-border bg-surface-subtle px-lg py-md text-body-md">
              <div className="flex justify-between">
                <dt className="text-ink-muted">Subtotal</dt>
                <dd className="tabular-nums text-ink">{formatKsh(order.subtotalMinor)}</dd>
              </div>
              {order.fulfilmentMethod === 'FARM_DELIVERY' ? (
                <div className="flex justify-between">
                  <dt className="text-ink-muted">Delivery fee</dt>
                  <dd className="tabular-nums text-ink">
                    {order.deliveryFeeMinor === 0 ? 'Free' : formatKsh(order.deliveryFeeMinor)}
                  </dd>
                </div>
              ) : null}
              <div className="flex justify-between border-t border-border pt-xs font-bold">
                <dt className="text-ink">Total</dt>
                <dd className="tabular-nums text-pine">{formatKsh(order.totalMinor)}</dd>
              </div>
            </dl>
          </Panel>

          {/* Delivery details */}
          <Panel title="Delivery details" className="p-lg">
            <dl className="grid grid-cols-1 gap-md sm:grid-cols-2 text-body-md">
              <div>
                <dt className="text-label-sm text-ink-muted">Fulfilment</dt>
                <dd className="mt-xs text-ink">
                  {order.fulfilmentMethod === 'FARM_DELIVERY' ? 'Farm delivery' : 'Farm pickup'}
                </dd>
              </div>
              {order.deliveryZoneName ? (
                <div>
                  <dt className="text-label-sm text-ink-muted">Zone</dt>
                  <dd className="mt-xs text-ink">{order.deliveryZoneName}</dd>
                  {order.deliveryZoneDescription ? (
                    <dd className="mt-xs text-body-sm text-ink-muted">{order.deliveryZoneDescription}</dd>
                  ) : null}
                </div>
              ) : null}
              {order.deliveryAddress ? (
                <div>
                  <dt className="text-label-sm text-ink-muted">Address</dt>
                  <dd className="mt-xs text-ink">{order.deliveryAddress}</dd>
                </div>
              ) : null}
              {order.deliveryPhone ? (
                <div>
                  <dt className="text-label-sm text-ink-muted">Contact phone</dt>
                  <dd className="mt-xs text-ink">{order.deliveryPhone}</dd>
                </div>
              ) : null}
              {order.notes ? (
                <div className="sm:col-span-2">
                  <dt className="text-label-sm text-ink-muted">Notes</dt>
                  <dd className="mt-xs text-ink">{order.notes}</dd>
                </div>
              ) : null}
              {order.delivery?.status === 'ON_ROUTE' && order.delivery.riderFirstName ? (
                <div className="sm:col-span-2">
                  <dt className="text-label-sm text-ink-muted">Rider on the way</dt>
                  <dd className="mt-xs text-ink">
                    {order.delivery.riderFirstName}
                    {order.delivery.riderPhone ? (
                      <>
                        {' · '}
                        <a
                          href={`tel:${order.delivery.riderPhone.replace(/\s+/g, '')}`}
                          className="font-medium text-pine underline"
                        >
                          {order.delivery.riderPhone}
                        </a>
                      </>
                    ) : null}
                  </dd>
                </div>
              ) : null}
              {order.delivery?.deliveryMode === 'PARCEL' && order.delivery.carrierName ? (
                <div className="sm:col-span-2">
                  <dt className="text-label-sm text-ink-muted">Parcel details</dt>
                  <dd className="mt-xs text-ink">
                    {order.delivery.carrierName}
                    {order.delivery.parcelReference ? ` · Ref ${order.delivery.parcelReference}` : ''}
                    {order.delivery.stageName ? ` · ${order.delivery.stageName} stage` : ''}
                  </dd>
                </div>
              ) : null}
            </dl>
            {order.delivery?.deliveryMode === 'PARCEL' &&
            order.delivery.status === 'HANDED_TO_CARRIER' &&
            !order.delivery.customerConfirmedAt ? (
              <div className="mt-md border-t border-border pt-md">
                <Button onClick={() => setConfirmParcelOpen(true)}>
                  I have received my order
                </Button>
              </div>
            ) : null}
          </Panel>

          {/* Report Payment Panel (MPESA_MANUAL only) */}
          {showReportPayment ? (
            <Panel title="Submit payment code" className="p-lg">
              <div className="flex flex-col gap-md">
                <MpesaPaymentInstructions amountMinor={order.totalMinor} />

                <ReportPaymentCodeForm
                  order={order}
                  onOrderUpdated={(updated) => {
                    queryClient.setQueryData(['customer-order', orderId], updated);
                    void queryClient.invalidateQueries({ queryKey: ['customer-orders'] });
                  }}
                />

                {order.payments.length > 0 ? (
                  <div className="border-t border-border pt-md">
                    <p className="text-label-sm font-semibold text-ink-muted">Reported payments</p>
                    <ul className="mt-xs divide-y divide-border text-body-sm">
                      {order.payments.map((p) => (
                        <li key={p.id} className="flex items-center justify-between py-xs">
                          <span className="font-mono text-ink">{p.externalRef ?? p.method}</span>
                          <span className="tabular-nums text-ink">{formatKsh(p.amountMinor)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            </Panel>
          ) : null}
        </div>

        {/* Vertical Timeline */}
        <Panel title="Order progress" className="p-lg">
          {timelineIdx >= 0 ? (
            <ol className="flex flex-col gap-md" aria-label="Order progress timeline">
              {timelineSteps.map((step, idx) => {
                const isDone = idx <= timelineIdx;
                const isCurrent = idx === timelineIdx;
                return (
                  <li key={step.key} className="flex items-center gap-md">
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-label-sm font-bold ${
                        isCurrent
                          ? 'border-pine bg-pine text-white'
                          : isDone
                            ? 'border-field bg-field text-white'
                            : 'border-border bg-white text-ink-muted'
                      }`}
                      aria-current={isCurrent ? 'step' : undefined}
                    >
                      {idx + 1}
                    </span>
                    <span className={isCurrent ? 'font-bold text-pine' : isDone ? 'font-medium text-ink' : 'text-ink-muted'}>
                      {step.label}
                    </span>
                  </li>
                );
              })}
            </ol>
          ) : (
            <div className="flex flex-col gap-xs">
              <StatusDot tone={orderDisp.tone} hollow={orderDisp.hollow} label={orderDisp.label} />
              {orderDisp.helperText ? (
                <p className="text-body-sm text-ink-muted">{orderDisp.helperText}</p>
              ) : null}
            </div>
          )}
        </Panel>
      </div>

      <Modal
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Cancel order"
        description={`Cancel ${order.orderNumber} and release its reserved items?`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCancelOpen(false)}>
              Keep order
            </Button>
            <Button
              disabled={cancelMutation.isPending}
              onClick={() => {
                if (cancelReason.trim().length < 3) {
                  setCancelError('Please enter a short reason (at least 3 characters).');
                  return;
                }
                setCancelError(null);
                cancelMutation.mutate(cancelReason.trim());
              }}
            >
              {cancelMutation.isPending ? 'Cancelling...' : 'Confirm cancel'}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-md">
          <TextField
            label="Cancellation reason"
            value={cancelReason}
            placeholder="e.g. Ordered by mistake"
            error={cancelError ?? undefined}
            onChange={(e) => setCancelReason(e.target.value)}
          />
        </div>
      </Modal>

      <Modal
        open={confirmParcelOpen}
        onClose={() => {
          setConfirmParcelOpen(false);
          setConfirmParcelError(null);
        }}
        title="Confirm parcel received"
      >
        <div className="flex flex-col gap-md">
          <p className="text-body-md text-ink-muted">
            Confirm that you have collected your parcel for order {order.orderNumber} from the stage.
          </p>
          {confirmParcelError ? (
            <p role="alert" className="text-body-sm text-brick-text">
              {confirmParcelError}
            </p>
          ) : null}
          <div className="flex justify-end gap-sm">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setConfirmParcelOpen(false);
                setConfirmParcelError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={confirmDeliveryMutation.isPending}
              onClick={() => confirmDeliveryMutation.mutate()}
            >
              {confirmDeliveryMutation.isPending ? 'Confirming...' : 'Yes, I received it'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
