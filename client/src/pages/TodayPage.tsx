import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ROLES, formatKsh, type PendingCustomer } from '@ziwani/shared';
import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  BarChart,
  Button,
  DataTable,
  EmptyState,
  LineChart,
  PageHeader,
  Panel,
  StatusDot,
  useToast,
  type Column,
  type StatusTone,
} from '../components';
import { AuditLogPanel } from '../features/admin/AuditLogPanel';
import { useAuth } from '../features/auth/AuthContext';
import { useDashboardActions } from '../features/dashboard/DashboardActions';
import { ApiError } from '../lib/api';
import { formatDate, formatNumber, formatShillingsCompact, formatShortDate, formatWeekday } from '../lib/format';
import {
  getMockToday,
  summarise,
  type AttentionAction,
  type HouseRecordStatus,
  type HouseRow,
} from '../lib/mockToday';
import { dashboardService } from '../services/dashboard';
import { usersService } from '../services/users';

const STATUS: Record<HouseRecordStatus, { tone: StatusTone; label: string }> = {
  RECORDED: { tone: 'green', label: 'Recorded' },
  NOT_RECORDED: { tone: 'grey', label: 'Not recorded' },
  NEEDS_ATTENTION: { tone: 'brick', label: 'Needs attention' },
};

export function TodayPage() {
  const { user } = useAuth();
  if (user?.role === 'ADMIN') return <AdminDashboardView />;
  return <StaffTodayDemoView />;
}

