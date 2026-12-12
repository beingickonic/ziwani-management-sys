import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PendingCustomer } from '@ziwani/shared';
import { Button, DataTable, EmptyState, PageHeader, Panel, useToast, type Column } from '../components';
import { ApiError } from '../lib/api';
import { formatDate } from '../lib/format';
import { usersService } from '../services/users';

export function UsersPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const pending = useQuery({ queryKey: ['pending-customers'], queryFn: usersService.pendingCustomers });

  const review = useMutation({
    mutationFn: ({ id, approve }: { id: number; approve: boolean }) =>
      approve ? usersService.approve(id) : usersService.reject(id),
    onSuccess: (_d, vars) => {
      toast.show(vars.approve ? 'Customer approved' : 'Customer rejected');
      void queryClient.invalidateQueries({ queryKey: ['pending-customers'] });
    },
    onError: (err) => toast.show(err instanceof ApiError ? err.message : 'Could not save the decision.', 'error'),
  });

  const columns: Column<PendingCustomer>[] = [
    { key: 'name', header: 'Name', primary: true, render: (c) => c.fullName },
    { key: 'email', header: 'Email', render: (c) => c.email },
    { key: 'phone', header: 'Phone', render: (c) => c.phone ?? '-' },
    { key: 'date', header: 'Registered', render: (c) => formatDate(c.createdAt.slice(0, 10)) },
    {
      key: 'actions',
      header: 'Decision',
      align: 'right',
      render: (c) => (
        <span className="inline-flex gap-sm">
          <Button disabled={review.isPending} onClick={() => review.mutate({ id: c.id, approve: true })}>
            Approve
          </Button>
          <Button variant="secondary" disabled={review.isPending} onClick={() => review.mutate({ id: c.id, approve: false })}>
            Reject
          </Button>
        </span>
      ),
    },
  ];

  return (
    <>
      <PageHeader title="Users and approvals" description="Customers who registered and are waiting for approval." />
      <Panel title="Customers waiting for approval" flush>
        {pending.isLoading ? (
          <p className="px-lg py-xl text-body-md text-ink-muted">Loading</p>
        ) : pending.isError ? (
          <p role="alert" className="px-lg py-xl text-body-md text-brick-text">
            Could not load customers. Refresh the page and try again.
          </p>
        ) : (
          <DataTable
            caption="Customers waiting for approval"
            columns={columns}
            rows={pending.data ?? []}
            rowKey={(c) => c.id}
            empty={<EmptyState title="No customers are waiting" description="New registrations will appear here." />}
          />
        )}
      </Panel>
    </>
  );
}
