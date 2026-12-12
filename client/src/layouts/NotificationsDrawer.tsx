import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Role } from '@ziwani/shared';
import { Link } from 'react-router-dom';
import { Button, Drawer, EmptyState, useToast } from '../components';
import { ApiError } from '../lib/api';
import { formatDate } from '../lib/format';
import { notificationsService } from '../services/notifications';

interface NotificationsDrawerProps {
  open: boolean;
  onClose: () => void;
  role: Role;
}

export function NotificationsDrawer({ open, onClose, role }: NotificationsDrawerProps) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const query = useQuery({
    queryKey: ['notifications'],
    queryFn: notificationsService.list,
    enabled: open,
  });

  const markOne = useMutation({
    mutationFn: notificationsService.markRead,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] });
    },
    onError: (err) => toast.show(err instanceof ApiError ? err.message : 'Could not update notification.', 'error'),
  });

  const markAll = useMutation({
    mutationFn: notificationsService.markAllRead,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] });
    },
    onError: (err) => toast.show(err instanceof ApiError ? err.message : 'Could not mark notifications read.', 'error'),
  });

  const items = query.data?.items ?? [];
  const unread = query.data?.unreadCount ?? 0;

  return (
    <Drawer open={open} onClose={onClose} title="Notifications" side="right">
      <div className="flex items-center justify-between border-b border-border bg-surface-subtle px-lg py-sm">
        <span className="text-label-sm text-ink-muted tabular-nums">{`${unread} unread`}</span>
        {unread > 0 ? (
          <Button variant="secondary" disabled={markAll.isPending} onClick={() => markAll.mutate()}>
            Mark all read
          </Button>
        ) : null}
      </div>

      {query.isLoading ? (
        <p className="px-lg py-xl text-body-md text-ink-muted">Loading</p>
      ) : query.isError ? (
        <p role="alert" className="px-lg py-xl text-body-md text-brick-text">
          Could not load notifications.
        </p>
      ) : items.length === 0 ? (
        <EmptyState title="No notifications" description="System alerts and approval notices will appear here." />
      ) : (
        <ul className="divide-y divide-border">
          {items.map((n) => (
            <li key={n.id} className="flex flex-col gap-xs px-lg py-md">
              <div className="flex items-start justify-between gap-sm">
                <span className="flex items-center gap-sm text-body-medium text-ink">
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 shrink-0 rounded-full ${n.readAt ? 'bg-border-strong' : 'bg-grain-amber'}`}
                  />
                  {n.title}
                </span>
                <span className="shrink-0 text-label-sm text-ink-muted tabular-nums">
                  {formatDate(n.createdAt.slice(0, 10))}
                </span>
              </div>
              {n.body ? <p className="text-body-md text-ink-muted">{n.body}</p> : null}
              <div className="mt-xs flex items-center gap-md">
                {role === 'ADMIN' && n.type === 'CUSTOMER_PENDING' ? (
                  <Link to="/users" onClick={onClose} className="text-label-sm text-pine underline">
                    Review approvals
                  </Link>
                ) : null}
                {!n.readAt ? (
                  <button
                    type="button"
                    disabled={markOne.isPending}
                    onClick={() => markOne.mutate(n.id)}
                    className="text-label-sm text-ink-muted underline hover:text-ink"
                  >
                    Mark read
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Drawer>
  );
}
