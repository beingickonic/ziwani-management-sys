import { formatKsh } from '@ziwani/shared';
import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BarChart,
  Button,
  DataTable,
  LineChart,
  PageHeader,
  Panel,
  StatusDot,
  type Column,
  type StatusTone,
} from '../components';
import { useDashboardActions } from '../features/dashboard/DashboardActions';
import { formatDate, formatNumber, formatShillingsCompact, formatShortDate, formatWeekday } from '../lib/format';
import {
  getMockToday,
  summarise,
  type AttentionAction,
  type HouseRecordStatus,
  type HouseRow,
} from '../lib/mockToday';

const STATUS: Record<HouseRecordStatus, { tone: StatusTone; label: string }> = {
  RECORDED: { tone: 'green', label: 'Recorded' },
  NOT_RECORDED: { tone: 'grey', label: 'Not recorded' },
  NEEDS_ATTENTION: { tone: 'brick', label: 'Needs attention' },
};

export function TodayPage() {
  // Demonstration data. Replace with a real "today" endpoint later.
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
