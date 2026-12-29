import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatKsh, type FulfilmentMethod, type OrderDetail } from '@ziwani/shared';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button, EmptyState, Panel, SelectField, StatusDot, TextField } from '../components';
import { useAuth } from '../features/auth/AuthContext';
import { getCustomerOrderStatusDisplay, getCustomerPaymentStatusDisplay } from '../features/catalogue/orderStatusLabels';
import { MpesaPaymentInstructions } from '../features/catalogue/MpesaPaymentInstructions';
import { ReportPaymentCodeForm } from '../features/catalogue/ReportPaymentCodeForm';
import { ApiError } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { siteConfig } from '../lib/siteConfig';
import { cartService } from '../services/cart';
import { ordersService } from '../services/orders';

function makeIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ord-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function CheckoutPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const idempotencyKeyRef = useRef<string>(makeIdempotencyKey());

  const [fulfilmentMethod, setFulfilmentMethod] = useState<FulfilmentMethod>('FARM_DELIVERY');
  const [deliveryZoneId, setDeliveryZoneId] = useState<string>('');
  const [deliveryAddress, setDeliveryAddress] = useState(user?.address ?? '');
  const [deliveryPhone, setDeliveryPhone] = useState(user?.phone ?? '');
  const [notes, setNotes] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmedOrder, setConfirmedOrder] = useState<OrderDetail | null>(null);

  const cartQuery = useQuery({
    queryKey: ['customer-cart'],
    queryFn: cartService.get,
    enabled: !confirmedOrder,
  });

  const zonesQuery = useQuery({
    queryKey: ['customer-delivery-zones'],
    queryFn: ordersService.listDeliveryZones,
    enabled: !confirmedOrder,
  });

  useEffect(() => {
    if (zonesQuery.isSuccess && (zonesQuery.data?.length ?? 0) === 0) {
      setFulfilmentMethod('FARM_COLLECTION');
    }
  }, [zonesQuery.isSuccess, zonesQuery.data]);

  useEffect(() => {
    if (user?.address) {
      setDeliveryAddress((prev) => (prev.trim() === '' ? user.address ?? '' : prev));
    }
  }, [user?.address]);

  const placeOrder = useMutation({
    mutationFn: ordersService.checkout,
    onSuccess: (res) => {
      setSubmitError(null);
      setConfirmedOrder(res.order);
      void queryClient.invalidateQueries({ queryKey: ['customer-cart'] });
      void queryClient.invalidateQueries({ queryKey: ['customer-orders'] });
    },
    onError: (err) => {
      setSubmitError(err instanceof ApiError ? err.message : 'Could not place order. Please try again.');
    },
  });

  if (confirmedOrder) {
    const orderStatus = getCustomerOrderStatusDisplay(confirmedOrder.status, confirmedOrder.fulfilmentMethod);
    const payStatus = getCustomerPaymentStatusDisplay(
      confirmedOrder.paymentStatus,
      confirmedOrder.hasReportedPayment,
    );
    return (
      <div className="flex flex-col gap-lg">
        <Panel className="p-lg sm:p-xl">
          <div className="flex flex-col gap-md">
            <div className="flex items-center gap-sm text-pine">
              <CheckCircle2 className="h-6 w-6 shrink-0" aria-hidden="true" />
              <h1 className="text-page-title font-bold text-pine">Order placed</h1>
            </div>

            <dl className="grid grid-cols-1 gap-md rounded-control border border-border bg-paper p-md sm:grid-cols-4">
              <div>
                <dt className="text-label-sm text-ink-muted">Order number</dt>
                <dd className="mt-xs text-section-title font-bold text-ink">{confirmedOrder.orderNumber}</dd>
              </div>
              <div>
                <dt className="text-label-sm text-ink-muted">Total</dt>
                <dd className="mt-xs text-section-title font-bold tabular-nums text-pine">
                  {formatKsh(confirmedOrder.totalMinor)}
                </dd>
              </div>
              <div>
                <dt className="text-label-sm text-ink-muted">Status</dt>
                <dd className="mt-xs">
                  <StatusDot tone={orderStatus.tone} label={orderStatus.label} />
                </dd>
              </div>
              <div>
                <dt className="text-label-sm text-ink-muted">Payment</dt>
                <dd className="mt-xs">
                  <StatusDot tone={payStatus.tone} hollow={payStatus.hollow} label={payStatus.label} />
                </dd>
              </div>
            </dl>

            {confirmedOrder.reservationExpiresAt ? (
              <p className="text-body-md font-medium text-ink">
                Pay by {formatDateTime(confirmedOrder.reservationExpiresAt)}
              </p>
            ) : null}

            {confirmedOrder.deliveryZoneName ? (
              <div className="rounded-control border border-border bg-surface-subtle p-md text-body-sm">
                <p className="font-semibold text-ink">Delivery zone: {confirmedOrder.deliveryZoneName}</p>
                {confirmedOrder.deliveryFeeMinor > 0 ? (
                  <p className="mt-xs font-medium text-ink">
                    Transport fee: {formatKsh(confirmedOrder.deliveryFeeMinor)}
                  </p>
                ) : null}
                {confirmedOrder.deliveryZoneDescription ? (
                  <p className="mt-xs text-ink-muted">{confirmedOrder.deliveryZoneDescription}</p>
                ) : null}
              </div>
            ) : null}

            <MpesaPaymentInstructions amountMinor={confirmedOrder.totalMinor} />

            {confirmedOrder.paymentStatus !== 'PAID' ? (
              <div className="rounded-control border border-border bg-white p-md">
                <h2 className="mb-sm text-section-title text-ink">Submit payment code</h2>
                <ReportPaymentCodeForm order={confirmedOrder} onOrderUpdated={setConfirmedOrder} />
              </div>
            ) : null}

            <div className="flex flex-wrap gap-sm pt-sm">
              <Link
                to={`/home/orders/${confirmedOrder.id}`}
                className="inline-flex min-h-[44px] items-center justify-center rounded-control bg-pine px-4 py-2 text-label-md font-semibold text-white hover:bg-pine-hover"
              >
                View order details
              </Link>
              <Link
                to="/home/orders"
                className="inline-flex min-h-[44px] items-center justify-center rounded-control border border-border bg-white px-4 py-2 text-label-md font-semibold text-ink hover:bg-surface-subtle"
              >
                View all orders
              </Link>
            </div>
          </div>
        </Panel>
      </div>
    );
  }

  if (cartQuery.isLoading || zonesQuery.isLoading) {
    return (
      <Panel className="p-xl">
        <p className="text-center text-body-md text-ink-muted" role="status">
          Loading checkout...
        </p>
      </Panel>
    );
  }

  if (cartQuery.isError || !cartQuery.data) {
    return (
      <Panel className="p-xl">
        <EmptyState
          title="Could not load your cart"
          description="Please check your connection and try again."
          action={
            <Button variant="secondary" onClick={() => void cartQuery.refetch()}>
              Retry
            </Button>
          }
        />
      </Panel>
    );
  }

  const cart = cartQuery.data;
  if (cart.items.length === 0) {
    return (
      <Panel>
        <EmptyState
          title="Your cart is empty"
          description="Add products to your cart before checking out."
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
    );
  }

  const zones = (zonesQuery.data ?? []).filter(
    (z) => z.isActive && z.feeMinor !== null && z.feeMinor >= 0,
  );
  const hasActiveZones = zones.length > 0;
  const selectedZone = zones.find((z) => String(z.id) === deliveryZoneId);
  const totalMinor = cart.subtotalMinor;

  function validateAndSubmit(e: FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (fulfilmentMethod === 'FARM_DELIVERY') {
      if (!deliveryZoneId || !selectedZone) {
        errs.deliveryZoneId = 'Select a delivery zone.';
      } else if (selectedZone.feeMinor === null || selectedZone.feeMinor < 0) {
        errs.deliveryZoneId = 'Delivery fee for this zone is not configured yet. Choose another zone or farm pickup.';
      }
      if (deliveryAddress.trim().length < 3) errs.deliveryAddress = 'Enter a delivery address or landmark.';
      if (!/^\+?[0-9][0-9 ()-]{6,19}$/.test(deliveryPhone.trim())) {
        errs.deliveryPhone = 'Enter a valid contact phone number.';
      }
    }
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmitError(null);
    placeOrder.mutate({
      fulfilmentMethod,
      paymentMethod: 'MPESA_MANUAL',
      ...(fulfilmentMethod === 'FARM_DELIVERY'
        ? {
            deliveryZoneId: Number(deliveryZoneId),
            deliveryAddress: deliveryAddress.trim(),
            deliveryPhone: deliveryPhone.trim(),
          }
        : {}),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      idempotencyKey: idempotencyKeyRef.current,
    });
  }

  return (
    <div className="flex flex-col gap-lg">
      <div className="flex flex-wrap items-center justify-between gap-sm border-b border-border pb-md">
        <div>
          <h1 className="text-page-title font-bold text-pine">Checkout</h1>
          <p className="mt-xs text-body-md text-ink-muted">
            Choose delivery or farm pickup and confirm your order.
          </p>
        </div>
        <Link
          to="/home/cart"
          className="inline-flex min-h-[44px] items-center gap-xs rounded-control border border-border bg-white px-4 py-2 text-label-md font-semibold text-ink hover:bg-surface-subtle"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to cart
        </Link>
      </div>

      <form noValidate onSubmit={validateAndSubmit} className="grid grid-cols-1 gap-lg lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <div className="flex flex-col gap-lg">
          {/* Section 1: Delivery */}
          <Panel title="1. Delivery" className="p-lg">
            <div className="flex flex-col gap-md">
              <div className="flex flex-wrap gap-sm" role="group" aria-label="Fulfilment method">
                {(
                  [
                    ['FARM_DELIVERY', 'Delivery'],
                    ['FARM_COLLECTION', 'Farm pickup'],
                  ] as const
                ).map(([method, label]) => {
                  const selected = fulfilmentMethod === method;
                  const disabled = method === 'FARM_DELIVERY' && !hasActiveZones;
                  return (
                    <button
                      key={method}
                      type="button"
                      disabled={disabled}
                      aria-pressed={selected}
                      onClick={() => {
                        setFulfilmentMethod(method);
                        setFieldErrors({});
                      }}
                      className={`inline-flex min-h-[44px] items-center rounded-control border px-4 py-2 text-label-md font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                        selected
                          ? 'border-pine bg-pine text-white'
                          : 'border-border bg-white text-ink hover:bg-surface-subtle'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              {!hasActiveZones ? (
                <p
                  role="status"
                  className="rounded-control border border-border bg-surface-subtle p-md text-body-sm text-ink-muted"
                >
                  Delivery is not available right now. Choose farm pickup or call the farm on {siteConfig.phone}.
                </p>
              ) : null}

              {fulfilmentMethod === 'FARM_DELIVERY' ? (
                <div className="grid grid-cols-1 gap-md">
                  <SelectField
                    label="Delivery zone"
                    value={deliveryZoneId}
                    error={fieldErrors.deliveryZoneId}
                    options={[
                      { value: '', label: 'Select delivery zone' },
                      ...zones.map((z) => {
                        const modeLabel = z.deliveryMode === 'PARCEL' ? 'Parcel to stage' : 'Boda to door';
                        const feeLabel =
                          z.feeMinor === null || z.feeMinor < 0
                            ? 'Fee awaiting configuration'
                            : z.feeMinor === 0
                              ? 'Free'
                              : formatKsh(z.feeMinor);
                        return {
                          value: String(z.id),
                          label: `${z.name} — ${modeLabel}, ${feeLabel}`,
                        };
                      }),
                    ]}
                    onChange={(e) => setDeliveryZoneId(e.target.value)}
                  />
                  {selectedZone?.description ? (
                    <p className="text-body-sm text-ink-muted">{selectedZone.description}</p>
                  ) : null}
                  <TextField
                    label="Delivery address, landmark or stage"
                    value={deliveryAddress}
                    placeholder="Estate, road, landmark, or matatu/shuttle stage"
                    error={fieldErrors.deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                  />
                  <TextField
                    label="Contact phone"
                    type="tel"
                    value={deliveryPhone}
                    placeholder="+2547..."
                    error={fieldErrors.deliveryPhone}
                    onChange={(e) => setDeliveryPhone(e.target.value)}
                  />
                </div>
              ) : (
                <p className="rounded-control border border-border bg-surface-subtle p-md text-body-sm text-ink-muted">
                  Collect your order directly from {siteConfig.farmName}, {siteConfig.location}.
                </p>
              )}

              <div className="flex flex-col gap-sm border-t border-border pt-md">
                <div>
                  <p className="text-label-sm text-ink-muted">Payment method</p>
                  <p className="mt-xs text-body-md font-semibold text-ink">M-Pesa, Pochi la Biashara</p>
                </div>
                <MpesaPaymentInstructions amountMinor={totalMinor} />
              </div>
            </div>
          </Panel>

          {/* Section 2: Notes */}
          <Panel title="2. Notes (optional)" className="p-lg">
            <label htmlFor="checkout-notes" className="block text-label-md font-medium text-ink">
              Order notes
            </label>
            <textarea
              id="checkout-notes"
              rows={3}
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Preferred pickup time or delivery instructions"
              className="mt-xs w-full rounded-control border border-border bg-white p-3 text-body-md text-ink placeholder:text-ink-subtle focus:border-pine focus:outline-none focus:ring-2 focus:ring-pine/20"
            />
          </Panel>
        </div>

        {/* Section 3: Order summary */}
        <Panel title="3. Order summary" className="p-lg">
          <ul className="divide-y divide-border">
            {cart.items.map((item) => (
              <li key={item.id} className="flex items-start justify-between gap-sm py-sm text-body-sm">
                <div className="min-w-0">
                  <p className="font-medium text-ink">{item.name}</p>
                  <p className="text-ink-muted">
                    {item.quantityUnits} × {formatKsh(item.unitPriceMinor)} ({item.saleUnitLabel})
                  </p>
                </div>
                <span className="shrink-0 font-semibold tabular-nums text-ink">
                  {formatKsh(item.lineTotalMinor)}
                </span>
              </li>
            ))}
          </ul>

          <dl className="mt-md flex flex-col gap-sm border-t border-border pt-md text-body-md">
            <div className="flex items-center justify-between gap-sm">
              <dt className="text-ink-muted">Items subtotal</dt>
              <dd className="font-semibold tabular-nums text-ink">{formatKsh(cart.subtotalMinor)}</dd>
            </div>
            <div className="flex items-center justify-between gap-sm border-t border-border pt-md">
              <dt className="text-section-title font-semibold text-ink">Total (paid to Ziwani)</dt>
              <dd className="text-section-title font-bold tabular-nums text-pine">{formatKsh(totalMinor)}</dd>
            </div>
            {fulfilmentMethod === 'FARM_DELIVERY' ? (
              <div className="flex flex-col gap-xs border-t border-border pt-sm">
                <div className="flex items-center justify-between gap-sm text-body-sm">
                  <dt className="text-ink-muted">Transport fee</dt>
                  <dd className="font-semibold tabular-nums text-ink">
                    {!selectedZone
                      ? 'Choose a zone'
                      : selectedZone.feeMinor === 0
                        ? 'Free'
                        : formatKsh(selectedZone.feeMinor!)}
                  </dd>
                </div>
                {selectedZone?.description ? (
                  <p className="text-label-sm text-ink-muted">{selectedZone.description}</p>
                ) : null}
              </div>
            ) : null}
          </dl>

          {submitError ? (
            <p role="alert" className="mt-md rounded-control border border-brick bg-brick-tint px-md py-sm text-body-sm text-brick-text">
              {submitError}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={placeOrder.isPending}
            className="mt-lg inline-flex min-h-[44px] w-full items-center justify-center rounded-control bg-pine px-4 py-2 text-label-md font-semibold text-white transition-colors hover:bg-pine-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {placeOrder.isPending ? 'Placing order...' : 'Place order'}
          </button>
        </Panel>
      </form>
    </div>
  );
}
