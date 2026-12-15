import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatKsh, updateProfileSchema, type ChangePasswordInput, type UpdateProfileInput } from '@ziwani/shared';
import { AlertCircle, Mail, Phone, ShoppingBag } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import { Button, EmptyState, PageHeader, Panel, StatusDot, TextField, useToast } from '../components';
import { useAuth } from '../features/auth/AuthContext';
import {
  getCustomerOrderStatusDisplay,
  getCustomerPaymentStatusDisplay,
} from '../features/catalogue/orderStatusLabels';
import { ApiError } from '../lib/api';
import { formatDate } from '../lib/format';
import { siteConfig } from '../lib/siteConfig';
import { authService } from '../services/auth';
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
  const ordersQuery = useQuery({
    queryKey: ['customer-orders', 'home'],
    queryFn: () => ordersService.listMine({ page: 1, pageSize: 10 }),
  });

  if (!user) return null;

  const terminalStatuses = new Set(['COMPLETED', 'CANCELLED', 'EXPIRED', 'REFUNDED']);
  const activeOrders = (ordersQuery.data?.items ?? [])
    .filter((o) => !terminalStatuses.has(o.status))
    .slice(0, 3);
  const needsPaymentCode = (ordersQuery.data?.items ?? []).filter(
    (o) =>
      o.status === 'PENDING_PAYMENT' &&
      o.paymentMethod === 'MPESA_MANUAL' &&
      o.paymentStatus === 'UNPAID' &&
      !o.hasReportedPayment,
  );

  return (
    <div className="flex flex-col gap-lg">
      <div className="flex flex-wrap items-end justify-between gap-md border-b border-border pb-md">
        <div>
          <h1 className="text-page-title font-bold text-pine">Welcome, {user.fullName}</h1>
          <p className="mt-xs text-body-md text-ink-muted">
            {siteConfig.farmName} · {siteConfig.location}
          </p>
        </div>
        <Link
          to="/home/products"
          className="inline-flex min-h-[44px] items-center gap-xs rounded-control bg-pine px-4 py-2 text-label-md font-semibold text-white transition-colors hover:bg-pine-hover"
        >
          <ShoppingBag className="h-4 w-4" aria-hidden="true" />
          Shop products
        </Link>
      </div>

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
            className="text-label-md font-semibold text-pine underline"
          >
            Enter payment code
          </Link>
        </div>
      ) : null}

      <Panel
        title="Active orders"
        action={
          <Link to="/home/orders" className="text-label-md text-pine underline">
            View all orders
          </Link>
        }
        flush
      >
        {ordersQuery.isLoading ? (
          <p className="p-lg text-body-md text-ink-muted" role="status">
            Loading your orders...
          </p>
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
          <div className="p-lg">
            <EmptyState
              title="No active orders"
              description="Browse our farm products to place a new order."
              action={
                <Link
                  to="/home/products"
                  className="inline-flex min-h-[44px] items-center justify-center rounded-control bg-pine px-4 py-2 text-label-md font-semibold text-white hover:bg-pine-hover"
                >
                  Shop products
                </Link>
              }
            />
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {activeOrders.map((o) => {
              const orderDisp = getCustomerOrderStatusDisplay(o.status, o.fulfilmentMethod);
              const payDisp = getCustomerPaymentStatusDisplay(o.paymentStatus, o.hasReportedPayment);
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
                  <div className="flex items-center justify-between gap-md sm:justify-end">
                    <span className="text-section-title font-bold tabular-nums text-ink">{formatKsh(o.totalMinor)}</span>
                    <Link
                      to={`/home/orders/${o.id}`}
                      className="inline-flex min-h-[44px] items-center justify-center rounded-control border border-border bg-white px-4 py-2 text-label-md font-semibold text-ink hover:bg-surface-subtle"
                    >
                      View
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      <Panel title="Questions or support?" className="p-lg">
        <div className="flex flex-wrap gap-lg text-body-md text-ink">
          <span className="inline-flex items-center gap-xs">
            <Phone className="h-4 w-4 text-pine" aria-hidden="true" />
            <span>{siteConfig.phone}</span>
          </span>
          <span className="inline-flex items-center gap-xs">
            <Mail className="h-4 w-4 text-pine" aria-hidden="true" />
            <span>{siteConfig.email}</span>
          </span>
        </div>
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
        title="My Account"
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
    </>
  );
}

export { CustomerCataloguePage as CustomerProductsPage } from './CustomerCataloguePage';

export function CustomerOrdersPage() {
  return (
    <>
      <PageHeader title="My Orders" description="Online ordering and order history." />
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
    <>
      <PageHeader title="Help & Support" description={`${siteConfig.farmName} · ${siteConfig.location}`} />
      <div className="grid grid-cols-1 gap-xl lg:grid-cols-2">
        <Panel title="Farm office & contact">
          <dl className="flex flex-col gap-md">
            <div>
              <dt className="text-label-sm text-ink-muted">Farm</dt>
              <dd className="mt-xs text-body-medium text-ink">{siteConfig.farmName}</dd>
            </div>
            <div>
              <dt className="text-label-sm text-ink-muted">Location</dt>
              <dd className="mt-xs text-body-medium text-ink">{siteConfig.location}</dd>
            </div>
            {siteConfig.phone && (
              <div>
                <dt className="text-label-sm text-ink-muted">Phone</dt>
                <dd className="mt-xs text-body-medium text-ink">{siteConfig.phone}</dd>
              </div>
            )}
            {siteConfig.email && (
              <div>
                <dt className="text-label-sm text-ink-muted">Email</dt>
                <dd className="mt-xs text-body-medium text-ink">{siteConfig.email}</dd>
              </div>
            )}
            {!siteConfig.phone && !siteConfig.email && (
              <p className="text-body-md text-ink-muted">
                Direct farm office phone and email are provided during customer onboarding.
              </p>
            )}
          </dl>
        </Panel>

        <Panel title="Account & ordering guidance">
          <ul className="flex list-disc flex-col gap-sm pl-lg text-body-md text-ink-muted">
            <li>Keep your phone number and delivery address current in My Account.</li>
            <li>Check Notifications for approval updates and farm announcements.</li>
            <li>Online product ordering, invoicing, and delivery tracking will be activated in upcoming phases.</li>
          </ul>
        </Panel>
      </div>
    </>
  );
}
