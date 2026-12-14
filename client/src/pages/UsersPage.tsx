import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ROLES, USER_STATUSES, type PendingCustomer, type Role, type UserListItem, type UserStatus } from '@ziwani/shared';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import {
  Button,
  DataTable,
  EmptyState,
  PageHeader,
  Panel,
  SelectField,
  StatusDot,
  TextField,
  useToast,
  type Column,
  type StatusTone,
} from '../components';
import { CreateStaffModal } from '../features/users/CreateStaffModal';
import { UserDetailsModal } from '../features/users/UserDetailsModal';
import { ApiError } from '../lib/api';
import { formatDate } from '../lib/format';
import { usersService } from '../services/users';

const STATUS_TONE: Record<UserStatus, StatusTone> = {
  ACTIVE: 'green',
  PENDING: 'amber',
  DISABLED: 'grey',
  REJECTED: 'brick',
};

const ROLE_OPTIONS = [
  { value: '', label: 'All roles' },
  ...ROLES.map((r) => ({ value: r, label: r.charAt(0) + r.slice(1).toLowerCase() })),
];

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  ...USER_STATUSES.map((s) => ({ value: s, label: s.charAt(0) + s.slice(1).toLowerCase() })),
];

export function UsersPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<Role | ''>('');
  const [statusFilter, setStatusFilter] = useState<UserStatus | ''>('');
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<UserListItem | null>(null);

  const pending = useQuery({ queryKey: ['pending-customers'], queryFn: usersService.pendingCustomers });
  const directory = useQuery({
    queryKey: ['users', search, roleFilter, statusFilter, page],
    queryFn: () =>
      usersService.list({
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(roleFilter ? { role: roleFilter } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
        page,
        pageSize: 15,
      }),
  });

  const review = useMutation({
    mutationFn: ({ id, approve }: { id: number; approve: boolean }) =>
      approve ? usersService.approve(id) : usersService.reject(id),
    onSuccess: (_d, vars) => {
      toast.show(vars.approve ? 'Customer approved' : 'Customer rejected');
      void queryClient.invalidateQueries({ queryKey: ['pending-customers'] });
      void queryClient.invalidateQueries({ queryKey: ['users'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
    },
    onError: (err) => toast.show(err instanceof ApiError ? err.message : 'Could not save the decision.', 'error'),
  });

  const pendingColumns: Column<PendingCustomer>[] = [
    { key: 'name', header: 'Name', primary: true, render: (c) => c.fullName },
    { key: 'email', header: 'Email', render: (c) => c.email },
    { key: 'phone', header: 'Phone', render: (c) => c.phone ?? '-' },
    { key: 'date', header: 'Registered', render: (c) => formatDate(c.createdAt.slice(0, 10)) },
    {
      key: 'actions',
      header: 'Decision',
      align: 'right',
      render: (c) => (
        <span className="inline-flex flex-wrap justify-end gap-sm">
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

  const userColumns: Column<UserListItem>[] = [
    { key: 'name', header: 'Name', primary: true, render: (u) => u.fullName },
    { key: 'email', header: 'Email', render: (u) => u.email },
    { key: 'role', header: 'Role', render: (u) => u.role },
    {
      key: 'status',
      header: 'Status',
      render: (u) => <StatusDot tone={STATUS_TONE[u.status]} label={u.status} />,
    },
    {
      key: 'joined',
      header: 'Joined',
      render: (u) => formatDate(u.createdAt.slice(0, 10)),
    },
    {
      key: 'manage',
      header: 'Action',
      align: 'right',
      render: (u) => (
        <Button variant="secondary" onClick={() => setSelectedUser(u)}>
          Manage
        </Button>
      ),
    },
  ];

  const totalPages = directory.data ? Math.max(1, Math.ceil(directory.data.total / directory.data.pageSize)) : 1;

  return (
    <>
      <PageHeader
        description="Approve customer registrations, create staff accounts, and manage roles and access."
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus size={18} aria-hidden="true" />
            Add staff
          </Button>
        }
      />

      <Panel className="mb-xl" title="Customers waiting for approval" flush>
        {pending.isLoading ? (
          <p className="px-lg py-xl text-body-md text-ink-muted">Loading</p>
        ) : pending.isError ? (
          <p role="alert" className="px-lg py-xl text-body-md text-brick-text">
            Could not load customers. Refresh the page and try again.
          </p>
        ) : (
          <DataTable
            caption="Customers waiting for approval"
            columns={pendingColumns}
            rows={pending.data ?? []}
            rowKey={(c) => c.id}
            empty={<EmptyState title="No customers are waiting" description="New registrations will appear here." />}
          />
        )}
      </Panel>

      <Panel title="All users" flush>
        <div className="grid grid-cols-1 gap-md border-b border-border bg-surface-subtle p-lg md:grid-cols-3">
          <TextField
            label="Search users"
            placeholder="Name or email"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          <SelectField
            label="Role"
            options={ROLE_OPTIONS}
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value as Role | '');
              setPage(1);
            }}
          />
          <SelectField
            label="Status"
            options={STATUS_OPTIONS}
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as UserStatus | '');
              setPage(1);
            }}
          />
        </div>

        {directory.isLoading ? (
          <p className="px-lg py-xl text-body-md text-ink-muted">Loading</p>
        ) : directory.isError ? (
          <p role="alert" className="px-lg py-xl text-body-md text-brick-text">
            Could not load users. Refresh the page and try again.
          </p>
        ) : (
          <>
            <DataTable
              caption="User directory"
              columns={userColumns}
              rows={directory.data?.items ?? []}
              rowKey={(u) => u.id}
              empty={<EmptyState title="No matching users" description="Adjust your search or filters." />}
            />
            {directory.data && directory.data.total > directory.data.pageSize ? (
              <div className="flex flex-wrap items-center justify-between gap-sm border-t border-border px-lg py-md text-body-md text-ink-muted">
                <span className="tabular-nums">{`Page ${page} of ${totalPages} (${directory.data.total} users)`}</span>
                <div className="flex gap-sm">
                  <Button variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                    Previous
                  </Button>
                  <Button variant="secondary" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                    Next
                  </Button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </Panel>

      <CreateStaffModal open={createOpen} onClose={() => setCreateOpen(false)} />
      <UserDetailsModal user={selectedUser} onClose={() => setSelectedUser(null)} />
    </>
  );
}
