import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatKsh, updateProfileSchema, type ChangePasswordInput, type UpdateProfileInput } from '@ziwani/shared';
import { AlertCircle, ChevronDown, MapPin, RotateCcw, ShoppingBag, ShoppingCart } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import { Button, EmptyState, PageHeader, Panel, Skeleton, StatusDot, TextField, useToast } from '../components';
import { useAuth } from '../features/auth/AuthContext';

function firstNameOf(fullName: string): string {
  const trimmed = fullName.trim();
  return trimmed.split(/\s+/)[0] || trimmed;
}

function deliveryModeLabel(mode: string | undefined): string | null {
  if (mode === 'PARCEL') return 'Parcel to a stage';
  if (mode === 'BODA') return 'Boda delivery to the door';
  return null;
}
import { CatalogueImage } from '../features/catalogue/CatalogueImage';
import {
  getCustomerOrderStatusDisplay,
  getCustomerPaymentStatusDisplay,
} from '../features/catalogue/orderStatusLabels';
import { QuantityStepper } from '../features/catalogue/QuantityStepper';
import { CustomerContactBlock } from '../features/customer/CustomerContactBlock';
import { CustomerFaq } from '../features/customer/CustomerFaq';
import { ApiError } from '../lib/api';
import { formatDate } from '../lib/format';
import { siteConfig } from '../lib/siteConfig';
import { useSlowStart } from '../lib/useSlowStart';
import { authService } from '../services/auth';
import { cartService, mapCartError } from '../services/cart';
import { catalogueService } from '../services/catalogue';
import { notificationsService } from '../services/notifications';
import { ordersService } from '../services/orders';

const STATUS_TONE: Record<string, 'green' | 'amber' | 'brick' | 'grey'> = {
  ACTIVE: 'green',
  PENDING: 'amber',
  REJECTED: 'brick',
  DISABLED: 'grey',
};

const changePasswordFormSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password'),
    newPassword: z.string().min(10, 'Password must be at least 10 characters').max(128),
    confirmPassword: z.string().min(1, 'Confirm your new password'),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    message: 'New passwords do not match.',
    path: ['confirmPassword'],
  });

type ChangePasswordFormValues = z.infer<typeof changePasswordFormSchema>;

