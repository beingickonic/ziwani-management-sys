import { useQuery } from '@tanstack/react-query';
import type { AuthUser } from '@ziwani/shared';
import { Bell } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { IconButton, useToast } from '../components';
import { flatNav } from '../lib/navigation';
import { usersService } from '../services/users';
import { AddMenu } from './AddMenu';
import { ModuleSearch } from './ModuleSearch';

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
  const toast = useToast();
  const title = flatNav(user.role).find((i) => i.to === pathname)?.label ?? 'Ziwani Management';

  // Real count for admins: customers waiting for approval.
  const pending = useQuery({
    queryKey: ['pending-customers'],
    queryFn: usersService.pendingCustomers,
    enabled: user.role === 'ADMIN',
    refetchInterval: 60_000,
  });
  const count = pending.data?.length ?? 0;

  return (
    <header className="sticky top-0 z-30 flex h-topbar-height items-center gap-md border-b border-border bg-paper px-lg lg:px-xl">
      <h1 className="min-w-0 shrink-0 truncate text-page-title-mobile text-ink lg:text-page-title">{title}</h1>
      <div className="mx-auto hidden w-full max-w-md md:block">
        <ModuleSearch role={user.role} />
      </div>
      <div className="ml-auto flex items-center gap-sm md:ml-0">
        <AddMenu role={user.role} />
        {user.role === 'ADMIN' ? (
          <Link
            to="/users"
            aria-label={count > 0 ? `Notifications, ${count} customers waiting for approval` : 'Notifications, none waiting'}
            className="relative inline-flex h-10 w-10 items-center justify-center rounded-control border border-border bg-white text-ink hover:bg-surface-subtle"
          >
            <Bell size={18} aria-hidden="true" />
            {count > 0 ? (
              <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-brick px-1 text-label-sm text-white tabular-nums">
                {count}
              </span>
            ) : null}
          </Link>
        ) : (
          <IconButton icon={Bell} label="Notifications" onClick={() => toast.show('No new notifications.', 'info')} />
        )}
        <div className="hidden text-right sm:block">
          <p className="max-w-[160px] truncate text-body-medium text-ink">{user.fullName}</p>
          <p className="text-label-sm text-ink-muted">{ROLE_LABEL[user.role]}</p>
        </div>
      </div>
    </header>
  );
}
