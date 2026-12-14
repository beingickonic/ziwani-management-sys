import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ROLES, type PendingCustomer } from '@ziwani/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Button,
  DataTable,
  EmptyState,
  PageHeader,
  Panel,
  StatusDot,
  useToast,
  type Column,
} from '../components';
import { AuditLogPanel } from '../features/admin/AuditLogPanel';
import { useAuth } from '../features/auth/AuthContext';
import { FarmOperationalSection } from '../features/dashboard/FarmOperationalSection';
import { ApiError } from '../lib/api';
import { formatDate, formatNumber, formatWeekday } from '../lib/format';
import { dashboardService } from '../services/dashboard';
import { eggsService } from '../services/eggs';
import { feedService } from '../services/feed';
import { usersService } from '../services/users';

export function TodayPage() {
  const { user } = useAuth();
  if (user?.role === 'ADMIN') return <AdminDashboardView />;
  return <StaffOperationalView canManage={user?.role === 'MANAGER'} />;
}

function AdminDashboardView() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [days, setDays] = useState(30);

  const adminQuery = useQuery({
    queryKey: ['admin-dashboard'],
    queryFn: dashboardService.admin,
  });

  const farmQuery = useQuery({
    queryKey: ['farm-overview', days],
    queryFn: () => dashboardService.farmOverview(days),
  });

  const eggsQuery = useQuery({
    queryKey: ['egg-summary', 14],
    queryFn: () => eggsService.summary({ days: 14 }),
  });

  const feedQuery = useQuery({
    queryKey: ['feed-summary', 14],
    queryFn: () => feedService.summary(14),
  });

  const healthOpsQuery = useQuery({
    queryKey: ['health-operations-dashboard', days],
    queryFn: () => dashboardService.healthOperations({ days, nearExpiryDays: 30, expiringSoonDays: 3 }),
  });

  const review = useMutation({
    mutationFn: ({ id, approve }: { id: number; approve: boolean }) =>
      approve ? usersService.approve(id) : usersService.reject(id),
    onSuccess: (_d, vars) => {
      toast.show(vars.approve ? 'Customer approved' : 'Customer rejected');
      void queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['pending-customers'] });
      void queryClient.invalidateQueries({ queryKey: ['users'] });
      void queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
    },
    onError: (err) => toast.show(err instanceof ApiError ? err.message : 'Could not save decision.', 'error'),
  });

  if (adminQuery.isLoading || farmQuery.isLoading || eggsQuery.isLoading || feedQuery.isLoading || healthOpsQuery.isLoading) {
    return (
      <>
        <PageHeader title="Admin dashboard" description="Live farm administration and operational overview." />
        <Panel>
          <p className="py-xl text-body-md text-ink-muted" role="status">
            Loading dashboard data
          </p>
        </Panel>
      </>
    );
  }

  if (
    adminQuery.isError ||
    !adminQuery.data ||
    farmQuery.isError ||
    !farmQuery.data ||
    eggsQuery.isError ||
    !eggsQuery.data ||
    feedQuery.isError ||
    !feedQuery.data ||
    healthOpsQuery.isError ||
    !healthOpsQuery.data
  ) {
    const err = adminQuery.error ?? farmQuery.error ?? eggsQuery.error ?? feedQuery.error ?? healthOpsQuery.error;
    return (
      <>
        <PageHeader title="Admin dashboard" description="Live farm administration and operational overview." />
        <Panel>
          <div className="flex flex-col items-start gap-md py-lg">
            <p role="alert" className="text-body-md text-brick-text">
              {err instanceof ApiError ? err.message : 'Could not load dashboard data.'}
            </p>
            <Button
              variant="secondary"
              onClick={() => {
                void adminQuery.refetch();
                void farmQuery.refetch();
                void eggsQuery.refetch();
                void feedQuery.refetch();
                void healthOpsQuery.refetch();
              }}
            >
              Try again
            </Button>
          </div>
        </Panel>
      </>
    );
  }

  const d = adminQuery.data;
  const farm = farmQuery.data;
  const eggs = eggsQuery.data;
  const feed = feedQuery.data;
  const healthOps = healthOpsQuery.data;
  const todayIso = d.generatedAt.slice(0, 10);

  const liveStats = [
    { label: 'Total users', value: formatNumber(d.users.total) },
    { label: 'Active accounts', value: formatNumber(d.users.active) },
    { label: 'Pending approvals', value: formatNumber(d.users.pendingCustomers) },
    { label: 'Disabled accounts', value: formatNumber(d.users.disabled) },
    { label: 'Locked accounts', value: formatNumber(d.users.lockedOut) },
    { label: 'Unread notifications', value: formatNumber(d.unreadNotifications) },
  ];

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

  const moduleRows = [
    { name: 'Authentication & security', status: 'Live', detail: 'HTTP-only cookie sessions, CSRF, lockout, audit trail' },
    { name: 'Users & customer approvals', status: 'Live', detail: `${formatNumber(d.users.total)} accounts in database` },
    {
      name: 'Houses & flocks',
      status: 'Live',
      detail: `${formatNumber(farm.houses.total)} houses, ${formatNumber(farm.flocks.active)} active flocks (${formatNumber(farm.flocks.currentBirdPopulation)} birds)`,
    },
    {
      name: 'Eggs & daily records',
      status: 'Live',
      detail: `${formatNumber(eggs.today.totalEggs)} eggs today, ${formatNumber(eggs.weekly.totalEggs)} last 7 days`,
    },
    {
      name: 'Feed management',
      status: 'Live',
      detail: `${formatNumber(feed.activeFeedTypes)} active feed types, ${formatNumber(feed.lowStockAlerts.length)} low-stock alerts`,
    },
    {
      name: 'Poultry health & consultations',
      status: 'Live',
      detail: `${formatNumber(healthOps.health.openIncidentsCount)} open incidents, ${formatNumber(healthOps.health.pendingFollowUpsCount)} pending follow-ups`,
    },
    {
      name: 'Vaccinations, medications, treatments & withdrawals',
      status: 'Live',
      detail: `${formatNumber(healthOps.treatments.activeCount)} active treatments, ${formatNumber(healthOps.withdrawals.activeEggCount)} egg / ${formatNumber(healthOps.withdrawals.activeMeatCount)} meat withdrawals`,
    },
    { name: 'Procurement', status: 'Awaiting module', detail: 'Scheduled for Phase 3E' },
    { name: 'Finance & accounting', status: 'Awaiting module', detail: 'Scheduled for Phase 3F' },
    { name: 'Customers, orders & deliveries', status: 'Awaiting module', detail: 'Scheduled for Phase 3D–3G' },
  ];

  return (
    <>
      <PageHeader
        title="Admin dashboard"
        description={`${formatWeekday(todayIso)}, ${formatDate(todayIso)}`}
        actions={
          <div className="flex flex-wrap items-center gap-md">
            <StatusDot tone="green" label={`API ${d.systemHealth.status} (${d.systemHealth.database})`} />
            <Link to="/users" className="text-label-md text-pine underline">
              Manage users
            </Link>
          </div>
        }
      />

      <dl className="mb-xl grid grid-cols-2 gap-px overflow-hidden rounded-panel border border-border bg-border sm:grid-cols-3 lg:grid-cols-6">
        {liveStats.map((s) => (
          <div key={s.label} className="bg-white p-lg">
            <dt className="text-label-sm text-ink-muted">{s.label}</dt>
            <dd className="mt-xs text-numeric-stat text-ink tabular-nums">{s.value}</dd>
          </div>
        ))}
      </dl>

      <div className="mb-xl grid grid-cols-1 gap-xl lg:grid-cols-2">
        <Panel title="Accounts by role">
          <dl className="grid grid-cols-2 gap-md sm:grid-cols-3">
            {ROLES.map((r) => (
              <div key={r} className="rounded-control border border-border bg-surface-subtle p-md">
                <dt className="text-label-sm text-ink-muted">{r.charAt(0) + r.slice(1).toLowerCase()}</dt>
                <dd className="mt-xs text-numeric-stat text-ink tabular-nums">{formatNumber(d.users.byRole[r])}</dd>
              </div>
            ))}
          </dl>
        </Panel>

        <Panel title="Farm & finance KPIs">
          <dl className="grid grid-cols-2 gap-md sm:grid-cols-3">
            <div className="rounded-control border border-border bg-surface-subtle p-md">
              <dt className="text-label-sm text-ink-muted">Active birds</dt>
              <dd className="mt-xs text-numeric-stat text-ink tabular-nums">
                {formatNumber(farm.flocks.currentBirdPopulation)}
              </dd>
              <p className="mt-xs text-label-sm text-ink-muted">Live from Flocks</p>
            </div>
            <div className="rounded-control border border-border bg-surface-subtle p-md">
              <dt className="text-label-sm text-ink-muted">Active flocks</dt>
              <dd className="mt-xs text-numeric-stat text-ink tabular-nums">{formatNumber(farm.flocks.active)}</dd>
              <p className="mt-xs text-label-sm text-ink-muted">Live from Flocks</p>
            </div>
            <div className="rounded-control border border-border bg-surface-subtle p-md">
              <dt className="text-label-sm text-ink-muted">Active houses</dt>
              <dd className="mt-xs text-numeric-stat text-ink tabular-nums">{formatNumber(farm.houses.active)}</dd>
              <p className="mt-xs text-label-sm text-ink-muted">Live from Houses</p>
            </div>
            <div className="rounded-control border border-border bg-surface-subtle p-md">
              <dt className="text-label-sm text-ink-muted">Eggs today</dt>
              <dd className="mt-xs text-numeric-stat text-ink tabular-nums">{formatNumber(eggs.today.totalEggs)}</dd>
              <p className="mt-xs text-label-sm text-ink-muted">Live from Eggs</p>
            </div>
            {[
              ['Sales (KES)', 'Awaiting Orders'],
              ['Expenses (KES)', 'Awaiting Finance'],
            ].map(([label, note]) => (
              <div key={label} className="rounded-control border border-border bg-surface-subtle p-md">
                <dt className="text-label-sm text-ink-muted">{label}</dt>
                <dd className="mt-xs text-numeric-stat text-ink-subtle tabular-nums">—</dd>
                <p className="mt-xs text-label-sm text-ink-muted">{note}</p>
              </div>
            ))}
          </dl>
        </Panel>
      </div>

      <div className="mb-xl">
        <FarmOperationalSection
          overview={farm}
          eggSummary={eggs}
          feedSummary={feed}
          healthOperations={healthOps}
          days={days}
          onDaysChange={setDays}
          canManage
        />
      </div>

      <Panel
        className="mb-xl"
        title="Pending customer approvals"
        action={
          <Link to="/users" className="text-label-md text-pine underline">
            Open user directory
          </Link>
        }
        flush
      >
        <DataTable
          caption="Pending customer approvals"
          columns={pendingColumns}
          rows={d.pendingCustomers}
          rowKey={(c) => c.id}
          empty={<EmptyState title="No customers waiting for approval" description="New customer registrations will appear here." />}
        />
      </Panel>

      <div className="mb-xl">
        <AuditLogPanel />
      </div>

      <Panel title="Module status" flush>
        <ul className="divide-y divide-border">
          {moduleRows.map((m) => (
            <li key={m.name} className="flex flex-col gap-xs px-lg py-md sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-body-medium text-ink">{m.name}</p>
                <p className="text-label-sm text-ink-muted">{m.detail}</p>
              </div>
              <StatusDot tone={m.status === 'Live' ? 'green' : 'grey'} label={m.status} />
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}

function StaffOperationalView({ canManage }: { canManage: boolean }) {
  const [days, setDays] = useState(30);
  const query = useQuery({
    queryKey: ['farm-overview', days],
    queryFn: () => dashboardService.farmOverview(days),
  });

  const eggsQuery = useQuery({
    queryKey: ['egg-summary', 14],
    queryFn: () => eggsService.summary({ days: 14 }),
  });

  const feedQuery = useQuery({
    queryKey: ['feed-summary', 14],
    queryFn: () => feedService.summary(14),
  });

  const healthOpsQuery = useQuery({
    queryKey: ['health-operations-dashboard', days],
    queryFn: () => dashboardService.healthOperations({ days, nearExpiryDays: 30, expiringSoonDays: 3 }),
  });

  if (query.isLoading || eggsQuery.isLoading || feedQuery.isLoading || healthOpsQuery.isLoading) {
    return (
      <>
        <PageHeader
          title="Today"
          description={canManage ? 'Farm operations overview.' : 'Read-only farm operations overview.'}
        />
        <Panel>
          <p className="py-xl text-body-md text-ink-muted" role="status">
            Loading farm overview
          </p>
        </Panel>
      </>
    );
  }

  if (
    query.isError ||
    !query.data ||
    eggsQuery.isError ||
    !eggsQuery.data ||
    feedQuery.isError ||
    !feedQuery.data ||
    healthOpsQuery.isError ||
    !healthOpsQuery.data
  ) {
    const err = query.error ?? eggsQuery.error ?? feedQuery.error ?? healthOpsQuery.error;
    return (
      <>
        <PageHeader
          title="Today"
          description={canManage ? 'Farm operations overview.' : 'Read-only farm operations overview.'}
        />
        <Panel>
          <div className="flex flex-col items-start gap-md py-lg">
            <p role="alert" className="text-body-md text-brick-text">
              {err instanceof ApiError ? err.message : 'Could not load farm overview.'}
            </p>
            <Button
              variant="secondary"
              onClick={() => {
                void query.refetch();
                void eggsQuery.refetch();
                void feedQuery.refetch();
                void healthOpsQuery.refetch();
              }}
            >
              Try again
            </Button>
          </div>
        </Panel>
      </>
    );
  }

  const farm = query.data;
  const todayIso = farm.generatedAt.slice(0, 10);

  return (
    <>
      <PageHeader
        title="Today"
        description={`${formatWeekday(todayIso)}, ${formatDate(todayIso)} — ${canManage ? 'Farm operations' : 'Read-only overview'}`}
        actions={
          canManage ? (
            <div className="flex flex-wrap gap-sm">
              <Link to="/houses" className="text-label-md text-pine underline">
                Houses
              </Link>
              <Link to="/flocks" className="text-label-md text-pine underline">
                Flocks
              </Link>
            </div>
          ) : undefined
        }
      />

      <FarmOperationalSection
        overview={farm}
        eggSummary={eggsQuery.data}
        feedSummary={feedQuery.data}
        healthOperations={healthOpsQuery.data}
        days={days}
        onDaysChange={setDays}
        canManage={canManage}
      />
    </>
  );
}