export function HomePage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [quantities, setQuantities] = useState<Record<number, number>>({});
  const [addingId, setAddingId] = useState<number | null>(null);
  const [zonesOpen, setZonesOpen] = useState(false);
  const [howItWorksOpen, setHowItWorksOpen] = useState(false);
  const [reorderResult, setReorderResult] = useState<{
    addedCount: number;
    skippedUnavailable: string[];
    failedTransient: string[];
  } | null>(null);

  const ordersQuery = useQuery({
    queryKey: ['customer-orders', 'home'],
    queryFn: () => ordersService.listMine({ page: 1, pageSize: 10 }),
    retry: 1,
  });

  const catalogueQuery = useQuery({
    queryKey: ['customer-catalogue', 'home-popular'],
    queryFn: () => catalogueService.list(),
    retry: 1,
  });

  const zonesQuery = useQuery({
    queryKey: ['customer-delivery-zones'],
    queryFn: ordersService.listDeliveryZones,
    retry: 1,
  });

  const showSlowStart = useSlowStart(
    ordersQuery.isPending || catalogueQuery.isPending || zonesQuery.isPending,
  );

  const addMutation = useMutation({
    mutationFn: ({ productId, quantityUnits }: { productId: number; quantityUnits: number }) =>
      cartService.upsertItem(productId, quantityUnits),
    onMutate: ({ productId }) => setAddingId(productId),
    onSuccess: (cart) => {
      queryClient.setQueryData(['customer-cart'], cart);
      toast.show('Added to cart');
    },
    onError: (err) => toast.show(mapCartError(err), 'error'),
    onSettled: () => setAddingId(null),
  });

  const orderAgainMutation = useMutation({
    mutationFn: async (orderId: number) => {
      const order = await ordersService.getMine(orderId);
      let addedCount = 0;
      const skippedUnavailable: string[] = [];
      const failedTransient: string[] = [];
      for (const item of order.items) {
        try {
          const cart = await cartService.upsertItem(item.productId, item.quantityUnits);
          queryClient.setQueryData(['customer-cart'], cart);
          addedCount += 1;
        } catch (err) {
          if (
            err instanceof ApiError &&
            (err.status === 400 || err.status === 404 || err.status === 409 || err.status === 410)
          ) {
            skippedUnavailable.push(item.nameSnapshot);
          } else {
            failedTransient.push(item.nameSnapshot);
          }
        }
      }
      return { addedCount, skippedUnavailable, failedTransient };
    },
    onSuccess: (result) => {
      setReorderResult(result);
      void queryClient.invalidateQueries({ queryKey: ['customer-cart'] });
      if (
        result.addedCount > 0 &&
        result.skippedUnavailable.length === 0 &&
        result.failedTransient.length === 0
      ) {
        toast.show('Added past order items to cart at current prices');
      }
    },
    onError: (err) =>
      toast.show(err instanceof ApiError ? err.message : 'Could not load that past order.', 'error'),
  });

  if (!user) return null;

  const allOrders = ordersQuery.data?.items ?? [];
  const totalOrders = ordersQuery.data?.total ?? 0;
  const terminalStatuses = new Set(['COMPLETED', 'CANCELLED', 'EXPIRED', 'REFUNDED']);
  const activeOrders = allOrders.filter((o) => !terminalStatuses.has(o.status)).slice(0, 3);
  const latestCompletedOrder = allOrders.find(
    (o) => o.status === 'DELIVERED' || o.status === 'COMPLETED',
  );
  const needsPaymentCode = allOrders.filter(
    (o) =>
      o.status === 'PENDING_PAYMENT' &&
      o.paymentMethod === 'MPESA_MANUAL' &&
      o.paymentStatus === 'UNPAID' &&
      !o.hasReportedPayment,
  );
  const popularProducts = (catalogueQuery.data ?? [])
    .filter((p) => p.availabilityStatus !== 'OUT_OF_STOCK')
    .slice(0, 4);
  const activeZonesWithFee = (zonesQuery.data ?? []).filter(
    (z) => z.isActive && z.feeMinor !== null && z.feeMinor > 0,
  );
  const missingAddress = !user.address || user.address.trim().length === 0;

  return (
    <div className="flex flex-col gap-md">
      <div className="flex flex-wrap items-end justify-between gap-md border-b border-border pb-md">
        <div>
          <h1 className="text-page-title font-bold text-pine">Welcome, {firstNameOf(user.fullName)}</h1>
          <p className="mt-xs text-body-md text-ink-muted">
            {siteConfig.farmName}, {siteConfig.location}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-sm">
          <Link
            to="/home/orders"
            className="inline-flex min-h-[44px] items-center justify-center rounded-control border border-border bg-white px-4 py-2 text-label-md font-semibold text-ink transition-colors hover:bg-surface-subtle"
          >
            View orders
          </Link>
          {activeOrders.length > 0 ? (
            <Link
              to="/home/products"
              className="inline-flex min-h-[44px] items-center gap-xs rounded-control bg-pine px-4 py-2 text-label-md font-semibold text-white transition-colors hover:bg-pine-hover"
            >
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              Shop products
            </Link>
          ) : null}
        </div>
      </div>

      {showSlowStart ? (
        <div
          role="status"
          className="rounded-panel border border-border bg-surface-subtle px-md py-sm text-body-sm text-ink-muted"
        >
          Waking up the server, one moment
        </div>
      ) : null}

      {missingAddress ? (
        <div className="flex flex-wrap items-center justify-between gap-sm rounded-panel border border-border bg-white p-md">
          <div className="flex items-center gap-sm text-body-md text-ink">
            <MapPin className="h-5 w-5 shrink-0 text-pine" aria-hidden="true" />
            <span>Add your delivery address to check out faster.</span>
          </div>
          <Link
            to="/home/account"
            className="inline-flex min-h-[44px] items-center text-label-md font-semibold text-pine underline"
          >
            Go to My account
          </Link>
        </div>
      ) : null}

      {needsPaymentCode.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-sm rounded-panel border border-amber bg-amber-tint p-md">
          <div className="flex items-center gap-sm text-body-md text-ink">
            <AlertCircle className="h-5 w-5 shrink-0 text-grain-amber" aria-hidden="true" />
            <span>
              Needs your attention: {needsPaymentCode.length}{' '}
              {needsPaymentCode.length === 1 ? 'order is' : 'orders are'} waiting for an M-Pesa payment code.
            </span>
          </div>
          <Link
            to={`/home/orders/${needsPaymentCode[0]!.id}`}
            className="inline-flex min-h-[44px] items-center text-label-md font-semibold text-pine underline"
          >
            Report payment
          </Link>
        </div>
      ) : null}

      <Panel
        title="Active orders"
        action={
          <Link to="/home/orders" className="inline-flex min-h-[44px] items-center text-label-md text-pine underline">
            View all orders
          </Link>
        }
        flush
      >
        {ordersQuery.isLoading ? (
          <div className="flex flex-col gap-sm p-lg" role="status" aria-label="Loading your orders">
            <div className="flex items-center justify-between gap-md">
              <div className="flex flex-1 flex-col gap-xs">
                <Skeleton className="h-5 w-36" />
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-4 w-52" />
              </div>
              <Skeleton className="h-11 w-28 shrink-0" />
            </div>
          </div>
        ) : ordersQuery.isError ? (
          <div className="flex flex-col items-start gap-sm p-lg">
            <p role="alert" className="text-body-md text-brick-text">
              Could not load your orders.
            </p>
            <Button variant="secondary" onClick={() => void ordersQuery.refetch()}>
              Try again
            </Button>
          </div>
        ) : activeOrders.length === 0 ? (
          <div className="flex flex-col gap-sm px-lg py-md sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-body-medium text-ink">No active orders</p>
              <p className="text-body-sm text-ink-muted">Browse our farm products to place a new order.</p>
            </div>
            <Link
              to="/home/products"
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-xs rounded-control bg-pine px-4 py-2 text-label-md font-semibold text-white transition-colors hover:bg-pine-hover"
            >
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              Shop products
            </Link>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {activeOrders.map((o) => {
              const orderDisp = getCustomerOrderStatusDisplay(o.status, o.fulfilmentMethod);
              const payDisp = getCustomerPaymentStatusDisplay(o.paymentStatus, o.hasReportedPayment);
              const canReportPayment =
                o.status === 'PENDING_PAYMENT' &&
                o.paymentMethod === 'MPESA_MANUAL' &&
                o.paymentStatus === 'UNPAID' &&
                !o.hasReportedPayment;
              return (
                <li key={o.id} className="flex flex-col gap-sm p-lg sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <Link to={`/home/orders/${o.id}`} className="text-section-title font-bold text-pine hover:underline">
                      {o.orderNumber}
                    </Link>
                    <p className="text-body-sm text-ink-muted">{formatDate(o.createdAt.slice(0, 10))}</p>
                    <div className="mt-xs flex flex-wrap items-center gap-md">
                      <StatusDot tone={orderDisp.tone} hollow={orderDisp.hollow} label={`Order: ${orderDisp.label}`} />
                      <StatusDot tone={payDisp.tone} hollow={payDisp.hollow} label={`Payment: ${payDisp.label}`} />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-sm sm:justify-end">
                    <span className="text-section-title font-bold tabular-nums text-ink">{formatKsh(o.totalMinor)}</span>
                    {canReportPayment ? (
                      <Link
                        to={`/home/orders/${o.id}`}
                        className="inline-flex min-h-[44px] items-center justify-center rounded-control bg-pine px-4 py-2 text-label-md font-semibold text-white hover:bg-pine-hover"
                      >
                        Report payment
                      </Link>
                    ) : (
                      <Link
                        to={`/home/orders/${o.id}`}
                        className="inline-flex min-h-[44px] items-center justify-center rounded-control border border-border bg-white px-4 py-2 text-label-md font-semibold text-ink hover:bg-surface-subtle"
                      >
                        View
                      </Link>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      {latestCompletedOrder ? (
        <Panel title="Order again">
          <div className="flex flex-col gap-sm sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-body-medium text-ink">
                {latestCompletedOrder.orderNumber} ({formatDate(latestCompletedOrder.createdAt.slice(0, 10))})
              </p>
              <p className="text-body-sm text-ink-muted">
                Items are added to your cart at current prices. Availability and limits are checked automatically.
              </p>
            </div>
            <Button
              variant="secondary"
              disabled={orderAgainMutation.isPending}
              onClick={() => {
                setReorderResult(null);
                orderAgainMutation.mutate(latestCompletedOrder.id);
              }}
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              {orderAgainMutation.isPending ? 'Adding...' : 'Order again'}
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
      ) : null}

      {catalogueQuery.isLoading ? (
        <Panel title="Popular products">
          <div
            className="grid grid-cols-1 gap-md sm:grid-cols-2 lg:grid-cols-4"
            role="status"
            aria-label="Loading products"
          >
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex flex-col gap-sm rounded-control border border-border bg-paper p-md">
                <Skeleton className="aspect-[4/3] w-full" />
                <Skeleton className="h-5 w-3/4" />
                <Skeleton className="h-4 w-1/2" />
                <div className="mt-auto flex flex-col gap-xs pt-xs">
                  <Skeleton className="h-11 w-28" />
                  <Skeleton className="h-11 w-full" />
                </div>
              </div>
            ))}
          </div>
        </Panel>
      ) : catalogueQuery.isError ? (
        <Panel title="Popular products">
          <div className="flex flex-col items-start gap-sm">
            <p role="alert" className="text-body-md text-brick-text">
              Could not load products right now.
            </p>
            <Button variant="secondary" onClick={() => void catalogueQuery.refetch()}>
              Try again
            </Button>
          </div>
        </Panel>
      ) : popularProducts.length > 0 ? (
        <Panel
          title="Popular products"
          action={
            <Link to="/home/products" className="inline-flex min-h-[44px] items-center text-label-md text-pine underline">
              Browse all
            </Link>
          }
        >
          <div className="grid grid-cols-1 gap-md sm:grid-cols-2 lg:grid-cols-4">
            {popularProducts.map((product) => {
              const qty = quantities[product.id] ?? 1;
              return (
                <div
                  key={product.id}
                  className="flex flex-col gap-sm rounded-control border border-border bg-paper p-md"
                >
                  <Link to={`/home/products/${product.id}`} className="block">
                    <CatalogueImage src={product.imageUrl} alt={product.name} />
                  </Link>
                  <div className="flex flex-1 flex-col gap-xs">
                    <Link
                      to={`/home/products/${product.id}`}
                      className="text-body-medium text-ink hover:text-pine hover:underline"
                    >
                      {product.name}
                    </Link>
                    <p className="text-body-md font-bold tabular-nums text-pine">
                      {formatKsh(product.unitPriceMinor)}{' '}
                      <span className="text-body-sm font-normal text-ink-muted">/ {product.saleUnitLabel}</span>
                    </p>
                  </div>
                  <div className="mt-auto flex flex-col gap-xs pt-xs">
                    <div className="flex justify-start">
                      <QuantityStepper
                        value={qty}
                        label={`${product.name} quantity`}
                        onChange={(next) => setQuantities((prev) => ({ ...prev, [product.id]: next }))}
                        disabled={addingId === product.id}
                      />
                    </div>
                    <Button
                      className="min-h-[44px] w-full"
                      disabled={addingId === product.id}
                      onClick={() => addMutation.mutate({ productId: product.id, quantityUnits: qty })}
                    >
                      <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                      {addingId === product.id ? 'Adding...' : 'Add to cart'}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </Panel>
      ) : null}

      {ordersQuery.isSuccess && totalOrders === 0 ? (
        <Panel flush>
          <button
            type="button"
            aria-expanded={howItWorksOpen}
            aria-controls="how-ordering-works-panel"
            onClick={() => setHowItWorksOpen((v) => !v)}
            className="flex min-h-[48px] w-full items-center justify-between gap-md px-lg py-md text-left text-section-title font-semibold text-ink hover:bg-surface-subtle"
          >
            <span>How ordering works</span>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-ink-muted transition-transform ${howItWorksOpen ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>
          {howItWorksOpen ? (
            <ol
              id="how-ordering-works-panel"
              className="grid grid-cols-1 gap-md border-t border-border p-lg text-body-md text-ink-muted sm:grid-cols-2 lg:grid-cols-4"
            >
              <li>
                <p className="font-semibold text-ink">1. Browse and add to cart</p>
                <p className="mt-xs text-body-sm">Pick eggs or poultry products and choose your quantities.</p>
              </li>
              <li>
                <p className="font-semibold text-ink">2. Place your order</p>
                <p className="mt-xs text-body-sm">Choose farm pickup or a delivery zone and submit your order.</p>
              </li>
              <li>
                <p className="font-semibold text-ink">3. Pay via {siteConfig.paymentMethodLabel}</p>
                <p className="mt-xs text-body-sm">Send payment and enter your M-Pesa code on your order page.</p>
              </li>
              <li>
                <p className="font-semibold text-ink">4. Confirm and receive</p>
                <p className="mt-xs text-body-sm">The farm verifies payment, prepares your order, and dispatches or readies pickup.</p>
              </li>
            </ol>
          ) : null}
        </Panel>
      ) : null}

      <Panel flush>
        <button
          type="button"
          aria-expanded={zonesOpen}
          aria-controls="where-we-deliver-panel"
          onClick={() => setZonesOpen((v) => !v)}
          className="flex min-h-[48px] w-full items-center justify-between gap-md px-lg py-md text-left text-section-title font-semibold text-ink hover:bg-surface-subtle"
        >
          <span>Where we deliver</span>
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-ink-muted transition-transform ${zonesOpen ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>
        <div
          id="where-we-deliver-panel"
          className={`${zonesOpen ? 'block' : 'hidden lg:block'} border-t border-border p-lg`}
        >
          <div className="mb-md flex flex-wrap items-center justify-between gap-sm">
            <p className="text-body-md text-ink-muted">
              Farm pickup is available at {siteConfig.farmName}, {siteConfig.location}.
            </p>
            <Link
              to="/home/support"
              className="inline-flex min-h-[44px] items-center text-label-md text-pine underline"
            >
              Delivery and pickup FAQs
            </Link>
          </div>
          {zonesQuery.isLoading ? (
            <p className="text-body-sm text-ink-muted">Loading delivery zones...</p>
          ) : activeZonesWithFee.length === 0 ? (
            <p className="text-body-sm text-ink-muted">No delivery zones with fees are currently available.</p>
          ) : (
            <ul className="grid grid-cols-1 gap-md sm:grid-cols-2 lg:grid-cols-3">
              {activeZonesWithFee.map((zone) => (
                <li key={zone.id} className="rounded-control border border-border bg-paper p-md">
                  <div className="flex items-start justify-between gap-sm">
                    <p className="text-body-medium text-ink">{zone.name}</p>
                    <span className="shrink-0 text-body-md font-bold tabular-nums text-pine">
                      {formatKsh(zone.feeMinor!)}
                    </span>
                  </div>
                  {deliveryModeLabel(zone.deliveryMode) ? (
                    <p className="mt-xs text-label-sm text-ink-muted">
                      {deliveryModeLabel(zone.deliveryMode)}
                    </p>
                  ) : null}
                  {zone.description ? (
                    <p className="mt-xs text-body-sm text-ink-muted">{zone.description}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </Panel>

      <Panel title="Questions or support?" className="p-lg">
        <CustomerContactBlock />
        <p className="mt-sm">
          <Link to="/home/support" className="inline-flex min-h-[44px] items-center text-label-md font-medium text-pine underline">
            Help and support
          </Link>
        </p>
      </Panel>
    </div>
  );
}

export function CustomerNotificationsPage() {
  const queryClient = useQueryClient();
  const toast = useToast();

  const notifQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: notificationsService.list,
  });

  const markRead = useMutation({
    mutationFn: notificationsService.markRead,
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['notifications'] }),
    onError: (err) => toast.show(err instanceof ApiError ? err.message : 'Could not mark notification read.', 'error'),
  });

  const markAllRead = useMutation({
    mutationFn: notificationsService.markAllRead,
    onSuccess: () => {
      toast.show('All notifications marked as read');
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (err) => toast.show(err instanceof ApiError ? err.message : 'Could not update notifications.', 'error'),
  });

  return (
    <>
      <PageHeader
        title="Notifications"
        description="Messages and updates scoped to your customer account."
        actions={
          notifQuery.data && notifQuery.data.unreadCount > 0 ? (
            <Button variant="secondary" disabled={markAllRead.isPending} onClick={() => markAllRead.mutate()}>
              Mark all read
            </Button>
          ) : undefined
        }
      />

      <Panel>
        {notifQuery.isLoading ? (
          <p className="py-xl text-body-md text-ink-muted" role="status">
            Loading notifications
          </p>
        ) : notifQuery.isError ? (
          <div className="flex flex-col items-start gap-md py-lg">
            <p role="alert" className="text-body-md text-brick-text">
              {notifQuery.error instanceof ApiError ? notifQuery.error.message : 'Could not load notifications.'}
            </p>
            <Button variant="secondary" onClick={() => void notifQuery.refetch()}>
              Try again
            </Button>
          </div>
        ) : !notifQuery.data || notifQuery.data.items.length === 0 ? (
          <EmptyState title="No notifications yet" description="Account updates and announcements will appear here." />
        ) : (
          <ul className="divide-y divide-border">
            {notifQuery.data.items.map((n) => (
              <li key={n.id} className="flex flex-col gap-sm py-md sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-sm">
                    <p className="text-body-medium text-ink">{n.title}</p>
                    {n.readAt === null && <StatusDot tone="amber" label="Unread" />}
                  </div>
                  <p className="mt-xs text-body-md text-ink-muted">{n.body}</p>
                  <p className="mt-xs text-label-sm text-ink-subtle">{formatDate(n.createdAt.slice(0, 10))}</p>
                </div>
                {n.readAt === null && (
                  <Button
                    variant="secondary"
                    disabled={markRead.isPending}
                    onClick={() => markRead.mutate(n.id)}
                  >
                    Mark read
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}

export function CustomerAccountPage() {
  const { user, setAuthUser } = useAuth();
  const toast = useToast();
  const [profileError, setProfileError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const profileForm = useForm<z.input<typeof updateProfileSchema>, unknown, UpdateProfileInput>({
    resolver: zodResolver(updateProfileSchema),
    defaultValues: {
      fullName: user?.fullName ?? '',
      phone: user?.phone ?? '',
      address: user?.address ?? '',
    },
  });

  useEffect(() => {
    if (user) {
      profileForm.reset({
        fullName: user.fullName,
        phone: user.phone ?? '',
        address: user.address ?? '',
      });
    }
  }, [user, profileForm]);

  const passwordForm = useForm<ChangePasswordFormValues>({
    resolver: zodResolver(changePasswordFormSchema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  });

  const saveProfile = useMutation({
    mutationFn: (input: UpdateProfileInput) => authService.updateProfile(input),
    onSuccess: (res) => {
      setProfileError(null);
      setAuthUser(res.user);
      toast.show('Profile updated');
    },
    onError: (err) => setProfileError(err instanceof ApiError ? err.message : 'Could not update profile.'),
  });

  const savePassword = useMutation({
    mutationFn: (input: ChangePasswordInput) => authService.changePassword(input),
    onSuccess: (res) => {
      setPasswordError(null);
      setAuthUser(res.user, res.csrfToken);
      passwordForm.reset();
      toast.show('Password updated and other sessions signed out');
    },
    onError: (err) => setPasswordError(err instanceof ApiError ? err.message : 'Could not update password.'),
  });

  if (!user) return null;

  return (
    <>
      <PageHeader
        title="My account"
        description="Manage your contact details and account security."
        actions={<StatusDot tone={STATUS_TONE[user.status] ?? 'grey'} label={user.status} />}
      />

      <div className="grid grid-cols-1 gap-xl lg:grid-cols-2">
        <Panel title="Contact & delivery details">
          <form
            noValidate
            onSubmit={profileForm.handleSubmit((v) => {
              setProfileError(null);
              saveProfile.mutate(v);
            })}
            className="flex flex-col gap-md"
          >
            <TextField
              label="Full name"
              error={profileForm.formState.errors.fullName?.message}
              {...profileForm.register('fullName')}
            />
            <TextField label="Email" value={user.email} disabled readOnly />
            <TextField
              label="Phone number"
              placeholder="+254..."
              error={profileForm.formState.errors.phone?.message}
              {...profileForm.register('phone')}
            />
            <TextField
              label="Delivery address"
              placeholder="Town, estate, or landmark"
              error={profileForm.formState.errors.address?.message}
              {...profileForm.register('address')}
            />
            {profileError && (
              <p role="alert" className="text-body-md text-brick-text">
                {profileError}
              </p>
            )}
            <div className="pt-xs">
              <Button type="submit" disabled={saveProfile.isPending}>
                {saveProfile.isPending ? 'Saving...' : 'Save profile'}
              </Button>
            </div>
          </form>
        </Panel>

        <Panel title="Change password">
          <form
            noValidate
            onSubmit={passwordForm.handleSubmit((v) => {
              setPasswordError(null);
              savePassword.mutate({ currentPassword: v.currentPassword, newPassword: v.newPassword });
            })}
            className="flex flex-col gap-md"
          >
            <TextField
              label="Current password"
              type="password"
              autoComplete="current-password"
              error={passwordForm.formState.errors.currentPassword?.message}
              {...passwordForm.register('currentPassword')}
            />
            <TextField
              label="New password"
              type="password"
              autoComplete="new-password"
              error={passwordForm.formState.errors.newPassword?.message}
              {...passwordForm.register('newPassword')}
            />
            <TextField
              label="Confirm new password"
              type="password"
              autoComplete="new-password"
              error={passwordForm.formState.errors.confirmPassword?.message}
              {...passwordForm.register('confirmPassword')}
            />
            {passwordError && (
              <p role="alert" className="text-body-md text-brick-text">
                {passwordError}
              </p>
            )}
            <div className="pt-xs">
              <Button type="submit" variant="secondary" disabled={savePassword.isPending}>
                {savePassword.isPending ? 'Updating...' : 'Update password'}
              </Button>
            </div>
          </form>
        </Panel>
      </div>

      <Panel title="Need help?" className="mt-xl">
        <p className="text-body-md text-ink-muted">
          Read answers about payments, cancellation, and delivery, or contact the farm office.
        </p>
        <Link
          to="/home/support"
          className="mt-xs inline-flex min-h-[44px] items-center text-label-md font-semibold text-pine underline"
        >
          Help and support
        </Link>
      </Panel>
    </>
  );
}

export { CustomerCataloguePage as CustomerProductsPage } from './CustomerCataloguePage';

export function CustomerOrdersPage() {
  return (
    <>
      <PageHeader title="My orders" description="Online ordering and order history." />
      <Panel>
        <EmptyState
          title="Online ordering is not enabled yet"
          description="You will be able to place orders, review invoices, and check order history here once the Orders module is released."
          action={
            <Link to="/home" className="text-label-md text-pine underline">
              Back to Home
            </Link>
          }
        />
      </Panel>
    </>
  );
}

export function CustomerDeliveriesPage() {
  return (
    <>
      <PageHeader title="Deliveries" description="Dispatch and delivery status for your orders." />
      <Panel>
        <EmptyState
          title="Delivery tracking is not enabled yet"
          description="Scheduled dispatch dates and driver delivery updates will appear here once the Deliveries module is released."
          action={
            <Link to="/home" className="text-label-md text-pine underline">
              Back to Home
            </Link>
          }
        />
      </Panel>
    </>
  );
}

export function CustomerSupportPage() {
  return (
    <div className="flex flex-col gap-lg">
      <PageHeader title="Help and support" description={`${siteConfig.farmName}, ${siteConfig.location}`} />
      <Panel title="Farm office and contact">
        <CustomerContactBlock />
      </Panel>
      <div className="flex flex-col gap-sm">
        <h2 className="text-section-title font-bold text-ink">Frequently asked questions</h2>
        <CustomerFaq />
      </div>
    </div>
  );
}
