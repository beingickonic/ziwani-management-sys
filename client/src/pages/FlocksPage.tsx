import { useQuery } from '@tanstack/react-query';
import {
  FLOCK_PURPOSES,
  FLOCK_STATUSES,
  POULTRY_TYPES,
  type FlockItem,
  type FlockPurpose,
  type FlockStatus,
  type PoultryType,
} from '@ziwani/shared';
import { Plus, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Button,
  DataTable,
  EmptyState,
  PageHeader,
  Panel,
  SelectField,
  StatusDot,
  TextField,
  buttonClasses,
  type Column,
} from '../components';
import { useAuth } from '../features/auth/AuthContext';
import { CreateFlockModal } from '../features/flocks/CreateFlockModal';
import {
  FLOCK_PURPOSE_LABEL,
  FLOCK_STATUS_LABEL,
  FLOCK_STATUS_TONE,
  POULTRY_TYPE_LABEL,
} from '../features/flocks/flockLabels';
import { formatDate, formatNumber } from '../lib/format';
import { flocksService } from '../services/flocks';
import { housesService } from '../services/houses';

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  ...FLOCK_STATUSES.map((s) => ({ value: s, label: FLOCK_STATUS_LABEL[s] })),
];

const POULTRY_OPTIONS = [
  { value: '', label: 'All types' },
  ...POULTRY_TYPES.map((t) => ({ value: t, label: POULTRY_TYPE_LABEL[t] })),
];

const PURPOSE_OPTIONS = [
  { value: '', label: 'All purposes' },
  ...FLOCK_PURPOSES.map((p) => ({ value: p, label: FLOCK_PURPOSE_LABEL[p] })),
];

