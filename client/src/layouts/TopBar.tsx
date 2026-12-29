import { useQuery } from '@tanstack/react-query';
import type { AuthUser } from '@ziwani/shared';
import { Bell, ShoppingCart } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { flatNav } from '../lib/navigation';
import { cartService } from '../services/cart';
import { notificationsService } from '../services/notifications';
import { AddMenu } from './AddMenu';
import { ModuleSearch } from './ModuleSearch';
import { NotificationsDrawer } from './NotificationsDrawer';

const ROLE_LABEL: Record<AuthUser['role'], string> = {
  ADMIN: 'Admin',
  MANAGER: 'Manager',
  WORKER: 'Worker',
  DISPATCHER: 'Dispatcher',
  DRIVER: 'Driver',
  CUSTOMER: 'Customer',
};

export function TopBar({ user }: { user: AuthUser }) {
  const { pathname } = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const title =
    pathname === '/home/cart'
      ? 'Cart'
      : pathname === '/home/checkout'
        ? 'Checkout'
        : (flatNav(user.role).find((i) => pathname === i.to || (i.to !== '/today' && pathname.startsWith(`${i.to}/`)))?.label ??
          'Ziwani Management');

  const notifications = useQuery({
    queryKey: ['notifications'],
    queryFn: notificationsService.list,
    refetchInterval: 60_000,
  });
  const count = notifications.data?.unreadCount ?? 0;

  const cartQuery = useQuery({
    queryKey: ['customer-cart'],
    queryFn: cartService.get,
    enabled: user.role === 'CUSTOMER',
  });
  const cartItemCount = cartQuery.data?.itemCount ?? 0;

  return (
    <>
      <header className="sticky top-0 z-30 flex h-topbar-height items-center gap-md border-b border-border bg-paper px-lg lg:px-xl">
        <h1 className="min-w-0 shrink-0 truncate text-page-title-mobile text-ink lg:text-page-title">{title}</h1>
        <div className="mx-auto hidden w-full max-w-md md:block">
          <ModuleSearch role={user.role} />
        </div>
        <div className="ml-auto flex items-center gap-sm md:ml-0">
          <AddMenu role={user.role} />
          {user.role === 'CUSTOMER' ? (
            <Link
              to="/home/cart"
              aria-label={cartItemCount > 0 ? `Cart, ${cartItemCount} items` : 'Cart, empty'}
              className="relative inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-control border border-border bg-white text-ink hover:bg-surface-subtle"
            >
              <ShoppingCart size={18} aria-hidden="true" />
              {cartItemCount > 0 ? (
                <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-pine px-1 text-label-sm text-white tabular-nums">
                  {cartItemCount}
                </span>
              ) : null}
            </Link>
          ) : null}
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label={count > 0 ? `Notifications, ${count} unread` : 'Notifications, none unread'}
            className="relative inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-control border border-border bg-white text-ink hover:bg-surface-subtle"
          >
            <Bell size={18} aria-hidden="true" />
            {count > 0 ? (
              <span
                aria-hidden="true"
                className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-brick px-1 text-label-sm text-white tabular-nums"
              >
                {count > 9 ? '9+' : String(count)}
              </span>
            ) : null}
          </button>
          <div className="hidden text-right sm:block">
            <p className="max-w-[160px] truncate text-body-medium text-ink">{user.fullName}</p>
            <p className="text-label-sm text-ink-muted">{ROLE_LABEL[user.role]}</p>
          </div>
        </div>
      </header>
      <NotificationsDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} role={user.role} />
    </>
  );
}