function AdminDashboardView() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const query = useQuery({
    queryKey: ['admin-dashboard'],
    queryFn: dashboardService.admin,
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

  if (query.isLoading) {
    return (
      <>
        <PageHeader title="Admin dashboard" description="Live farm administration overview." />
        <Panel>
          <p className="py-xl text-body-md text-ink-muted">Loading dashboard data</p>
        </Panel>
      </>
    );
  }

  if (query.isError || !query.data) {
    return (
      <>
        <PageHeader title="Admin dashboard" description="Live farm administration overview." />
        <Panel>
          <div className="flex flex-col items-start gap-md py-lg">
            <p role="alert" className="text-body-md text-brick-text">
              {query.error instanceof ApiError ? query.error.message : 'Could not load dashboard data.'}
            </p>
            <Button variant="secondary" onClick={() => void query.refetch()}>
              Try again
            </Button>
          </div>
        </Panel>
      </>
    );
  }

  const d = query.data;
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
    { name: 'Flocks & houses', status: 'Awaiting module', detail: 'Scheduled for Phase 2' },
    { name: 'Eggs & daily records', status: 'Awaiting module', detail: 'Scheduled for Phase 3' },
    { name: 'Feed, health & procurement', status: 'Awaiting module', detail: 'Scheduled for Phase 4' },
    { name: 'Finance & accounting', status: 'Awaiting module', detail: 'Scheduled for Phase 5' },
    { name: 'Customers, orders & deliveries', status: 'Awaiting module', detail: 'Scheduled for Phase 6–7' },
  ];

  return (
    <>
      <PageHeader
        title="Admin dashboard"
        description={`${formatWeekday(todayIso)}, ${formatDate(todayIso)}`}
        actions={
          <div className="flex items-center gap-md">
            <StatusDot
              tone="green"
              label={`API ${d.systemHealth.status} (${d.systemHealth.database})`}
            />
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

        <Panel title="Farm & finance KPIs (awaiting modules)">
          <dl className="grid grid-cols-2 gap-md sm:grid-cols-3">
            {[
              ['Active birds', 'Awaiting Flocks'],
              ['Eggs today', 'Awaiting Eggs'],
              ['Production rate', 'Awaiting Flocks/Eggs'],
              ['Sales (KES)', 'Awaiting Orders'],
              ['Expenses (KES)', 'Awaiting Finance'],
              ['Net operating', 'Awaiting Finance'],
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

function StaffTodayDemoView() {
  // Demonstration data for MANAGER / WORKER until Phase 2-4 endpoints exist.
  const data = useMemo(() => getMockToday(), []);
  const totals = useMemo(() => summarise(data), [data]);
  const navigate = useNavigate();
  const { openRecordEggs, openRecordWeight, notBuilt } = useDashboardActions();

  const run = (action: AttentionAction) => {
    switch (action.type) {
      case 'record-eggs':
        return openRecordEggs(action.houseId);
      case 'record-weight':
        return openRecordWeight(action.houseId);
      case 'navigate':
        return navigate(action.to);
      case 'not-built':
        return notBuilt();
    }
  };

  const houseAction = (h: HouseRow): AttentionAction =>
    h.kind === 'BROILER'
      ? { type: 'record-weight', houseId: h.id, label: 'Record weight' }
      : { type: 'record-eggs', houseId: h.id, label: 'Record eggs' };

  const columns: Column<HouseRow>[] = [
    { key: 'code', header: 'House', primary: true, render: (h) => h.code },
    { key: 'kind', header: 'Type', render: (h) => (h.kind === 'LAYER' ? 'Layers' : 'Broilers') },
    { key: 'birds', header: 'Birds', align: 'right', render: (h) => formatNumber(h.birds) },
    { key: 'eggs', header: 'Eggs today', align: 'right', render: (h) => (h.eggsToday === null ? '-' : formatNumber(h.eggsToday)) },
    { key: 'mort', header: 'Deaths today', align: 'right', render: (h) => formatNumber(h.mortalityToday) },
    { key: 'feed', header: 'Feed used (kg)', align: 'right', render: (h) => formatNumber(h.feedKgToday) },
    {
      key: 'status',
      header: 'Records',
      render: (h) => <StatusDot tone={STATUS[h.status].tone} label={STATUS[h.status].label} />,
    },
    {
      key: 'action',
      header: 'Action',
      align: 'right',
      render: (h) => {
        const action = houseAction(h);
        return (
          <Button variant="secondary" onClick={() => run(action)}>
            {action.label}
          </Button>
        );
      },
    },
  ];

  const summary = [
    { label: 'Houses', value: formatNumber(totals.houseCount) },
    { label: 'Birds', value: formatNumber(totals.birds) },
    { label: 'Eggs collected', value: formatNumber(totals.eggsToday) },
    { label: 'Deaths today', value: formatNumber(totals.mortalityToday) },
    { label: 'Feed used (kg)', value: formatNumber(totals.feedKgToday) },
    { label: 'Income today', value: formatKsh(totals.incomeTodayMinor) },
  ];

  const n = totals.attentionCount;
  const dot: Record<string, string> = { amber: 'bg-grain-amber', brick: 'bg-brick', grey: 'bg-ink-subtle' };

  return (
    <>
      <PageHeader title="Today" description={`${formatWeekday(data.date)}, ${formatDate(data.date)}`} />

      <div
        role="note"
        className="mb-xl rounded-control border border-grain-amber bg-grain-amber-tint px-lg py-md text-body-md text-grain-amber-text"
      >
        Demonstration data. These figures are examples and are not Ziwani Poultry Farm records.
      </div>

      <dl className="mb-xl grid grid-cols-2 gap-px overflow-hidden rounded-panel border border-border bg-border sm:grid-cols-3 lg:grid-cols-6">
        {summary.map((s) => (
          <div key={s.label} className="bg-white p-lg">
            <dt className="text-label-sm text-ink-muted">{s.label}</dt>
            <dd className="mt-xs text-numeric-stat text-ink tabular-nums">{s.value}</dd>
          </div>
        ))}
      </dl>

      <Panel
        className="mb-xl"
        title="Needs attention"
        action={<span className="text-body-md text-ink-muted">{`${n} ${n === 1 ? 'thing needs' : 'things need'} attention today`}</span>}
        flush
      >
        <ul className="divide-y divide-border">
          {data.attention.map((item) => (
            <li key={item.id} className="flex flex-col gap-sm px-lg py-md sm:flex-row sm:items-center sm:justify-between">
              <span className="flex items-start gap-sm text-body-md text-ink">
                <span aria-hidden="true" className={`mt-[6px] h-2 w-2 shrink-0 rounded-full ${dot[item.tone]}`} />
                {item.text}
              </span>
              <Button variant="secondary" className="self-start sm:self-auto" onClick={() => run(item.action)}>
                {item.action.label}
              </Button>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel className="mb-xl" title="House board" flush>
        <DataTable caption="House board" columns={columns} rows={data.houses} rowKey={(h) => h.id} />
      </Panel>

      <div className="grid grid-cols-1 gap-xl lg:grid-cols-2">
        <Panel title="Eggs collected, last 14 days">
          <LineChart
            ariaLabel="Line chart of eggs collected per day over the last 14 days (demonstration data)"
            data={data.eggTrend.map((d) => ({ label: formatShortDate(d.date), value: d.eggs }))}
            formatValue={formatNumber}
          />
        </Panel>
        <Panel title="Income and expenses, last 7 days">
          <BarChart
            ariaLabel="Bar chart of income and expenses per day over the last 7 days (demonstration data)"
            series={[
              { name: 'Income', color: '#1F4D3A' },
              { name: 'Expenses', color: '#E8A317' },
            ]}
            data={data.money.map((d) => ({ label: formatShortDate(d.date), values: [d.incomeMinor, d.expensesMinor] }))}
            formatValue={(v) => `KSh ${formatShillingsCompact(v)}`}
          />
        </Panel>
      </div>
    </>
  );
}
