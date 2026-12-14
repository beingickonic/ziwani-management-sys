import { useQuery } from '@tanstack/react-query';
import type { FlockEventItem, FlockItem, HouseStatus } from '@ziwani/shared';
import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Button,
  DataTable,
  EmptyState,
  PageHeader,
  Panel,
  StatusDot,
  type Column,
} from '../components';
import { useAuth } from '../features/auth/AuthContext';
import { EditHouseModal } from '../features/houses/EditHouseModal';
import {
  EVENT_TYPE_LABEL,
  HOUSE_STATUS_LABEL,
  HOUSE_STATUS_TONE,
  HOUSE_TYPE_LABEL,
  getOccupancyState,
} from '../features/houses/houseLabels';
import { HouseStatusModal } from '../features/houses/HouseStatusModal';
import { ApiError } from '../lib/api';
import { formatDate, formatNumber } from '../lib/format';
import { housesService } from '../services/houses';

export function HouseDetailPage() {
  const { id } = useParams();
  const houseId = Number(id);
  const validId = Number.isInteger(houseId) && houseId > 0;
  const { user } = useAuth();
  const canManage = user?.role === 'ADMIN' || user?.role === 'MANAGER';

  const [editOpen, setEditOpen] = useState(false);
  const [targetStatus, setTargetStatus] = useState<HouseStatus | null>(null);

  const houseQuery = useQuery({
    queryKey: ['house', houseId],
    queryFn: () => housesService.get(houseId),
    enabled: validId,
  });
  const flocksQuery = useQuery({
    queryKey: ['house-flocks', houseId],
    queryFn: () => housesService.flocks(houseId),
    enabled: validId && houseQuery.isSuccess,
  });
  const historyQuery = useQuery({
    queryKey: ['house-history', houseId],
    queryFn: () => housesService.history(houseId),
    enabled: validId && houseQuery.isSuccess,
  });

  if (!validId) {
    return (
      <Panel>
        <EmptyState
          title="Invalid house ID"
          description="The house reference in the URL is not valid."
          action={<Link to="/houses" className="text-label-md text-pine underline">Back to houses</Link>}
        />
      </Panel>
    );
  }

  if (houseQuery.isLoading) {
    return (
      <Panel>
        <p className="py-xl text-body-md text-ink-muted" role="status">Loading house details</p>
      </Panel>
    );
  }

  if (houseQuery.isError || !houseQuery.data) {
    return (
      <Panel>
        <div className="flex flex-col items-start gap-md py-lg">
          <p role="alert" className="text-body-md text-brick-text">
            {houseQuery.error instanceof ApiError ? houseQuery.error.message : 'Could not load house details.'}
          </p>
          <Link to="/houses" className="text-label-md text-pine underline">
            Back to houses
          </Link>
        </div>
      </Panel>
    );
  }

  const h = houseQuery.data;
  const occ = getOccupancyState(h);

  const flockColumns: Column<FlockItem>[] = [
    {
      key: 'ref',
      header: 'Reference',
      primary: true,
      render: (f) => (
        <Link to={`/flocks/${f.id}`} className="font-medium text-pine underline">
          {f.reference}
        </Link>
      ),
    },
    {
      key: 'name',
      header: 'Name',
      render: (f) => (
        <Link to={`/flocks/${f.id}`} className="text-pine underline">
          {f.name}
        </Link>
      ),
    },
    { key: 'type', header: 'Type', render: (f) => f.poultryType },
    { key: 'pop', header: 'Population', align: 'right', render: (f) => formatNumber(f.currentPopulation) },
    { key: 'arrival', header: 'Arrival', render: (f) => formatDate(f.arrivalDate) },
    {
      key: 'status',
      header: 'Status',
      render: (f) => <StatusDot tone={f.status === 'ACTIVE' ? 'green' : 'grey'} label={f.status} />,
    },
  ];

  const historyColumns: Column<FlockEventItem>[] = [
    { key: 'date', header: 'Date', render: (e) => formatDate(e.eventDate) },
    { key: 'type', header: 'Activity', primary: true, render: (e) => EVENT_TYPE_LABEL[e.eventType] },
    {
      key: 'desc',
      header: 'Description',
      render: (e) => {
        const parts = [`Flock ${e.flockReference}`];
        if (e.quantityDelta !== 0) {
          parts.push(`${e.quantityDelta > 0 ? '+' : ''}${formatNumber(e.quantityDelta)} birds (${formatNumber(e.populationBefore)} → ${formatNumber(e.populationAfter)})`);
        }
        if (e.fromHouseCode && e.toHouseCode) parts.push(`${e.fromHouseCode} → ${e.toHouseCode}`);
        if (e.reason) parts.push(e.reason);
        return parts.join(' — ');
      },
    },
    { key: 'user', header: 'Recorded by', render: (e) => e.recordedByName },
  ];

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-md">
        <Link to="/houses" className="inline-flex items-center gap-xs text-label-md text-pine underline">
          <ArrowLeft size={16} aria-hidden="true" />
          Houses
        </Link>
        <span aria-hidden="true" className="mx-sm text-ink-muted">/</span>
        <span className="text-label-md text-ink-muted">{h.code}</span>
      </nav>

      <PageHeader
        title={`${h.code} — ${h.name}`}
        description={h.section ? `Section: ${h.section}` : undefined}
        actions={
          canManage ? (
            <>
              <Button variant="secondary" onClick={() => setEditOpen(true)}>
                Edit house
              </Button>
              {h.status !== 'ACTIVE' ? (
                <Button onClick={() => setTargetStatus('ACTIVE')}>Activate</Button>
              ) : null}
              {h.status !== 'MAINTENANCE' ? (
                <Button variant="secondary" onClick={() => setTargetStatus('MAINTENANCE')}>
                  Maintenance
                </Button>
              ) : null}
              {h.status !== 'INACTIVE' ? (
                <Button variant="secondary" onClick={() => setTargetStatus('INACTIVE')}>
                  Deactivate
                </Button>
              ) : null}
            </>
          ) : null
        }
      />

      <div className="mb-xl grid grid-cols-1 gap-xl lg:grid-cols-2">
        <Panel title="House overview">
          <dl className="grid grid-cols-2 gap-md text-body-md">
            <div>
              <dt className="text-label-sm text-ink-muted">House code</dt>
              <dd className="mt-xs font-medium text-ink">{h.code}</dd>
            </div>
            <div>
              <dt className="text-label-sm text-ink-muted">House type</dt>
              <dd className="mt-xs text-ink">{HOUSE_TYPE_LABEL[h.houseType]}</dd>
            </div>
            <div>
              <dt className="text-label-sm text-ink-muted">Status</dt>
              <dd className="mt-xs">
                <StatusDot tone={HOUSE_STATUS_TONE[h.status]} label={HOUSE_STATUS_LABEL[h.status]} />
              </dd>
            </div>
            <div>
              <dt className="text-label-sm text-ink-muted">Section / location</dt>
              <dd className="mt-xs text-ink">{h.section ?? '-'}</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-label-sm text-ink-muted">Description</dt>
              <dd className="mt-xs text-ink">{h.description ?? '-'}</dd>
            </div>
          </dl>
        </Panel>

        <Panel title="Occupancy">
          <div className="flex flex-col gap-lg">
            <div className="flex items-center justify-between">
              <StatusDot tone={occ.tone} label={occ.label} />
              <span className="text-numeric-stat text-ink tabular-nums">{`${occ.percent}%`}</span>
            </div>
            <div
              role="progressbar"
              aria-valuenow={occ.percent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="House occupancy"
              className="h-3 w-full overflow-hidden rounded-control border border-border bg-surface-subtle"
            >
              <div
                className={h.currentOccupancy >= h.capacity ? 'h-full bg-brick' : 'h-full bg-pine'}
                style={{ width: `${occ.percent}%` }}
              />
            </div>
            <dl className="grid grid-cols-3 gap-md border-t border-border pt-md">
              <div>
                <dt className="text-label-sm text-ink-muted">Capacity</dt>
                <dd className="mt-xs text-numeric-stat text-ink tabular-nums">{formatNumber(h.capacity)}</dd>
              </div>
              <div>
                <dt className="text-label-sm text-ink-muted">Occupied</dt>
                <dd className="mt-xs text-numeric-stat text-ink tabular-nums">{formatNumber(h.currentOccupancy)}</dd>
              </div>
              <div>
                <dt className="text-label-sm text-ink-muted">Available</dt>
                <dd className="mt-xs text-numeric-stat text-ink tabular-nums">{formatNumber(h.availableCapacity)}</dd>
              </div>
            </dl>
          </div>
        </Panel>
      </div>

      <Panel className="mb-xl" title="Assigned flocks" flush>
        {flocksQuery.isLoading ? (
          <p className="px-lg py-xl text-body-md text-ink-muted">Loading flocks</p>
        ) : flocksQuery.isError ? (
          <p role="alert" className="px-lg py-xl text-body-md text-brick-text">
            Could not load assigned flocks.
          </p>
        ) : (
          <DataTable
            caption="Assigned flocks"
            columns={flockColumns}
            rows={flocksQuery.data ?? []}
            rowKey={(f) => f.id}
            empty={<EmptyState title="No flocks assigned" description="Flocks placed in this house will appear here." />}
          />
        )}
      </Panel>

      <Panel title="Activity history" flush>
        {historyQuery.isLoading ? (
          <p className="px-lg py-xl text-body-md text-ink-muted">Loading history</p>
        ) : historyQuery.isError ? (
          <p role="alert" className="px-lg py-xl text-body-md text-brick-text">
            Could not load house activity history.
          </p>
        ) : (
          <DataTable
            caption="House activity history"
            columns={historyColumns}
            rows={historyQuery.data ?? []}
            rowKey={(e) => e.id}
            empty={<EmptyState title="No activity recorded yet" description="Placements, transfers, and population events for this house will appear here." />}
          />
        )}
      </Panel>

      {canManage ? (
        <>
          <EditHouseModal house={h} open={editOpen} onClose={() => setEditOpen(false)} />
          <HouseStatusModal house={h} targetStatus={targetStatus} onClose={() => setTargetStatus(null)} />
        </>
      ) : null}
    </>
  );
}
