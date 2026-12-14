import { useQuery } from '@tanstack/react-query';
import { HOUSE_STATUSES, HOUSE_TYPES, type HouseItem, type HouseStatus, type HouseType } from '@ziwani/shared';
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
import { CreateHouseModal } from '../features/houses/CreateHouseModal';
import { HOUSE_STATUS_LABEL, HOUSE_TYPE_LABEL, getOccupancyState } from '../features/houses/houseLabels';
import { formatNumber } from '../lib/format';
import { housesService } from '../services/houses';

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  ...HOUSE_STATUSES.map((s) => ({ value: s, label: HOUSE_STATUS_LABEL[s] })),
];

const TYPE_OPTIONS = [
  { value: '', label: 'All types' },
  ...HOUSE_TYPES.map((t) => ({ value: t, label: HOUSE_TYPE_LABEL[t] })),
];

export function HousesPage() {
  const { user } = useAuth();
  const canManage = user?.role === 'ADMIN' || user?.role === 'MANAGER';

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<HouseStatus | ''>('');
  const [typeFilter, setTypeFilter] = useState<HouseType | ''>('');
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);

  const listQuery = useQuery({
    queryKey: ['houses', search, statusFilter, typeFilter, page],
    queryFn: () =>
      housesService.list({
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(typeFilter ? { houseType: typeFilter } : {}),
        page,
        pageSize: 15,
      }),
  });

  const summaryQuery = useQuery({
    queryKey: ['houses-summary'],
    queryFn: async () => {
      const [all, active, maint, inactive] = await Promise.all([
        housesService.list({ page: 1, pageSize: 1 }),
        housesService.list({ status: 'ACTIVE', page: 1, pageSize: 1 }),
        housesService.list({ status: 'MAINTENANCE', page: 1, pageSize: 1 }),
        housesService.list({ status: 'INACTIVE', page: 1, pageSize: 1 }),
      ]);
      return {
        total: all.total,
        active: active.total,
        maintenance: maint.total,
        inactive: inactive.total,
      };
    },
  });

  const columns: Column<HouseItem>[] = [
    {
      key: 'code',
      header: 'Code',
      primary: true,
      render: (h) => (
        <Link to={`/houses/${h.id}`} className="font-medium text-pine underline">
          {h.code}
        </Link>
      ),
    },
    { key: 'name', header: 'Name', render: (h) => h.name },
    { key: 'type', header: 'Type', render: (h) => HOUSE_TYPE_LABEL[h.houseType] },
    { key: 'section', header: 'Section', render: (h) => h.section ?? '-' },
    { key: 'capacity', header: 'Capacity', align: 'right', render: (h) => formatNumber(h.capacity) },
    { key: 'occupancy', header: 'Occupancy', align: 'right', render: (h) => formatNumber(h.currentOccupancy) },
    { key: 'available', header: 'Available', align: 'right', render: (h) => formatNumber(h.availableCapacity) },
    {
      key: 'pct',
      header: 'Occupancy %',
      align: 'right',
      render: (h) => `${getOccupancyState(h).percent}%`,
    },
    {
      key: 'status',
      header: 'Status',
      render: (h) => {
        const st = getOccupancyState(h);
        return <StatusDot tone={st.tone} label={st.label} />;
      },
    },
    {
      key: 'actions',
      header: 'Action',
      align: 'right',
      render: (h) => (
        <Link to={`/houses/${h.id}`} className={buttonClasses('secondary')}>
          View
        </Link>
      ),
    },
  ];

  const totalPages = listQuery.data ? Math.max(1, Math.ceil(listQuery.data.total / listQuery.data.pageSize)) : 1;

  return (
    <>
      <PageHeader
        title="Houses"
        description="Register poultry houses, track capacity, and monitor occupancy."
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
                Add house
              </Button>
            ) : null}
          </>
        }
      />

      <dl className="mb-xl grid grid-cols-2 gap-px overflow-hidden rounded-panel border border-border bg-border sm:grid-cols-4">
        {[
          ['Total houses', summaryQuery.data?.total],
          ['Active', summaryQuery.data?.active],
          ['Under maintenance', summaryQuery.data?.maintenance],
          ['Inactive', summaryQuery.data?.inactive],
        ].map(([label, val]) => (
          <div key={String(label)} className="bg-white p-lg">
            <dt className="text-label-sm text-ink-muted">{label}</dt>
            <dd className="mt-xs text-numeric-stat text-ink tabular-nums">
              {val === undefined ? '—' : formatNumber(val as number)}
            </dd>
          </div>
        ))}
      </dl>

      <Panel title="House directory" flush>
        <div className="grid grid-cols-1 gap-md border-b border-border bg-surface-subtle p-lg md:grid-cols-3">
          <TextField
            label="Search houses"
            placeholder="Code, name or section"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          <SelectField
            label="Status"
            options={STATUS_OPTIONS}
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as HouseStatus | '');
              setPage(1);
            }}
          />
          <SelectField
            label="House type"
            options={TYPE_OPTIONS}
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value as HouseType | '');
              setPage(1);
            }}
          />
        </div>

        {listQuery.isLoading ? (
          <div className="flex flex-col gap-sm p-lg" role="status" aria-label="Loading houses">
            <div className="h-10 rounded-control bg-surface-subtle" />
            <div className="h-10 rounded-control bg-surface-subtle" />
            <div className="h-10 rounded-control bg-surface-subtle" />
          </div>
        ) : listQuery.isError ? (
          <div className="flex flex-col items-start gap-md p-lg">
            <p role="alert" className="text-body-md text-brick-text">
              Could not load houses. Refresh and try again.
            </p>
            <Button variant="secondary" onClick={() => void listQuery.refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <>
            <DataTable
              caption="Poultry houses"
              columns={columns}
              rows={listQuery.data?.items ?? []}
              rowKey={(h) => h.id}
              empty={
                <EmptyState
                  title="No houses recorded"
                  description={
                    canManage
                      ? 'Register your first poultry house to begin tracking capacity.'
                      : 'No poultry houses match your search or filter.'
                  }
                  action={
                    canManage && !search && !statusFilter && !typeFilter ? (
                      <Button onClick={() => setCreateOpen(true)}>Add house</Button>
                    ) : undefined
                  }
                />
              }
            />
            {listQuery.data && listQuery.data.total > listQuery.data.pageSize ? (
              <div className="flex items-center justify-between border-t border-border px-lg py-md text-body-md text-ink-muted">
                <span className="tabular-nums">{`Page ${page} of ${totalPages} (${listQuery.data.total} houses)`}</span>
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

      {canManage ? <CreateHouseModal open={createOpen} onClose={() => setCreateOpen(false)} /> : null}
    </>
  );
}
