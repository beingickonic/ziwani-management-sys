import { useQuery } from '@tanstack/react-query';
import {
  FEED_MOVEMENT_TYPES,
  formatKg,
  gramsToKg,
  type FeedMovementType,
  type FeedStockMovementItem,
  type FeedTypeItem,
} from '@ziwani/shared';
import { Plus, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Button,
  DataTable,
  EmptyState,
  LineChart,
  PageHeader,
  Panel,
  SelectField,
  StatusDot,
  TextField,
  type Column,
} from '../components';
import { useAuth } from '../features/auth/AuthContext';
import { AdjustFeedModal } from '../features/feed/AdjustFeedModal';
import { FeedTypeModal } from '../features/feed/FeedTypeModal';
import { FEED_MOVEMENT_LABEL, FEED_MOVEMENT_TONE } from '../features/feed/feedLabels';
import { IssueFeedModal } from '../features/feed/IssueFeedModal';
import { ReceiveFeedModal } from '../features/feed/ReceiveFeedModal';
import { ReverseMovementModal } from '../features/feed/ReverseMovementModal';
import { HOUSE_TYPE_LABEL } from '../features/houses/houseLabels';
import { formatDate, formatNumber, formatShortDate } from '../lib/format';
import { feedService } from '../services/feed';

const PERIOD_OPTIONS = [
  { value: '7', label: 'Last 7 days' },
  { value: '14', label: 'Last 14 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
];

const MOVEMENT_TYPE_OPTIONS = [
  { value: '', label: 'All movement types' },
  ...FEED_MOVEMENT_TYPES.map((t) => ({ value: t, label: FEED_MOVEMENT_LABEL[t] })),
];

export function FeedPage() {
  const { user } = useAuth();
  const canManage = user?.role === 'ADMIN' || user?.role === 'MANAGER';

  const [days, setDays] = useState(14);
  const [search, setSearch] = useState('');
  const [feedTypeFilter, setFeedTypeFilter] = useState('');
  const [movementTypeFilter, setMovementTypeFilter] = useState<FeedMovementType | ''>('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);

  const [typeModalOpen, setTypeModalOpen] = useState(false);
  const [editingType, setEditingType] = useState<FeedTypeItem | null>(null);
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [issueOpen, setIssueOpen] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [reversingMovement, setReversingMovement] = useState<FeedStockMovementItem | null>(null);

  const typesQuery = useQuery({ queryKey: ['feed-types'], queryFn: feedService.listTypes });
  const summaryQuery = useQuery({ queryKey: ['feed-summary', days], queryFn: () => feedService.summary(days) });
  const movementsQuery = useQuery({
    queryKey: ['feed-movements', search, feedTypeFilter, movementTypeFilter, fromDate, toDate, page],
    queryFn: () =>
      feedService.listMovements({
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(feedTypeFilter ? { feedTypeId: Number(feedTypeFilter) } : {}),
        ...(movementTypeFilter ? { movementType: movementTypeFilter } : {}),
        ...(fromDate ? { from: fromDate } : {}),
        ...(toDate ? { to: toDate } : {}),
        page,
        pageSize: 15,
      }),
  });

  const feedTypes = typesQuery.data ?? [];
  const sum = summaryQuery.data;

  const typeOptions = [
    { value: '', label: 'All feed types' },
    ...feedTypes.map((ft) => ({ value: String(ft.id), label: `${ft.code} — ${ft.name}` })),
  ];

  const feedTypeColumns: Column<FeedTypeItem>[] = [
    { key: 'code', header: 'Code', primary: true, render: (ft) => ft.code },
    { key: 'name', header: 'Feed type', render: (ft) => ft.name },
    {
      key: 'category',
      header: 'Category',
      render: (ft) => (ft.poultryCategory ? HOUSE_TYPE_LABEL[ft.poultryCategory] : '-'),
    },
    { key: 'stock', header: 'Current stock', align: 'right', render: (ft) => formatKg(ft.currentStockGrams) },
    {
      key: 'threshold',
      header: 'Threshold',
      align: 'right',
      render: (ft) => (ft.lowStockThresholdGrams !== null ? formatKg(ft.lowStockThresholdGrams) : '-'),
    },
    {
      key: 'status',
      header: 'Status',
      render: (ft) => {
        if (!ft.isActive) return <StatusDot tone="grey" label="Inactive" />;
        if (ft.isLowStock) return <StatusDot tone="brick" label="Low stock" />;
        return <StatusDot tone="green" label="Active" />;
      },
    },
    ...(canManage
      ? [
          {
            key: 'action',
            header: 'Action',
            align: 'right' as const,
            render: (ft: FeedTypeItem) => (
              <Button
                variant="secondary"
                onClick={() => {
                  setEditingType(ft);
                  setTypeModalOpen(true);
                }}
              >
                Edit
              </Button>
            ),
          },
        ]
      : []),
  ];

  const movementColumns: Column<FeedStockMovementItem>[] = [
    { key: 'date', header: 'Date', render: (m) => formatDate(m.movementDate) },
    {
      key: 'type',
      header: 'Movement',
      primary: true,
      render: (m) => <StatusDot tone={FEED_MOVEMENT_TONE[m.movementType]} label={FEED_MOVEMENT_LABEL[m.movementType]} />,
    },
    { key: 'feed', header: 'Feed', render: (m) => `${m.feedTypeCode} — ${m.feedTypeName}` },
    {
      key: 'qty',
      header: 'Quantity',
      align: 'right',
      render: (m) => `${m.quantityDeltaGrams > 0 ? '+' : ''}${formatKg(m.quantityDeltaGrams)}`,
    },
    { key: 'after', header: 'Balance after', align: 'right', render: (m) => formatKg(m.balanceAfterGrams) },
    {
      key: 'target',
      header: 'Flock / House',
      render: (m) =>
        m.flockId && m.flockReference ? (
          <Link to={`/flocks/${m.flockId}`} className="text-pine underline">
            {m.flockReference} {m.houseCode ? `(${m.houseCode})` : ''}
          </Link>
        ) : (
          '-'
        ),
    },
    { key: 'reason', header: 'Ref / Reason', render: (m) => m.reason ?? m.referenceNo ?? '-' },
    { key: 'user', header: 'Recorded by', render: (m) => m.recordedByName },
    ...(canManage
      ? [
          {
            key: 'action',
            header: 'Action',
            align: 'right' as const,
            render: (m: FeedStockMovementItem) =>
              m.movementType === 'STOCK_REVERSAL' ? (
                <span className="text-label-sm text-ink-muted">Reversal</span>
              ) : m.isReversed ? (
                <span className="text-label-sm text-ink-muted">Reversed</span>
              ) : (
                <Button variant="secondary" onClick={() => setReversingMovement(m)}>
                  Reverse
                </Button>
              ),
          },
        ]
      : []),
  ];

  const totalPages = movementsQuery.data
    ? Math.max(1, Math.ceil(movementsQuery.data.total / movementsQuery.data.pageSize))
    : 1;
  const hasFilters = Boolean(search || feedTypeFilter || movementTypeFilter || fromDate || toDate);

  return (
    <>
      <PageHeader
        title="Feed"
        description="Manage feed types, stock balances (kg), flock feed issues, and movement history."
        actions={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                void typesQuery.refetch();
                void summaryQuery.refetch();
                void movementsQuery.refetch();
              }}
            >
              <RefreshCw size={16} aria-hidden="true" />
              Refresh
            </Button>
            {canManage ? (
              <>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setEditingType(null);
                    setTypeModalOpen(true);
                  }}
                >
                  <Plus size={16} aria-hidden="true" />
                  Add feed type
                </Button>
                <Button variant="secondary" onClick={() => setReceiveOpen(true)}>
                  Receive stock
                </Button>
                <Button variant="secondary" onClick={() => setAdjustOpen(true)}>
                  Adjust stock
                </Button>
                <Button onClick={() => setIssueOpen(true)}>Issue feed</Button>
              </>
            ) : null}
          </>
        }
      />

      <dl className="mb-xl grid grid-cols-2 gap-px overflow-hidden rounded-panel border border-border bg-border sm:grid-cols-4">
        <div className="bg-white p-lg">
          <dt className="text-label-sm text-ink-muted">Available stock</dt>
          <dd className="mt-xs text-numeric-stat text-ink tabular-nums">
            {sum ? formatKg(sum.totalStockGrams) : '—'}
          </dd>
        </div>
        <div className="bg-white p-lg">
          <dt className="text-label-sm text-ink-muted">Consumed today</dt>
          <dd className="mt-xs text-numeric-stat text-ink tabular-nums">
            {sum ? formatKg(sum.todayConsumedGrams) : '—'}
          </dd>
        </div>
        <div className="bg-white p-lg">
          <dt className="text-label-sm text-ink-muted">Last 7 days issued</dt>
          <dd className="mt-xs text-numeric-stat text-ink tabular-nums">
            {sum ? formatKg(sum.weeklyConsumedGrams) : '—'}
          </dd>
        </div>
        <div className="bg-white p-lg">
          <dt className="text-label-sm text-ink-muted">Low-stock alerts</dt>
          <dd className="mt-xs text-numeric-stat text-ink tabular-nums">
            {sum ? formatNumber(sum.lowStockAlerts.length) : '—'}
          </dd>
        </div>
      </dl>

      {sum && sum.lowStockAlerts.length > 0 ? (
        <Panel className="mb-xl" title="Configured low-stock alerts" flush>
          <ul className="divide-y divide-border">
            {sum.lowStockAlerts.map((a) => (
              <li key={a.feedTypeId} className="flex flex-wrap items-center justify-between gap-sm px-lg py-md">
                <StatusDot
                  tone="brick"
                  label={`${a.code} — ${a.name}: ${formatKg(a.currentStockGrams)} remaining (threshold ${formatKg(a.lowStockThresholdGrams)})`}
                />
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      <Panel className="mb-xl" title="Feed inventory by type" flush>
        <DataTable
          caption="Feed inventory"
          columns={feedTypeColumns}
          rows={feedTypes}
          rowKey={(ft) => ft.id}
          empty={
            <EmptyState
              title="No feed types configured"
              description={canManage ? 'Add your first feed type to track stock and flock issues.' : 'No feed types configured yet.'}
              action={
                canManage ? (
                  <Button
                    onClick={() => {
                      setEditingType(null);
                      setTypeModalOpen(true);
                    }}
                  >
                    Add feed type
                  </Button>
                ) : undefined
              }
            />
          }
        />
      </Panel>

      <div className="mb-xl grid grid-cols-1 gap-xl lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Panel
            title="Feed consumption trend (kg)"
            action={
              <div className="w-40">
                <SelectField
                  label="Period"
                  options={PERIOD_OPTIONS}
                  value={String(days)}
                  onChange={(e) => setDays(Number(e.target.value))}
                />
              </div>
            }
          >
            {summaryQuery.isLoading ? (
              <p className="py-xl text-body-md text-ink-muted">Loading consumption trend</p>
            ) : !sum || sum.trend.length === 0 ? (
              <EmptyState title="No feed consumption in period" description="Issued feed records appear here." />
            ) : (
              <LineChart
                ariaLabel="Daily feed consumption trend in kg"
                data={sum.trend.map((t) => ({ label: formatShortDate(t.date), value: gramsToKg(t.consumedGrams) }))}
                formatValue={(v) => `${v} kg`}
              />
            )}
          </Panel>
        </div>

        <Panel title="Consumption by flock (period)" flush>
          <DataTable
            caption="Feed consumption by flock"
            rowKey={(f) => f.flockId}
            rows={sum?.byFlock ?? []}
            columns={[
              {
                key: 'flock',
                header: 'Flock',
                primary: true,
                render: (f) => (
                  <Link to={`/flocks/${f.flockId}`} className="text-pine underline">
                    {f.flockReference}
                  </Link>
                ),
              },
              { key: 'total', header: 'Issued', align: 'right', render: (f) => formatKg(f.consumedGrams) },
            ]}
            empty={<EmptyState title="No flock issues" description="Issue feed to active flocks to track usage." />}
          />
        </Panel>
      </div>

      <Panel title="Stock movement history" flush>
        <div className="grid grid-cols-1 gap-md border-b border-border bg-surface-subtle p-lg md:grid-cols-2 lg:grid-cols-5">
          <TextField
            label="Search movements"
            placeholder="Feed, flock, house or ref"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          <SelectField
            label="Feed type"
            options={typeOptions}
            value={feedTypeFilter}
            onChange={(e) => {
              setFeedTypeFilter(e.target.value);
              setPage(1);
            }}
          />
          <SelectField
            label="Movement type"
            options={MOVEMENT_TYPE_OPTIONS}
            value={movementTypeFilter}
            onChange={(e) => {
              setMovementTypeFilter(e.target.value as FeedMovementType | '');
              setPage(1);
            }}
          />
          <TextField
            label="From date"
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
          />
          <TextField
            label="To date"
            type="date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setPage(1);
            }}
          />
        </div>

        {movementsQuery.isLoading ? (
          <div className="flex flex-col gap-sm p-lg" role="status" aria-label="Loading movements">
            <div className="h-10 rounded-control bg-surface-subtle" />
            <div className="h-10 rounded-control bg-surface-subtle" />
          </div>
        ) : movementsQuery.isError ? (
          <div className="flex flex-col items-start gap-md p-lg">
            <p role="alert" className="text-body-md text-brick-text">
              Could not load feed movements.
            </p>
            <Button variant="secondary" onClick={() => void movementsQuery.refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <>
            <DataTable
              caption="Feed stock movements"
              columns={movementColumns}
              rows={movementsQuery.data?.items ?? []}
              rowKey={(m) => m.id}
              empty={
                <EmptyState
                  title="No stock movements recorded"
                  description={hasFilters ? 'No movements match your filters.' : 'Stock receipts, issues, and adjustments appear here.'}
                />
              }
            />
            {movementsQuery.data && movementsQuery.data.total > movementsQuery.data.pageSize ? (
              <div className="flex items-center justify-between border-t border-border px-lg py-md text-body-md text-ink-muted">
                <span className="tabular-nums">{`Page ${page} of ${totalPages} (${movementsQuery.data.total} movements)`}</span>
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

      {canManage ? (
        <>
          <FeedTypeModal editing={editingType} open={typeModalOpen} onClose={() => setTypeModalOpen(false)} />
          <ReceiveFeedModal feedTypes={feedTypes} open={receiveOpen} onClose={() => setReceiveOpen(false)} />
          <IssueFeedModal feedTypes={feedTypes} open={issueOpen} onClose={() => setIssueOpen(false)} />
          <AdjustFeedModal feedTypes={feedTypes} open={adjustOpen} onClose={() => setAdjustOpen(false)} />
          <ReverseMovementModal
            movement={reversingMovement}
            open={Boolean(reversingMovement)}
            onClose={() => setReversingMovement(null)}
          />
        </>
      ) : null}
    </>
  );
}
