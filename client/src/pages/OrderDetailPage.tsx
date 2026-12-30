import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatKsh, type OrderStatus, type PaymentTransactionItem } from '@ziwani/shared';
import { AlertTriangle, ArrowLeft } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Button,
  EmptyState,
  Modal,
  Panel,
  SelectField,
  StatusDot,
  TextField,
  useToast,
} from '../components';
import { useAuth } from '../features/auth/AuthContext';
import {
  getCustomerOrderStatusDisplay,
  getCustomerPaymentStatusDisplay,
} from '../features/catalogue/orderStatusLabels';
import { ApiError } from '../lib/api';
import { formatDate, formatDateTime } from '../lib/format';
import { ordersService } from '../services/orders';

function makeInPersonKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `inperson-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function OrderDetailPage() {
  const { id } = useParams();
  const orderId = Number(id);
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();

  const isAdminOrManager = user?.role === 'ADMIN' || user?.role === 'MANAGER';
  const isDispatcher = user?.role === 'DISPATCHER';

  const [deliveryNote, setDeliveryNote] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [paymentOverride, setPaymentOverride] = useState(false);
  const [paymentOverrideReason, setPaymentOverrideReason] = useState('');

  // Decline / cancel modal
  const [declineOpen, setDeclineOpen] = useState(false);
  const [declineReason, setDeclineReason] = useState('');
  const [refundArranged, setRefundArranged] = useState(false);
  const [declineError, setDeclineError] = useState<string | null>(null);

  // Verify payment modal
  const [verifyTarget, setVerifyTarget] = useState<PaymentTransactionItem | null>(null);
  const [amountReceivedKsh, setAmountReceivedKsh] = useState('');
  const [verifyError, setVerifyError] = useState<string | null>(null);

  // Reject payment modal
  const [rejectTarget, setRejectTarget] = useState<PaymentTransactionItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState<string | null>(null);

  // In-person payment form
  const [inPersonMethod, setInPersonMethod] = useState<'CASH' | 'MPESA_MANUAL'>('CASH');
  const [inPersonAmountKsh, setInPersonAmountKsh] = useState('');
  const [inPersonRef, setInPersonRef] = useState('');
  const [inPersonError, setInPersonError] = useState<string | null>(null);
  const inPersonKeyRef = useRef<string>(makeInPersonKey());

  const orderQuery = useQuery({
    queryKey: ['internal-order', orderId],
    queryFn: () => ordersService.getInternal(orderId),
    enabled: Number.isInteger(orderId) && orderId > 0,
  });

  useEffect(() => {
    if (orderQuery.data) {
      setDeliveryNote(orderQuery.data.delivery?.proofNotes ?? '');
    }
  }, [orderQuery.data]);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['internal-order', orderId] });
    void queryClient.invalidateQueries({ queryKey: ['internal-orders'] });
  };

  const transitionMutation = useMutation({
    mutationFn: (payload: {
      toStatus: OrderStatus;
      reason?: string;
      deliveryNote?: string;
      refundArranged?: boolean;
      paymentOverride?: boolean;
      paymentOverrideReason?: string;
    }) => ordersService.transitionStatus(orderId, payload),
    onSuccess: (updated) => {
      setActionError(null);
      setDeclineOpen(false);
      setDeclineReason('');
      setRefundArranged(false);
      setPaymentOverride(false);
      setPaymentOverrideReason('');
      queryClient.setQueryData(['internal-order', orderId], updated);
      invalidate();
      toast.show('Order status updated');
    },
    onError: (err) => {
      const msg = err instanceof ApiError ? err.message : 'Could not update order.';
      setActionError(msg);
      setDeclineError(msg);
      toast.show(msg, 'error');
    },
  });

  const verifyMutation = useMutation({
    mutationFn: ({ paymentId, amountReceivedMinor }: { paymentId: number; amountReceivedMinor: number }) =>
      ordersService.verifyPayment(orderId, paymentId, { amountReceivedMinor }),
    onSuccess: (res) => {
      setVerifyError(null);
      setVerifyTarget(null);
      queryClient.setQueryData(['internal-order', orderId], res.order);
      invalidate();
      toast.show('Payment verified');
    },
    onError: (err) => {
      setVerifyError(err instanceof ApiError ? err.message : 'Could not verify payment.');
    },
  });

  const rejectMutation = useMutation({
    mutationFn: ({ paymentId, reason }: { paymentId: number; reason: string }) =>
      ordersService.rejectPayment(orderId, paymentId, { reason }),
    onSuccess: (updated) => {
      setRejectError(null);
      setRejectTarget(null);
      setRejectReason('');
      queryClient.setQueryData(['internal-order', orderId], updated);
      invalidate();
      toast.show('Payment rejected');
    },
    onError: (err) => {
      setRejectError(err instanceof ApiError ? err.message : 'Could not reject payment.');
    },
  });

  const recordInPersonMutation = useMutation({
    mutationFn: (payload: { method: 'CASH' | 'MPESA_MANUAL'; amountMinor: number; externalRef?: string; idempotencyKey: string }) =>
      ordersService.recordInPersonPayment(orderId, payload),
    onSuccess: (res) => {
      setInPersonError(null);
      setInPersonAmountKsh('');
      setInPersonRef('');
      inPersonKeyRef.current = makeInPersonKey();
      queryClient.setQueryData(['internal-order', orderId], res.order);
      invalidate();
      toast.show('In-person payment recorded');
    },
    onError: (err) => {
      setInPersonError(err instanceof ApiError ? err.message : 'Could not record payment.');
    },
  });

  if (!Number.isInteger(orderId) || orderId <= 0) {
    return (
      <Panel>
        <EmptyState
          title="Invalid order"
          description="Check the order link and return to the orders queue."
          action={
            <Link to="/orders" className="text-label-md font-semibold text-pine underline">
              Back to orders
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
          Loading order...
        </p>
      </Panel>
    );
  }

  if (orderQuery.isError || !orderQuery.data) {
    return (
      <Panel className="p-xl">
        <EmptyState
          title="Order not found"
          description="Could not load this order."
          action={
            <Link to="/orders" className="text-label-md font-semibold text-pine underline">
              Back to orders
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

  const isExpiredOrCancelled =
    order.status === 'EXPIRED' || order.status === 'CANCELLED' || order.status === 'REFUNDED';
  const isDelivered = order.status === 'DELIVERED' || order.status === 'COMPLETED';
  const hasVerifiedPayment = order.verifiedPaidMinor > 0;

  function handleInPersonSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = Number(inPersonAmountKsh);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setInPersonError('Enter a valid amount in KSh.');
      return;
    }
    setInPersonError(null);
    recordInPersonMutation.mutate({
      method: inPersonMethod,
      amountMinor: Math.round(parsed * 100),
      ...(inPersonRef.trim() ? { externalRef: inPersonRef.trim() } : {}),
      idempotencyKey: inPersonKeyRef.current,
    });
  }

  return (
    <div className="flex flex-col gap-lg">
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <Link
          to="/orders"
          className="inline-flex min-h-[44px] items-center gap-xs rounded-control border border-border bg-white px-4 py-2 text-label-md font-semibold text-pine hover:bg-surface-subtle"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to orders
        </Link>
      </div>

      {order.status === 'EXPIRED' ? (
        <div role="alert" className="rounded-panel border border-amber bg-amber-tint p-md text-body-md font-medium text-ink">
          Order expired. Contact the customer.
        </div>
      ) : null}

      <Panel className="p-lg">
        <div className="flex flex-col gap-md sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-page-title font-bold text-ink">{order.orderNumber}</h1>
            <p className="mt-xs text-body-md text-ink-muted">
              {order.customerName} · {formatDate(order.createdAt.slice(0, 10))} ·{' '}
              {isPickup ? 'Farm pickup' : 'Farm delivery'}
            </p>
            {order.overpaidMinor > 0 ? (
              <p className="mt-xs inline-flex items-center gap-xs rounded-control border border-amber bg-amber-tint px-sm py-xs text-label-sm font-semibold text-ink">
                <AlertTriangle className="h-4 w-4 text-grain-amber" aria-hidden="true" />
                Overpaid by {formatKsh(order.overpaidMinor)}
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

      {actionError ? (
        <p role="alert" className="rounded-control border border-brick bg-brick-tint px-md py-sm text-body-md text-brick-text">
          {actionError}
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-lg lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
        <div className="flex flex-col gap-lg">
          {/* Items */}
          <Panel title="Order items" flush>
            <ul className="divide-y divide-border">
              {order.items.map((it) => (
                <li key={it.id} className="flex items-start justify-between gap-sm px-lg py-md">
                  <div>
                    <p className="text-body-medium font-medium text-ink">{it.nameSnapshot}</p>
                    <p className="text-body-sm text-ink-muted">
                      {it.quantityUnits} × {formatKsh(it.unitPriceMinorSnapshot)} per {it.saleUnitLabelSnapshot}
                    </p>
                  </div>
                  <span className="font-semibold tabular-nums text-ink">{formatKsh(it.lineTotalMinor)}</span>
                </li>
              ))}
            </ul>
            <dl className="flex flex-col gap-xs border-t border-border bg-surface-subtle px-lg py-md text-body-md">
              <div className="flex justify-between">
                <dt className="text-ink-muted">Total</dt>
                <dd className="font-bold tabular-nums text-pine">{formatKsh(order.totalMinor)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-muted">Verified paid</dt>
                <dd className="font-semibold tabular-nums text-ink">{formatKsh(order.verifiedPaidMinor)}</dd>
              </div>
            </dl>
          </Panel>

          {/* Reported & Verified Payments */}
          <Panel title="Payments" className="p-lg">
            {order.payments.length === 0 ? (
              <p className="text-body-sm text-ink-muted">No payments reported or recorded yet.</p>
            ) : (
              <ul className="divide-y divide-border">
                {order.payments.map((p) => {
                  const hasMismatch = p.status === 'PENDING' && p.amountMinor !== order.totalMinor;
                  return (
                    <li key={p.id} className="flex flex-col gap-sm py-md first:pt-0 last:pb-0">
                      <div className="flex flex-wrap items-start justify-between gap-sm">
                        <div>
                          <p className="font-mono text-body-md font-semibold text-ink">
                            {p.externalRef ?? p.method}
                          </p>
                          <p className="text-body-sm text-ink-muted">
                            {formatKsh(p.amountMinor)} · {p.status} · {formatDateTime(p.createdAt)}
                          </p>
                          {order.customerPhone || p.payerPhone ? (
                            <p className="mt-xs text-label-sm text-ink-muted">
                              {order.customerPhone ? `Customer phone: ${order.customerPhone}` : ''}
                              {order.customerPhone && p.payerPhone ? ' · ' : ''}
                              {p.payerPhone ? `Payer phone: ${p.payerPhone}` : ''}
                            </p>
                          ) : null}
                          {p.failureReason ? (
                            <p className="mt-xs text-label-sm text-brick-text">Rejected: {p.failureReason}</p>
                          ) : null}
                        </div>

                        {isAdminOrManager && p.status === 'VERIFIED' && !isExpiredOrCancelled ? (
                          <Button
                            variant="secondary"
                            onClick={() => {
                              setRejectTarget(p);
                              setRejectReason('');
                              setRejectError(null);
                            }}
                          >
                            Void payment
                          </Button>
                        ) : null}

                        {isAdminOrManager && p.status === 'PENDING' && !isExpiredOrCancelled ? (
                          <div className="flex flex-wrap gap-sm">
                            <Button
                              onClick={() => {
                                setVerifyTarget(p);
                                setAmountReceivedKsh(String(p.amountMinor / 100));
                                setVerifyError(null);
                              }}
                            >
                              Mark as paid
                            </Button>
                            <Button
                              variant="secondary"
                              onClick={() => {
                                setRejectTarget(p);
                                setRejectReason('');
                                setRejectError(null);
                              }}
                            >
                              Reject
                            </Button>
                          </div>
                        ) : null}
                      </div>

                      {hasMismatch ? (
                        <p className="inline-flex items-center gap-xs rounded-control border border-amber bg-amber-tint px-sm py-xs text-label-sm font-medium text-ink">
                          <AlertTriangle className="h-4 w-4 text-grain-amber" aria-hidden="true" />
                          Amount mismatch: reported {formatKsh(p.amountMinor)} vs order total {formatKsh(order.totalMinor)}
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}

            {isAdminOrManager && !isExpiredOrCancelled ? (
              <form noValidate onSubmit={handleInPersonSubmit} className="mt-lg flex flex-col gap-md border-t border-border pt-lg">
                <h3 className="text-section-title text-ink">Record in-person payment</h3>
                <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
                  <SelectField
                    label="Method"
                    value={inPersonMethod}
                    options={[
                      { value: 'CASH', label: 'Cash' },
                      { value: 'MPESA_MANUAL', label: 'M-Pesa at pickup' },
                    ]}
                    onChange={(e) => setInPersonMethod(e.target.value as 'CASH' | 'MPESA_MANUAL')}
                  />
                  <TextField
                    label="In-person amount (KSh)"
                    type="number"
                    min={1}
                    step="0.01"
                    value={inPersonAmountKsh}
                    onChange={(e) => setInPersonAmountKsh(e.target.value)}
                  />
                </div>
                <TextField
                  label="Reference (optional)"
                  value={inPersonRef}
                  placeholder="Receipt or M-Pesa code"
                  onChange={(e) => setInPersonRef(e.target.value)}
                />
                {(() => {
                  const parsed = Number(inPersonAmountKsh);
                  if (!Number.isFinite(parsed) || parsed <= 0) return null;
                  const projected = order.verifiedPaidMinor + Math.round(parsed * 100);
                  if (projected <= order.totalMinor) return null;
                  return (
                    <p
                      role="alert"
                      className="inline-flex items-center gap-xs rounded-control border border-amber bg-amber-tint px-sm py-xs text-label-sm font-medium text-ink"
                    >
                      <AlertTriangle className="h-4 w-4 shrink-0 text-grain-amber" aria-hidden="true" />
                      Overpayment warning: this brings verified paid to {formatKsh(projected)}, which is{' '}
                      {formatKsh(projected - order.totalMinor)} above the order total of {formatKsh(order.totalMinor)}.
                    </p>
                  );
                })()}
                {inPersonError ? (
                  <p role="alert" className="text-body-sm text-brick-text">
                    {inPersonError}
                  </p>
                ) : null}
                <div>
                  <Button type="submit" variant="secondary" disabled={recordInPersonMutation.isPending}>
                    {recordInPersonMutation.isPending ? 'Recording...' : 'Record payment'}
                  </Button>
                </div>
              </form>
            ) : null}
          </Panel>
        </div>

        {/* Actions & Fulfilment */}
        <div className="flex flex-col gap-lg">
          <Panel title="Order actions" className="p-lg">
            <div className="flex flex-col gap-md">
              {isAdminOrManager && order.status === 'PENDING_PAYMENT' ? (
                <Button
                  disabled={transitionMutation.isPending}
                  onClick={() => transitionMutation.mutate({ toStatus: 'CONFIRMED' })}
                >
                  Confirm order
                </Button>
              ) : null}

              {!isExpiredOrCancelled && !isDelivered ? (
                <>
                  <TextField
                    label="Delivery / pickup note"
                    value={deliveryNote}
                    placeholder="Driver note, gate instructions, or pickup note"
                    onChange={(e) => setDeliveryNote(e.target.value)}
                  />

                  {order.paymentStatus !== 'PAID' && order.status !== 'PENDING_PAYMENT' ? (
                    <div className="rounded-control border border-amber bg-amber-tint p-sm text-body-sm text-ink">
                      <p className="font-medium">
                        Payment required before dispatch or handover. This order is not fully paid.
                      </p>
                      {isAdminOrManager ? (
                        <div className="mt-sm flex flex-col gap-xs">
                          <label className="flex items-start gap-sm text-body-sm text-ink">
                            <input
                              type="checkbox"
                              className="mt-1"
                              checked={paymentOverride}
                              onChange={(e) => setPaymentOverride(e.target.checked)}
                            />
                            <span>Override payment check (Admin/Manager)</span>
                          </label>
                          {paymentOverride ? (
                            <TextField
                              label="Override reason"
                              value={paymentOverrideReason}
                              placeholder="Reason for dispatching or handing over before full payment"
                              onChange={(e) => setPaymentOverrideReason(e.target.value)}
                            />
                          ) : null}
                        </div>
                      ) : (
                        <p className="mt-xs text-label-sm text-ink-muted">
                          Only an Admin or Manager can override this requirement.
                        </p>
                      )}
                    </div>
                  ) : null}

                  {(() => {
                    const needsPayment = order.paymentStatus !== 'PAID';
                    const canDispatch =
                      !needsPayment ||
                      (isAdminOrManager && paymentOverride && paymentOverrideReason.trim().length >= 3);
                    const overridePayload =
                      needsPayment && isAdminOrManager && paymentOverride
                        ? { paymentOverride: true, paymentOverrideReason: paymentOverrideReason.trim() }
                        : {};

                    return (
                      <>
                        {isAdminOrManager && (order.status === 'CONFIRMED' || order.status === 'PREPARING') ? (
                          <Button
                            variant="secondary"
                            disabled={transitionMutation.isPending || !canDispatch}
                            onClick={() =>
                              transitionMutation.mutate({
                                toStatus: 'READY_FOR_DISPATCH',
                                deliveryNote,
                                ...overridePayload,
                              })
                            }
                          >
                            {isPickup ? 'Mark ready for collection' : 'Mark ready for dispatch'}
                          </Button>
                        ) : null}

                        {(isAdminOrManager || isDispatcher) &&
                        (order.status === 'CONFIRMED' ||
                          order.status === 'PREPARING' ||
                          order.status === 'READY_FOR_DISPATCH') ? (
                          !isPickup &&
                          order.delivery?.deliveryMode === 'PARCEL' &&
                          order.delivery.status !== 'HANDED_TO_CARRIER' ? (
                            <p className="self-center text-body-sm text-ink-muted">
                              Hand this parcel to a carrier on{' '}
                              <Link to="/deliveries" className="font-medium text-pine underline">
                                Deliveries
                              </Link>{' '}
                              to mark it dispatched.
                            </p>
                          ) : (
                            <Button
                              variant="secondary"
                              disabled={transitionMutation.isPending || !canDispatch}
                              onClick={() =>
                                transitionMutation.mutate({
                                  toStatus: 'DISPATCHED',
                                  deliveryNote,
                                  ...overridePayload,
                                })
                              }
                            >
                              {isPickup ? 'Mark ready for collection' : 'Mark dispatched'}
                            </Button>
                          )
                        ) : null}

                        {(isAdminOrManager || isDispatcher) &&
                        (order.status === 'READY_FOR_DISPATCH' || order.status === 'DISPATCHED') ? (
                          <Button
                            disabled={transitionMutation.isPending || !canDispatch}
                            onClick={() =>
                              transitionMutation.mutate({
                                toStatus: 'DELIVERED',
                                deliveryNote,
                                ...overridePayload,
                              })
                            }
                          >
                            {isPickup ? 'Mark collected' : 'Mark delivered'}
                          </Button>
                        ) : null}
                      </>
                    );
                  })()}
                </>
              ) : null}

              {isAdminOrManager && !isExpiredOrCancelled && !isDelivered ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setDeclineError(null);
                    setDeclineOpen(true);
                  }}
                >
                  Decline / cancel order
                </Button>
              ) : null}
            </div>
          </Panel>

          <Panel title="Delivery details" className="p-lg">
            <dl className="flex flex-col gap-sm text-body-sm">
              <div>
                <dt className="text-label-sm text-ink-muted">Fulfilment</dt>
                <dd className="text-ink">{isPickup ? 'Farm pickup' : 'Farm delivery'}</dd>
              </div>
              {order.deliveryZoneName ? (
                <div>
                  <dt className="text-label-sm text-ink-muted">Zone</dt>
                  <dd className="text-ink">{order.deliveryZoneName}</dd>
                  {order.deliveryZoneDescription ? (
                    <dd className="mt-xs text-body-sm text-ink-muted">{order.deliveryZoneDescription}</dd>
                  ) : null}
                </div>
              ) : null}
              {order.deliveryAddress ? (
                <div>
                  <dt className="text-label-sm text-ink-muted">Address</dt>
                  <dd className="text-ink">{order.deliveryAddress}</dd>
                </div>
              ) : null}
              {order.deliveryPhone ? (
                <div>
                  <dt className="text-label-sm text-ink-muted">Phone</dt>
                  <dd className="text-ink">{order.deliveryPhone}</dd>
                </div>
              ) : null}
              {order.notes ? (
                <div>
                  <dt className="text-label-sm text-ink-muted">Customer notes</dt>
                  <dd className="text-ink">{order.notes}</dd>
                </div>
              ) : null}
            </dl>
          </Panel>
        </div>
      </div>

      {/* Mark as paid Modal */}
      <Modal
        open={Boolean(verifyTarget)}
        onClose={() => setVerifyTarget(null)}
        title="Mark as paid"
        description={`Confirm payment ${verifyTarget?.externalRef ?? ''} for ${order.orderNumber}.`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setVerifyTarget(null)}>
              Cancel
            </Button>
            <Button
              disabled={verifyMutation.isPending}
              onClick={() => {
                const parsed = Number(amountReceivedKsh);
                if (!Number.isFinite(parsed) || parsed <= 0) {
                  setVerifyError('Enter a valid amount in KSh.');
                  return;
                }
                setVerifyError(null);
                verifyMutation.mutate({
                  paymentId: verifyTarget!.id,
                  amountReceivedMinor: Math.round(parsed * 100),
                });
              }}
            >
              {verifyMutation.isPending ? 'Saving...' : 'Confirm mark as paid'}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-md">
          <dl className="grid grid-cols-1 gap-xs rounded-control border border-border bg-surface-subtle p-sm text-body-sm sm:grid-cols-3">
            <div>
              <dt className="text-label-sm text-ink-muted">Code</dt>
              <dd className="font-mono font-semibold text-ink">{verifyTarget?.externalRef ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-label-sm text-ink-muted">Reported amount</dt>
              <dd className="font-semibold tabular-nums text-ink">
                {verifyTarget ? formatKsh(verifyTarget.amountMinor) : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-label-sm text-ink-muted">Customer phone</dt>
              <dd className="text-ink">{order.customerPhone ?? '—'}</dd>
            </div>
          </dl>
          <TextField
            label="Amount received (KSh)"
            type="number"
            min={1}
            step="0.01"
            value={amountReceivedKsh}
            error={verifyError ?? undefined}
            onChange={(e) => setAmountReceivedKsh(e.target.value)}
          />
          {(() => {
            const parsed = Number(amountReceivedKsh);
            if (!Number.isFinite(parsed) || parsed <= 0) return null;
            const projected = order.verifiedPaidMinor + Math.round(parsed * 100);
            if (projected <= order.totalMinor) return null;
            return (
              <p
                role="alert"
                className="inline-flex items-center gap-xs rounded-control border border-amber bg-amber-tint px-sm py-xs text-label-sm font-medium text-ink"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 text-grain-amber" aria-hidden="true" />
                Overpayment warning: this brings verified paid to {formatKsh(projected)}, which is{' '}
                {formatKsh(projected - order.totalMinor)} above the order total of {formatKsh(order.totalMinor)}.
              </p>
            );
          })()}
        </div>
      </Modal>

      {/* Reject / Void Payment Modal */}
      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title={rejectTarget?.status === 'VERIFIED' ? 'Void verified payment' : 'Reject payment'}
        description={
          rejectTarget?.status === 'VERIFIED'
            ? `Void verified payment ${rejectTarget?.externalRef ?? ''}. The linked finance entry will be voided and the order payment status recalculated.`
            : `Reject reported payment ${rejectTarget?.externalRef ?? ''}.`
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setRejectTarget(null)}>
              Cancel
            </Button>
            <Button
              disabled={rejectMutation.isPending}
              onClick={() => {
                if (rejectReason.trim().length < 3) {
                  setRejectError(
                    rejectTarget?.status === 'VERIFIED'
                      ? 'Enter a reason for voiding (at least 3 characters).'
                      : 'Enter a rejection reason (at least 3 characters).',
                  );
                  return;
                }
                setRejectError(null);
                rejectMutation.mutate({
                  paymentId: rejectTarget!.id,
                  reason: rejectReason.trim(),
                });
              }}
            >
              {rejectMutation.isPending
                ? rejectTarget?.status === 'VERIFIED'
                  ? 'Voiding...'
                  : 'Rejecting...'
                : rejectTarget?.status === 'VERIFIED'
                  ? 'Confirm void'
                  : 'Confirm reject'}
            </Button>
          </>
        }
      >
        <TextField
          label={rejectTarget?.status === 'VERIFIED' ? 'Reason for voiding' : 'Rejection reason'}
          value={rejectReason}
          error={rejectError ?? undefined}
          placeholder={
            rejectTarget?.status === 'VERIFIED'
              ? 'e.g. Duplicate payment recorded in error'
              : 'e.g. M-Pesa code not received'
          }
          onChange={(e) => setRejectReason(e.target.value)}
        />
      </Modal>

      {/* Decline / Cancel Modal */}
      <Modal
        open={declineOpen}
        onClose={() => setDeclineOpen(false)}
        title="Decline / cancel order"
        description={`Cancel ${order.orderNumber}.`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeclineOpen(false)}>
              Keep order
            </Button>
            <Button
              disabled={transitionMutation.isPending}
              onClick={() => {
                if (declineReason.trim().length < 3) {
                  setDeclineError('Enter a reason (at least 3 characters).');
                  return;
                }
                if (hasVerifiedPayment && !refundArranged) {
                  setDeclineError('Confirm that a refund has been arranged before cancelling.');
                  return;
                }
                setDeclineError(null);
                transitionMutation.mutate({
                  toStatus: 'CANCELLED',
                  reason: declineReason.trim(),
                  ...(hasVerifiedPayment ? { refundArranged: true } : {}),
                });
              }}
            >
              {transitionMutation.isPending ? 'Cancelling...' : 'Confirm decline'}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-md">
          {hasVerifiedPayment ? (
            <div className="rounded-control border border-amber bg-amber-tint p-md text-body-sm text-ink">
              <p className="font-semibold">This order has verified payment(s) ({formatKsh(order.verifiedPaidMinor)}).</p>
              <label className="mt-sm flex items-center gap-sm">
                <input
                  type="checkbox"
                  checked={refundArranged}
                  onChange={(e) => setRefundArranged(e.target.checked)}
                />
                <span>Refund arranged with customer</span>
              </label>
            </div>
          ) : null}
          <TextField
            label="Reason"
            value={declineReason}
            error={declineError ?? undefined}
            placeholder="e.g. Out of stock or customer requested cancellation"
            onChange={(e) => setDeclineReason(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
}
