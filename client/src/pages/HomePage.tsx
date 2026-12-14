import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  updateProfileSchema,
  type ChangePasswordInput,
  type UpdateProfileInput,
} from '@ziwani/shared';
import { Bell, HelpCircle, Package, ShoppingCart, Truck, User } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import { Button, EmptyState, PageHeader, Panel, StatusDot, TextField, useToast } from '../components';
import { useAuth } from '../features/auth/AuthContext';
import { ApiError } from '../lib/api';
import { formatDate, formatNumber } from '../lib/format';
import { siteConfig } from '../lib/siteConfig';
import { authService } from '../services/auth';
import { notificationsService } from '../services/notifications';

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
  const notifQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: notificationsService.list,
  });

  if (!user) return null;

  const memberSince = user.createdAt ? formatDate(user.createdAt.slice(0, 10)) : '-';

  const quickLinks = [
    {
      to: '/home/notifications',
      title: 'Notifications',
      description: 'Account alerts and updates from Ziwani.',
      icon: Bell,
    },
    {
      to: '/home/account',
      title: 'My Account',
      description: 'Review contact details and update your password.',
      icon: User,
    },
    {
      to: '/home/products',
      title: 'Products',
      description: 'Browse available farm products, pack sizes, and current pricing.',
      icon: Package,
    },
    {
      to: '/home/orders',
      title: 'My Orders',
      description: 'Order placement & history (awaiting module release).',
      icon: ShoppingCart,
    },
    {
      to: '/home/deliveries',
      title: 'Deliveries',
      description: 'Dispatch & delivery updates (awaiting module release).',
      icon: Truck,
    },
    {
      to: '/home/support',
      title: 'Help & Support',
      description: 'Farm office details and account assistance.',
      icon: HelpCircle,
    },
  ];

  return (
    <>
      <PageHeader
        title={`Welcome, ${user.fullName}`}
        description={`${siteConfig.farmName} customer portal · ${siteConfig.location}`}
        actions={
          <StatusDot
            tone={STATUS_TONE[user.status] ?? 'grey'}
            label={`Account ${user.status.charAt(0) + user.status.slice(1).toLowerCase()}`}
          />
        }
      />

      <dl className="mb-xl grid grid-cols-1 gap-px overflow-hidden rounded-panel border border-border bg-border sm:grid-cols-3">
        <div className="bg-white p-lg">
          <dt className="text-label-sm text-ink-muted">Account status</dt>
          <dd className="mt-xs">
            <StatusDot
              tone={STATUS_TONE[user.status] ?? 'grey'}
              label={user.status.charAt(0) + user.status.slice(1).toLowerCase()}
            />
          </dd>
          <p className="mt-xs text-label-sm text-ink-muted">Member since {memberSince}</p>
        </div>

        <div className="bg-white p-lg">
          <dt className="text-label-sm text-ink-muted">Unread notifications</dt>
          <dd className="mt-xs text-numeric-stat tabular-nums text-ink">
            {notifQuery.isLoading ? '…' : notifQuery.isError ? 'Unavailable' : formatNumber(notifQuery.data?.unreadCount ?? 0)}
          </dd>
          <p className="mt-xs text-label-sm text-ink-muted">
            <Link to="/home/notifications" className="text-pine underline">
              Open inbox
            </Link>
          </p>
        </div>

        <div className="bg-white p-lg">
          <dt className="text-label-sm text-ink-muted">Orders & deliveries</dt>
          <dd className="mt-xs text-body-medium text-ink">Awaiting module</dd>
          <p className="mt-xs text-label-sm text-ink-muted">Online ordering is not enabled yet</p>
        </div>
      </dl>

      <div className="mb-xl grid grid-cols-1 gap-xl lg:grid-cols-2">
        <Panel
          title="Profile summary"
          action={
            <Link to="/home/account" className="text-label-md text-pine underline">
              Edit profile
            </Link>
          }
        >
          <dl className="grid grid-cols-1 gap-md sm:grid-cols-2">
            <div>
              <dt className="text-label-sm text-ink-muted">Full name</dt>
              <dd className="mt-xs text-body-medium text-ink">{user.fullName}</dd>
            </div>
            <div>
              <dt className="text-label-sm text-ink-muted">Email</dt>
              <dd className="mt-xs text-body-medium text-ink">{user.email}</dd>
            </div>
            <div>
              <dt className="text-label-sm text-ink-muted">Phone</dt>
              <dd className="mt-xs text-body-medium text-ink">{user.phone ?? 'Not provided'}</dd>
            </div>
            <div>
              <dt className="text-label-sm text-ink-muted">Delivery address</dt>
              <dd className="mt-xs text-body-medium text-ink">{user.address ?? 'Not provided'}</dd>
            </div>
          </dl>
        </Panel>

        <Panel
          title="Recent notifications"
          action={
            <Link to="/home/notifications" className="text-label-md text-pine underline">
              View all
            </Link>
          }
        >
          {notifQuery.isLoading ? (
            <p className="py-md text-body-md text-ink-muted" role="status">
              Loading notifications
            </p>
          ) : notifQuery.isError ? (
            <div className="flex flex-col items-start gap-sm py-sm">
              <p role="alert" className="text-body-md text-brick-text">
                {notifQuery.error instanceof ApiError ? notifQuery.error.message : 'Could not load notifications.'}
              </p>
              <Button variant="secondary" onClick={() => void notifQuery.refetch()}>
                Try again
              </Button>
            </div>
          ) : !notifQuery.data || notifQuery.data.items.length === 0 ? (
            <EmptyState title="No notifications yet" description="Account updates and farm notices will appear here." />
          ) : (
            <ul className="divide-y divide-border">
              {notifQuery.data.items.slice(0, 4).map((n) => (
                <li key={n.id} className="py-sm">
                  <div className="flex items-center justify-between gap-sm">
                    <p className="text-body-medium text-ink">{n.title}</p>
                    {n.readAt === null && <StatusDot tone="amber" label="Unread" />}
                  </div>
                  <p className="mt-xs text-label-sm text-ink-muted">{n.body}</p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Panel title="Quick access">
        <div className="grid grid-cols-1 gap-md sm:grid-cols-2 lg:grid-cols-3">
          {quickLinks.map(({ to, title, description, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              className="flex items-start gap-md rounded-control border border-border bg-surface-subtle p-md transition-colors duration-state-change hover:border-pine hover:bg-white"
            >
              <Icon size={20} className="mt-xs shrink-0 text-pine" aria-hidden="true" />
              <div>
                <p className="text-body-medium text-ink">{title}</p>
                <p className="mt-xs text-label-sm text-ink-muted">{description}</p>
              </div>
            </Link>
          ))}
        </div>
      </Panel>
    </>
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
