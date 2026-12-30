import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { updateProfileSchema, type ChangePasswordInput, type UpdateProfileInput } from '@ziwani/shared';
import { AlertCircle, MapPin } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import { Button, EmptyState, PageHeader, Panel, StatusDot, TextField, useToast } from '../components';
import { useAuth } from '../features/auth/AuthContext';
import { CustomerContactBlock } from '../features/customer/CustomerContactBlock';
import { CustomerFaq } from '../features/customer/CustomerFaq';
import { ActiveOrdersSection } from '../features/customer/home/ActiveOrdersSection';
import { CartBar } from '../features/customer/home/CartBar';
import { DeliveryAreasSection } from '../features/customer/home/DeliveryAreasSection';
import { GreetingSection } from '../features/customer/home/GreetingSection';
import { HomeFooterSection } from '../features/customer/home/HomeFooterSection';
import { HowOrderingWorksSection } from '../features/customer/home/HowOrderingWorksSection';
import { OrderAgainSection, type ReorderResult } from '../features/customer/home/OrderAgainSection';
import { ProductGridSection } from '../features/customer/home/ProductGridSection';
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
  const addingRef = useRef(false);
  const [justAddedId, setJustAddedId] = useState<number | null>(null);
  const [zonesOpen, setZonesOpen] = useState(false);
  const [howItWorksOpen, setHowItWorksOpen] = useState(false);
  const [reorderResult, setReorderResult] = useState<ReorderResult | null>(null);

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

  const cartQuery = useQuery({
    queryKey: ['customer-cart'],
    queryFn: cartService.get,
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
    onSuccess: (cart, { productId }) => {
      queryClient.setQueryData(['customer-cart'], cart);
      setJustAddedId(productId);
      window.setTimeout(() => {
        setJustAddedId((curr) => (curr === productId ? null : curr));
      }, 1500);
      toast.show('Added to cart');
    },
    onError: (err) => toast.show(mapCartError(err), 'error'),
    onSettled: () => {
      addingRef.current = false;
      setAddingId(null);
    },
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
  const allProducts = catalogueQuery.data ?? [];
  const activeZonesWithFee = (zonesQuery.data ?? []).filter(
    (z) => z.isActive && z.feeMinor !== null && z.feeMinor > 0,
  );
  const missingAddress = !user.address || user.address.trim().length === 0;
  const hasCartBar =
    Boolean(cartQuery.data) &&
    Number.isFinite(cartQuery.data!.itemCount) &&
    cartQuery.data!.itemCount > 0 &&
    Number.isFinite(cartQuery.data!.subtotalMinor) &&
    cartQuery.data!.subtotalMinor > 0;

  return (
    <div className={`flex flex-col gap-lg ${hasCartBar ? 'pb-20 lg:pb-0' : ''}`}>
      <GreetingSection fullName={user.fullName} hasOrders={totalOrders > 0} />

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

      <ActiveOrdersSection
        isLoading={ordersQuery.isLoading}
        isError={ordersQuery.isError}
        activeOrders={activeOrders}
        onRetry={() => void ordersQuery.refetch()}
      />

      {latestCompletedOrder ? (
        <OrderAgainSection
          order={latestCompletedOrder}
          isPending={orderAgainMutation.isPending}
          reorderResult={reorderResult}
          onOrderAgain={() => {
            setReorderResult(null);
            orderAgainMutation.mutate(latestCompletedOrder.id);
          }}
        />
      ) : null}

      <ProductGridSection
        isLoading={catalogueQuery.isLoading}
        isError={catalogueQuery.isError}
        products={allProducts}
        quantities={quantities}
        addingId={addingId}
        justAddedId={justAddedId}
        onQuantityChange={(productId, next) =>
          setQuantities((prev) => ({ ...prev, [productId]: next }))
        }
        onAdd={(productId, quantityUnits) => {
          if (addingRef.current || addingId !== null) return;
          addingRef.current = true;
          addMutation.mutate({ productId, quantityUnits });
        }}
        onRetry={() => void catalogueQuery.refetch()}
      />

      <DeliveryAreasSection
        open={zonesOpen}
        onToggle={() => setZonesOpen((v) => !v)}
        isLoading={zonesQuery.isLoading}
        zones={activeZonesWithFee}
      />

      {ordersQuery.isSuccess && totalOrders === 0 ? (
        <HowOrderingWorksSection
          open={howItWorksOpen}
          onToggle={() => setHowItWorksOpen((v) => !v)}
        />
      ) : null}

      <HomeFooterSection />
      <CartBar cart={cartQuery.data} />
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