export function FlocksPage() {
  const { user } = useAuth();
  const canManage = user?.role === 'ADMIN' || user?.role === 'MANAGER';

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<FlockStatus | ''>('');
  const [typeFilter, setTypeFilter] = useState<PoultryType | ''>('');
  const [purposeFilter, setPurposeFilter] = useState<FlockPurpose | ''>('');
  const [houseFilter, setHouseFilter] = useState<string>('');
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);

  const parsedHouseId = houseFilter ? Number(houseFilter) : undefined;

  const listQuery = useQuery({
    queryKey: ['flocks', search, statusFilter, typeFilter, purposeFilter, houseFilter, page],
    queryFn: () =>
      flocksService.list({
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(typeFilter ? { poultryType: typeFilter } : {}),
        ...(purposeFilter ? { purpose: purposeFilter } : {}),
        ...(parsedHouseId ? { houseId: parsedHouseId } : {}),
        page,
        pageSize: 15,
      }),
  });

  const summaryQuery = useQuery({
    queryKey: ['flocks-summary'],
    queryFn: async () => {
      const firstPage = await flocksService.list({ page: 1, pageSize: 100 });
      const allItems = [...firstPage.items];
      const totalPagesNeeded = Math.ceil(firstPage.total / 100);
      for (let p = 2; p <= totalPagesNeeded; p += 1) {
        const nextPage = await flocksService.list({ page: p, pageSize: 100 });
        allItems.push(...nextPage.items);
      }
      const activeItems = allItems.filter((f) => f.status === 'ACTIVE');
      const birdsPlacedToDate = allItems.reduce((sum, f) => sum + f.initialPopulation, 0);
      const activeBirds = activeItems.reduce((sum, f) => sum + f.currentPopulation, 0);
      return {
        birdsPlacedToDate,
        active: activeItems.length,
        closed: Math.max(0, firstPage.total - activeItems.length),
        activeBirds,
      };
    },
  });

  const housesFilterQuery = useQuery({
    queryKey: ['houses-filter-options'],
    queryFn: () => housesService.list({ page: 1, pageSize: 100 }),
  });

  const houseOptions = [
    { value: '', label: 'All houses' },
    ...(housesFilterQuery.data?.items ?? []).map((h) => ({
      value: String(h.id),
      label: `${h.code} — ${h.name}`,
    })),
  ];

  const columns: Column<FlockItem>[] = [
    {
      key: 'reference',
      header: 'Reference',
      primary: true,
      render: (f) => (
        <Link to={`/flocks/${f.id}`} className="font-medium text-pine underline">
          {f.reference}
        </Link>
      ),
    },
    { key: 'name', header: 'Name', render: (f) => f.name },
    { key: 'type', header: 'Type', render: (f) => POULTRY_TYPE_LABEL[f.poultryType] },
    {
      key: 'breed',
      header: 'Breed',
      hideBelowLg: true,
      render: (f) => (f.breed ? f.breed : <span className="text-ink-muted">Not recorded</span>),
    },
    {
      key: 'purpose',
      header: 'Purpose',
      render: (f) => (f.purpose ? FLOCK_PURPOSE_LABEL[f.purpose] : '-'),
    },
    {
      key: 'house',
      header: 'House',
      render: (f) => (
        <Link to={`/houses/${f.houseId}`} className="text-pine underline">
          {f.houseCode}
        </Link>
      ),
    },
    {
      key: 'initial',
      header: 'Initial',
      align: 'right',
      render: (f) => formatNumber(f.initialPopulation),
    },
    {
      key: 'current',
      header: 'Current',
      align: 'right',
      render: (f) => formatNumber(f.currentPopulation),
    },
    { key: 'arrival', header: 'Arrival', render: (f) => formatDate(f.arrivalDate) },
    {
      key: 'status',
      header: 'Status',
      render: (f) => <StatusDot tone={FLOCK_STATUS_TONE[f.status]} label={FLOCK_STATUS_LABEL[f.status]} />,
    },
    {
      key: 'actions',
      header: 'Action',
      align: 'right',
      render: (f) => (
        <Link to={`/flocks/${f.id}`} className={buttonClasses('secondary')}>
          View
        </Link>
      ),
    },
  ];

  const totalPages = listQuery.data ? Math.max(1, Math.ceil(listQuery.data.total / listQuery.data.pageSize)) : 1;
  const hasFilters = Boolean(search || statusFilter || typeFilter || purposeFilter || houseFilter);

  return (
    <>
      <PageHeader
        description="Register poultry flocks, track house placements, and review lifecycle history."
        actions={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                void listQuery.refetch();
                void summaryQuery.refetch();
              }}
            >
              <RefreshCw size={16} aria-hidden="true" />
              Refresh
            </Button>
            {canManage ? (
              <Button onClick={() => setCreateOpen(true)}>
                <Plus size={18} aria-hidden="true" />
                Add flock
              </Button>
            ) : null}
          </>
        }
      />

      <dl className="mb-xl grid grid-cols-2 gap-px overflow-hidden rounded-panel border border-border bg-border sm:grid-cols-4">
        {[
          ['Birds placed to date', summaryQuery.data?.birdsPlacedToDate],
          ['Active flocks', summaryQuery.data?.active],
          ['Active birds', summaryQuery.data?.activeBirds],
          ['Closed / archived', summaryQuery.data?.closed],
        ].map(([label, val]) => (
          <div key={String(label)} className="bg-white p-lg">
            <dt className="text-label-sm text-ink-muted">{label}</dt>
            <dd className="mt-xs text-numeric-stat text-ink tabular-nums">
              {val === undefined ? '—' : formatNumber(val as number)}
            </dd>
          </div>
        ))}
      </dl>

      <Panel title="Flock directory" flush>
        <div className="grid grid-cols-1 gap-md border-b border-border bg-surface-subtle p-lg md:grid-cols-2 lg:grid-cols-5">
          <TextField
            label="Search flocks"
            placeholder="Reference or name"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          <SelectField
            label="Poultry type"
            options={POULTRY_OPTIONS}
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value as PoultryType | '');
              setPage(1);
            }}
          />
          <SelectField
            label="Status"
            options={STATUS_OPTIONS}
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as FlockStatus | '');
              setPage(1);
            }}
          />
          <SelectField
            label="Purpose"
            options={PURPOSE_OPTIONS}
            value={purposeFilter}
            onChange={(e) => {
              setPurposeFilter(e.target.value as FlockPurpose | '');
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
        </div>

        {listQuery.isLoading ? (
          <div className="flex flex-col gap-sm p-lg" role="status" aria-label="Loading flocks">
            <div className="h-10 rounded-control bg-surface-subtle" />
            <div className="h-10 rounded-control bg-surface-subtle" />
            <div className="h-10 rounded-control bg-surface-subtle" />
          </div>
        ) : listQuery.isError ? (
          <div className="flex flex-col items-start gap-md p-lg">
            <p role="alert" className="text-body-md text-brick-text">
              Could not load flocks. Refresh and try again.
            </p>
            <Button variant="secondary" onClick={() => void listQuery.refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <>
            <DataTable
              caption="Poultry flocks"
              columns={columns}
              rows={listQuery.data?.items ?? []}
              rowKey={(f) => f.id}
              empty={
                <EmptyState
                  title="No flocks recorded"
                  description={
                    hasFilters
                      ? 'No flocks match your search or filter.'
                      : canManage
                        ? 'Register your first flock and assign it to an active house.'
                        : 'No flocks have been registered yet.'
                  }
                  action={
                    canManage && !hasFilters ? (
                      <Button onClick={() => setCreateOpen(true)}>Add flock</Button>
                    ) : undefined
                  }
                />
              }
            />
            {listQuery.data && listQuery.data.total > listQuery.data.pageSize ? (
              <div className="flex flex-wrap items-center justify-between gap-sm border-t border-border px-lg py-md text-body-md text-ink-muted">
                <span className="tabular-nums">{`Page ${page} of ${totalPages} (${listQuery.data.total} flocks)`}</span>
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

      {canManage ? <CreateFlockModal open={createOpen} onClose={() => setCreateOpen(false)} /> : null}
    </>
  );
}
