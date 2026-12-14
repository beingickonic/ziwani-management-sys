import { useQuery } from '@tanstack/react-query';
import { convertEggsToUnit, type EggCollectionItem } from '@ziwani/shared';
import { Plus, RefreshCw, Settings } from 'lucide-react';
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
  TextField,
  type Column,
} from '../components';
import { useAuth } from '../features/auth/AuthContext';
import { CollectionDetailModal } from '../features/eggs/CollectionDetailModal';
import { EditEggsModal } from '../features/eggs/EditEggsModal';
import { PackagingConfigModal } from '../features/eggs/PackagingConfigModal';
import { RecordEggsModal } from '../features/eggs/RecordEggsModal';
import { POULTRY_TYPE_LABEL } from '../features/flocks/flockLabels';
import { formatDate, formatNumber, formatShortDate } from '../lib/format';
import { eggsService } from '../services/eggs';
import { flocksService } from '../services/flocks';
import { housesService } from '../services/houses';

const PERIOD_OPTIONS = [
  { value: '7', label: 'Last 7 days' },
  { value: '14', label: 'Last 14 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
];

export function EggsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const canRecord = user?.role === 'ADMIN' || user?.role === 'MANAGER';

  const [days, setDays] = useState(14);
  const [search, setSearch] = useState('');
  const [flockFilter, setFlockFilter] = useState('');
  const [houseFilter, setHouseFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [selectedUnitId, setSelectedUnitId] = useState('');

  const [recordOpen, setRecordOpen] = useState(false);
  const [packagingOpen, setPackagingOpen] = useState(false);
  const [detailItem, setDetailItem] = useState<EggCollectionItem | null>(null);
  const [editItem, setEditItem] = useState<EggCollectionItem | null>(null);

  const parsedFlockId = flockFilter ? Number(flockFilter) : undefined;
  const parsedHouseId = houseFilter ? Number(houseFilter) : undefined;

  const summaryQuery = useQuery({
    queryKey: ['egg-summary', days, parsedFlockId, parsedHouseId],
    queryFn: () =>
      eggsService.summary({
        days,
        ...(parsedFlockId ? { flockId: parsedFlockId } : {}),
        ...(parsedHouseId ? { houseId: parsedHouseId } : {}),
      }),
  });

  const listQuery = useQuery({
    queryKey: ['egg-collections', search, flockFilter, houseFilter, fromDate, toDate, page],
    queryFn: () =>
      eggsService.listCollections({
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(parsedFlockId ? { flockId: parsedFlockId } : {}),
        ...(parsedHouseId ? { houseId: parsedHouseId } : {}),
        ...(fromDate ? { from: fromDate } : {}),
        ...(toDate ? { to: toDate } : {}),
        page,
        pageSize: 15,
      }),
  });

  const packagingQuery = useQuery({
    queryKey: ['egg-packaging'],
    queryFn: eggsService.listPackaging,
  });

  const flocksFilterQuery = useQuery({
    queryKey: ['flocks-filter-options'],
    queryFn: () => flocksService.list({ page: 1, pageSize: 100 }),
  });

  const housesFilterQuery = useQuery({
    queryKey: ['houses-filter-options'],
    queryFn: () => housesService.list({ page: 1, pageSize: 100 }),
  });

  const activeUnits = (packagingQuery.data ?? []).filter((u) => u.isActive);
  const activeUnit =
    activeUnits.find((u) => String(u.id) === selectedUnitId) ??
    activeUnits.find((u) => u.isDefault) ??
    null;

  const formatWithUnit = (eggs: number): string => {
    if (!activeUnit || activeUnit.eggsPerUnit <= 1) return `${formatNumber(eggs)} eggs`;
    const conv = convertEggsToUnit(eggs, activeUnit.eggsPerUnit);
    return `${formatNumber(eggs)} eggs (${formatNumber(conv.fullUnits)} ${activeUnit.name} + ${conv.remainderEggs})`;
  };

  const flockOptions = [
    { value: '', label: 'All flocks' },
    ...(flocksFilterQuery.data?.items ?? []).map((f) => ({
      value: String(f.id),
      label: `${f.reference} — ${f.name}`,
    })),
  ];

  const houseOptions = [
    { value: '', label: 'All houses' },
    ...(housesFilterQuery.data?.items ?? []).map((h) => ({
      value: String(h.id),
      label: `${h.code} — ${h.name}`,
    })),
  ];

  const unitOptions = [
    { value: '', label: 'Individual eggs (1)' },
    ...activeUnits.map((u) => ({ value: String(u.id), label: `${u.name} (${u.eggsPerUnit} eggs)` })),
  ];

  const columns: Column<EggCollectionItem>[] = [
    { key: 'date', header: 'Date', primary: true, render: (c) => formatDate(c.collectionDate) },
    {
      key: 'flock',
      header: 'Flock',
      render: (c) => (
        <Link to={`/flocks/${c.flockId}`} className="font-medium text-pine underline">
          {c.flockReference}
        </Link>
      ),
    },
    {
      key: 'house',
      header: 'House',
      render: (c) => (
        <Link to={`/houses/${c.houseId}`} className="text-pine underline">
          {c.houseCode}
        </Link>
      ),
    },
    { key: 'normal', header: 'Normal', align: 'right', render: (c) => formatNumber(c.normalEggs) },
    { key: 'small', header: 'Small', align: 'right', render: (c) => formatNumber(c.smallEggs) },
    { key: 'cracked', header: 'Cracked', align: 'right', render: (c) => formatNumber(c.crackedEggs) },
    { key: 'damaged', header: 'Damaged', align: 'right', render: (c) => formatNumber(c.damagedEggs) },
    { key: 'total', header: 'Total', align: 'right', render: (c) => formatNumber(c.totalEggs) },
    {
      key: 'rate',
      header: 'Laying rate',
      align: 'right',
      render: (c) => (c.layingRatePct !== null ? `${c.layingRatePct}%` : 'N/A'),
    },
    {
      key: 'actions',
      header: 'Action',
      align: 'right',
      render: (c) => (
        <Button variant="secondary" onClick={() => setDetailItem(c)}>
          View
        </Button>
      ),
    },
  ];

  const sum = summaryQuery.data;
  const totalPages = listQuery.data ? Math.max(1, Math.ceil(listQuery.data.total / listQuery.data.pageSize)) : 1;
  const hasFilters = Boolean(search || flockFilter || houseFilter || fromDate || toDate);

  return (
    <>
      <PageHeader
        title="Eggs"
        description="Daily egg collection records, grade breakdown, laying performance, and packaging conversions."
        actions={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                void summaryQuery.refetch();
                void listQuery.refetch();
              }}
            >
              <RefreshCw size={16} aria-hidden="true" />
              Refresh
            </Button>
            {isAdmin ? (
              <Button variant="secondary" onClick={() => setPackagingOpen(true)}>
                <Settings size={16} aria-hidden="true" />
                Packaging units
              </Button>
            ) : null}
            {canRecord ? (
              <Button onClick={() => setRecordOpen(true)}>
                <Plus size={18} aria-hidden="true" />
                Record collection
              </Button>
            ) : null}
          </>
        }
      />

      <dl className="mb-xl grid grid-cols-2 gap-px overflow-hidden rounded-panel border border-border bg-border sm:grid-cols-4">
        <div className="bg-white p-lg">
          <dt className="text-label-sm text-ink-muted">Collected today</dt>
          <dd className="mt-xs text-numeric-stat text-ink tabular-nums">
            {sum ? formatNumber(sum.today.totalEggs) : '—'}
          </dd>
          {sum && activeUnit ? (
            <p className="mt-xs text-label-sm text-ink-muted">{formatWithUnit(sum.today.totalEggs)}</p>
          ) : null}
        </div>
        <div className="bg-white p-lg">
          <dt className="text-label-sm text-ink-muted">Last 7 days</dt>
          <dd className="mt-xs text-numeric-stat text-ink tabular-nums">
            {sum ? formatNumber(sum.weekly.totalEggs) : '—'}
          </dd>
        </div>
        <div className="bg-white p-lg">
          <dt className="text-label-sm text-ink-muted">Last 30 days</dt>
          <dd className="mt-xs text-numeric-stat text-ink tabular-nums">
            {sum ? formatNumber(sum.monthly.totalEggs) : '—'}
          </dd>
        </div>
        <div className="bg-white p-lg">
          <dt className="text-label-sm text-ink-muted">Period laying rate</dt>
          <dd className="mt-xs text-numeric-stat text-ink tabular-nums">
            {sum ? (sum.period.layingRatePct !== null ? `${sum.period.layingRatePct}%` : 'N/A') : '—'}
          </dd>
        </div>
      </dl>

      <div className="mb-xl grid grid-cols-1 gap-xl lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Panel
            title="Production trend"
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
              <p className="py-xl text-body-md text-ink-muted">Loading production trend</p>
            ) : !sum || sum.trend.length === 0 ? (
              <EmptyState
                title="No egg production in selected period"
                description="Record daily egg collections to view production trends."
              />
            ) : (
              <LineChart
                ariaLabel="Daily egg production trend"
                data={sum.trend.map((t) => ({ label: formatShortDate(t.date), value: t.totalEggs }))}
                formatValue={(v) => formatNumber(v)}
              />
            )}
          </Panel>
        </div>

        <Panel
          title="Period grades & conversion"
          action={
            activeUnits.length > 0 ? (
              <div className="w-44">
                <SelectField
                  label="Display unit"
                  options={unitOptions}
                  value={selectedUnitId}
                  onChange={(e) => setSelectedUnitId(e.target.value)}
                />
              </div>
            ) : undefined
          }
        >
          {!sum ? (
            <p className="py-lg text-body-md text-ink-muted">Loading grade totals</p>
          ) : (
            <dl className="flex flex-col gap-sm text-body-md">
              {[
                ['Normal', sum.period.normalEggs],
                ['Small', sum.period.smallEggs],
                ['Cracked', sum.period.crackedEggs],
                ['Damaged', sum.period.damagedEggs],
                ['Total collected', sum.period.totalEggs],
              ].map(([label, val]) => (
                <div key={String(label)} className="flex items-center justify-between border-b border-border pb-sm last:border-b-0 last:pb-0">
                  <dt className="text-ink-muted">{label}</dt>
                  <dd className="font-medium text-ink tabular-nums">{formatWithUnit(val as number)}</dd>
                </div>
              ))}
            </dl>
          )}
        </Panel>
      </div>

      {sum && (sum.byHouse.length > 0 || sum.byFlock.length > 0) ? (
        <div className="mb-xl grid grid-cols-1 gap-xl lg:grid-cols-2">
          <Panel title="Production by house (period)" flush>
            <DataTable
              caption="Egg production by house"
              rowKey={(h) => h.houseId}
              rows={sum.byHouse}
              columns={[
                {
                  key: 'house',
                  header: 'House',
                  primary: true,
                  render: (h) => (
                    <Link to={`/houses/${h.houseId}`} className="text-pine underline">
                      {h.houseCode} — {h.houseName}
                    </Link>
                  ),
                },
                { key: 'cols', header: 'Records', align: 'right', render: (h) => formatNumber(h.collectionsCount) },
                { key: 'total', header: 'Total eggs', align: 'right', render: (h) => formatNumber(h.totalEggs) },
              ]}
            />
          </Panel>

          <Panel title="Production by flock (period)" flush>
            <DataTable
              caption="Egg production by flock"
              rowKey={(f) => f.flockId}
              rows={sum.byFlock}
              columns={[
                {
                  key: 'flock',
                  header: 'Flock',
                  primary: true,
                  render: (f) => (
                    <Link to={`/flocks/${f.flockId}`} className="text-pine underline">
                      {f.flockReference} — {f.flockName}
                    </Link>
                  ),
                },
                { key: 'type', header: 'Type', render: (f) => POULTRY_TYPE_LABEL[f.poultryType] },
                { key: 'total', header: 'Total eggs', align: 'right', render: (f) => formatNumber(f.totalEggs) },
                {
                  key: 'rate',
                  header: 'Laying rate',
                  align: 'right',
                  render: (f) => (f.layingRatePct !== null ? `${f.layingRatePct}%` : 'N/A'),
                },
              ]}
            />
          </Panel>
        </div>
      ) : null}

      <Panel title="Collection directory" flush>
        <div className="grid grid-cols-1 gap-md border-b border-border bg-surface-subtle p-lg md:grid-cols-2 lg:grid-cols-5">
          <TextField
            label="Search collections"
            placeholder="Flock or house"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          <SelectField
            label="Flock"
            options={flockOptions}
            value={flockFilter}
            onChange={(e) => {
              setFlockFilter(e.target.value);
              setPage(1);
            }}
          />
          <SelectField
            label="House"
            options={houseOptions}
            value={houseFilter}
            onChange={(e) => {
              setHouseFilter(e.target.value);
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

        {listQuery.isLoading ? (
          <div className="flex flex-col gap-sm p-lg" role="status" aria-label="Loading collections">
            <div className="h-10 rounded-control bg-surface-subtle" />
            <div className="h-10 rounded-control bg-surface-subtle" />
          </div>
        ) : listQuery.isError ? (
          <div className="flex flex-col items-start gap-md p-lg">
            <p role="alert" className="text-body-md text-brick-text">
              Could not load egg collections.
            </p>
            <Button variant="secondary" onClick={() => void listQuery.refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <>
            <DataTable
              caption="Egg collections"
              columns={columns}
              rows={listQuery.data?.items ?? []}
              rowKey={(c) => c.id}
              empty={
                <EmptyState
                  title="No egg collections recorded"
                  description={
                    hasFilters
                      ? 'No collection records match your filters.'
                      : canRecord
                        ? 'Record your first daily egg collection.'
                        : 'No daily egg collections have been recorded yet.'
                  }
                  action={
                    canRecord && !hasFilters ? (
                      <Button onClick={() => setRecordOpen(true)}>Record collection</Button>
                    ) : undefined
                  }
                />
              }
            />
            {listQuery.data && listQuery.data.total > listQuery.data.pageSize ? (
              <div className="flex items-center justify-between border-t border-border px-lg py-md text-body-md text-ink-muted">
                <span className="tabular-nums">{`Page ${page} of ${totalPages} (${listQuery.data.total} records)`}</span>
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

      {canRecord ? <RecordEggsModal open={recordOpen} onClose={() => setRecordOpen(false)} /> : null}
      {isAdmin ? <PackagingConfigModal open={packagingOpen} onClose={() => setPackagingOpen(false)} /> : null}
      <CollectionDetailModal
        collection={detailItem}
        open={Boolean(detailItem)}
        canEdit={canRecord}
        onEdit={(c) => setEditItem(c)}
        onClose={() => setDetailItem(null)}
      />
      {canRecord && editItem ? (
        <EditEggsModal collection={editItem} open={Boolean(editItem)} onClose={() => setEditItem(null)} />
      ) : null}
    </>
  );
}
