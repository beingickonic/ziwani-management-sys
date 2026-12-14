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
  const apiUnhealthy = d.systemHealth.status !== 'ok' || d.systemHealth.database !== 'connected';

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
  ];

  return (
    <>
      <PageHeader
        title="Admin dashboard"
        description={`${formatWeekday(todayIso)}, ${formatDate(todayIso)}`}
        actions={
          <div className="flex flex-wrap items-center gap-md">
            {apiUnhealthy ? (
              <p role="alert" className="text-label-sm font-medium text-brick-text">
                Warning: system health check failed ({d.systemHealth.status}, {d.systemHealth.database})
              </p>
            ) : null}
            <Link to="/users" className="text-label-md text-pine underline">
              Manage users
            </Link>
          </div>
        }
      />

      <div className="mb-xl flex flex-wrap items-center gap-md">
        <a
          href="#pending-approvals"
          className="inline-flex items-center gap-sm rounded-panel border border-border bg-white px-lg py-md text-body-md text-ink transition-colors hover:border-pine"
        >
          <span className="text-label-sm text-ink-muted">Pending approvals</span>
          <span className="text-numeric-stat text-pine tabular-nums">
            {formatNumber(d.users.pendingCustomers)}
          </span>
        </a>
        {d.users.lockedOut > 0 ? (
          <Link
            to="/users"
            className="inline-flex items-center gap-sm rounded-panel border border-amber bg-amber-tint px-lg py-md text-body-md text-ink"
          >
            <span className="text-label-sm text-ink-muted">Locked accounts</span>
            <span className="text-numeric-stat text-ink tabular-nums">
              {formatNumber(d.users.lockedOut)}
            </span>
          </Link>
        ) : null}
        {d.users.disabled > 0 ? (
          <Link
            to="/users"
            className="inline-flex items-center gap-sm rounded-panel border border-border bg-surface-subtle px-lg py-md text-body-md text-ink"
          >
            <span className="text-label-sm text-ink-muted">Disabled accounts</span>
            <span className="text-numeric-stat text-ink tabular-nums">
              {formatNumber(d.users.disabled)}
            </span>
          </Link>
        ) : null}
      </div>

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

        <Panel title="Farm KPIs">
          <dl className="grid grid-cols-2 gap-md sm:grid-cols-3">
            <div className="rounded-control border border-border bg-surface-subtle p-md">
              <dt className="text-label-sm text-ink-muted">Active birds</dt>
              <dd className="mt-xs text-numeric-stat text-ink tabular-nums">
                {formatNumber(farm.flocks.currentBirdPopulation)}
              </dd>
            </div>
            <div className="rounded-control border border-border bg-surface-subtle p-md">
              <dt className="text-label-sm text-ink-muted">Active flocks</dt>
              <dd className="mt-xs text-numeric-stat text-ink tabular-nums">{formatNumber(farm.flocks.active)}</dd>
            </div>
            <div className="rounded-control border border-border bg-surface-subtle p-md">
              <dt className="text-label-sm text-ink-muted">Active houses</dt>
              <dd className="mt-xs text-numeric-stat text-ink tabular-nums">{formatNumber(farm.houses.active)}</dd>
            </div>
            <div className="rounded-control border border-border bg-surface-subtle p-md">
              <dt className="text-label-sm text-ink-muted">Available capacity</dt>
              <dd className="mt-xs text-numeric-stat text-ink tabular-nums">
                {formatNumber(farm.houses.availableCapacity)}
              </dd>
            </div>
            <div className="rounded-control border border-border bg-surface-subtle p-md">
              <dt className="text-label-sm text-ink-muted">Eggs today</dt>
              <dd className="mt-xs text-numeric-stat text-ink tabular-nums">{formatNumber(eggs.today.totalEggs)}</dd>
            </div>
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
          hideSummaryStrip
        />
      </div>

      <div id="pending-approvals">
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
      </div>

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
