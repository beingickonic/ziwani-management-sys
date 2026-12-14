import { useQuery } from '@tanstack/react-query';
import type { FlockEventItem } from '@ziwani/shared';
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
import { CloseFlockModal } from '../features/flocks/CloseFlockModal';
import { EditFlockModal } from '../features/flocks/EditFlockModal';
import {
  FLOCK_PURPOSE_LABEL,
  FLOCK_STATUS_LABEL,
  FLOCK_STATUS_TONE,
  POULTRY_TYPE_LABEL,
} from '../features/flocks/flockLabels';
import { TransferFlockModal } from '../features/flocks/TransferFlockModal';
import { PopulationActionModal, type PopulationActionMode } from '../features/flocks/PopulationActionModal';
import { EVENT_TYPE_LABEL } from '../features/houses/houseLabels';
import { ApiError } from '../lib/api';
import { formatDate, formatNumber } from '../lib/format';
import { flocksService } from '../services/flocks';

export function FlockDetailPage() {
  const { id } = useParams();
  const flockId = Number(id);
  const validId = Number.isInteger(flockId) && flockId > 0;
  const { user } = useAuth();
  const canManage = user?.role === 'ADMIN' || user?.role === 'MANAGER';

  const [editOpen, setEditOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [popMode, setPopMode] = useState<PopulationActionMode | null>(null);

  const flockQuery = useQuery({
    queryKey: ['flock', flockId],
    queryFn: () => flocksService.get(flockId),
    enabled: validId,
  });

  const eventsQuery = useQuery({
    queryKey: ['flock-events', flockId],
    queryFn: () => flocksService.events(flockId),
    enabled: validId && flockQuery.isSuccess,
  });

  if (!validId) {
    return (
      <Panel>
        <EmptyState
          title="Invalid flock ID"
          description="The flock reference in the URL is not valid."
          action={<Link to="/flocks" className="text-label-md text-pine underline">Back to flocks</Link>}
        />
      </Panel>
    );
  }

  if (flockQuery.isLoading) {
    return (
      <Panel>
        <p className="py-xl text-body-md text-ink-muted" role="status">Loading flock details</p>
      </Panel>
    );
  }

  if (flockQuery.isError || !flockQuery.data) {
    return (
      <Panel>
        <div className="flex flex-col items-start gap-md py-lg">
          <p role="alert" className="text-body-md text-brick-text">
            {flockQuery.error instanceof ApiError ? flockQuery.error.message : 'Could not load flock details.'}
          </p>
          <Link to="/flocks" className="text-label-md text-pine underline">
            Back to flocks
          </Link>
        </div>
      </Panel>
    );
  }

  const f = flockQuery.data;
  const isActive = f.status === 'ACTIVE';

  const eventColumns: Column<FlockEventItem>[] = [
    { key: 'date', header: 'Date', render: (e) => formatDate(e.eventDate) },
    { key: 'type', header: 'Event', primary: true, render: (e) => EVENT_TYPE_LABEL[e.eventType] },
    {
      key: 'pop',
      header: 'Population',
      render: (e) =>
        e.quantityDelta !== 0
          ? `${e.quantityDelta > 0 ? '+' : ''}${formatNumber(e.quantityDelta)} (${formatNumber(e.populationBefore)} → ${formatNumber(e.populationAfter)})`
          : formatNumber(e.populationAfter),
    },
    {
      key: 'details',
      header: 'Details',
      render: (e) => {
        const parts: string[] = [];
        if (e.fromHouseCode && e.toHouseCode) parts.push(`${e.fromHouseCode} → ${e.toHouseCode}`);
        else if (e.toHouseCode) parts.push(`House ${e.toHouseCode}`);
        if (e.reason) parts.push(e.reason);
        if (e.notes) parts.push(e.notes);
        return parts.length > 0 ? parts.join(' — ') : '-';
      },
    },
    { key: 'user', header: 'Recorded by', render: (e) => e.recordedByName },
  ];

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-md">
        <Link to="/flocks" className="inline-flex items-center gap-xs text-label-md text-pine underline">
          <ArrowLeft size={16} aria-hidden="true" />
          Flocks
        </Link>
        <span aria-hidden="true" className="mx-sm text-ink-muted">/</span>
        <span className="text-label-md text-ink-muted">{f.reference}</span>
      </nav>

      <PageHeader
        title={`${f.reference} — ${f.name}`}
        description={`Assigned house: ${f.houseCode} (${f.houseName})`}
        actions={
          canManage ? (
            <>
              <Button variant="secondary" disabled={!isActive} onClick={() => setPopMode('MORTALITY')}>
                Record mortality
              </Button>
              <Button variant="secondary" disabled={!isActive} onClick={() => setPopMode('ADDITION')}>
                Record addition
              </Button>
              <Button variant="secondary" disabled={!isActive} onClick={() => setPopMode('ADJUSTMENT')}>
                Adjust population
              </Button>
              <Button variant="secondary" disabled={!isActive} onClick={() => setEditOpen(true)}>
                Edit metadata
              </Button>
              <Button variant="secondary" disabled={!isActive} onClick={() => setTransferOpen(true)}>
                Transfer house
              </Button>
              <Button variant="secondary" disabled={!isActive} onClick={() => setCloseOpen(true)}>
                Close flock
              </Button>
            </>
          ) : null
        }
      />

      {!isActive ? (
        <div className="mb-xl rounded-panel border border-border bg-surface-subtle px-lg py-md text-body-md text-ink-muted">
          This flock is {FLOCK_STATUS_LABEL[f.status].toLowerCase()}{f.closedAt ? ` as of ${formatDate(f.closedAt.slice(0, 10))}` : ''}. Metadata editing and house transfers are disabled.
        </div>
      ) : null}

      <div className="mb-xl grid grid-cols-1 gap-xl lg:grid-cols-2">
        <Panel title="Flock overview">
          <dl className="grid grid-cols-2 gap-md text-body-md">
            <div>
              <dt className="text-label-sm text-ink-muted">Reference</dt>
              <dd className="mt-xs font-medium text-ink">{f.reference}</dd>
            </div>
            <div>
              <dt className="text-label-sm text-ink-muted">Status</dt>
              <dd className="mt-xs">
                <StatusDot tone={FLOCK_STATUS_TONE[f.status]} label={FLOCK_STATUS_LABEL[f.status]} />
              </dd>
            </div>
            <div>
              <dt className="text-label-sm text-ink-muted">Poultry type</dt>
              <dd className="mt-xs text-ink">{POULTRY_TYPE_LABEL[f.poultryType]}</dd>
            </div>
            <div>
              <dt className="text-label-sm text-ink-muted">Breed</dt>
              <dd className="mt-xs text-ink">{f.breed ?? '-'}</dd>
            </div>
            <div>
              <dt className="text-label-sm text-ink-muted">Purpose</dt>
              <dd className="mt-xs text-ink">{f.purpose ? FLOCK_PURPOSE_LABEL[f.purpose] : '-'}</dd>
            </div>
            <div>
              <dt className="text-label-sm text-ink-muted">Assigned house</dt>
              <dd className="mt-xs">
                <Link to={`/houses/${f.houseId}`} className="font-medium text-pine underline">
                  {f.houseCode} — {f.houseName}
                </Link>
              </dd>
            </div>
            <div>
              <dt className="text-label-sm text-ink-muted">Arrival date</dt>
              <dd className="mt-xs text-ink">{formatDate(f.arrivalDate)}</dd>
            </div>
            <div>
              <dt className="text-label-sm text-ink-muted">Source / supplier</dt>
              <dd className="mt-xs text-ink">{f.sourceName ?? '-'}</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-label-sm text-ink-muted">Notes</dt>
              <dd className="mt-xs text-ink">{f.notes ?? '-'}</dd>
            </div>
          </dl>
        </Panel>

        <Panel title="Population summary">
          <div className="flex flex-col gap-lg">
            <dl className="grid grid-cols-2 gap-md">
              <div>
                <dt className="text-label-sm text-ink-muted">Initial population</dt>
                <dd className="mt-xs text-numeric-stat text-ink tabular-nums">
                  {formatNumber(f.initialPopulation)}
                </dd>
              </div>
              <div>
                <dt className="text-label-sm text-ink-muted">Current population</dt>
                <dd className="mt-xs text-numeric-stat text-ink tabular-nums">
                  {formatNumber(f.currentPopulation)}
                </dd>
              </div>
            </dl>
            <p className="border-t border-border pt-md text-body-md text-ink-muted">
              Population totals are derived from immutable lifecycle events and cannot be edited directly.
            </p>
          </div>
        </Panel>
      </div>

      <Panel title="Activity & event history" flush>
        {eventsQuery.isLoading ? (
          <p className="px-lg py-xl text-body-md text-ink-muted">Loading event history</p>
        ) : eventsQuery.isError ? (
          <p role="alert" className="px-lg py-xl text-body-md text-brick-text">
            Could not load flock event history.
          </p>
        ) : (
          <DataTable
            caption="Flock event history"
            columns={eventColumns}
            rows={eventsQuery.data ?? []}
            rowKey={(e) => e.id}
            empty={<EmptyState title="No events recorded" description="Lifecycle events for this flock appear here." />}
          />
        )}
      </Panel>

      {canManage ? (
        <>
          <PopulationActionModal flock={f} mode={popMode} onClose={() => setPopMode(null)} />
          <EditFlockModal flock={f} open={editOpen} onClose={() => setEditOpen(false)} />
          <TransferFlockModal flock={f} open={transferOpen} onClose={() => setTransferOpen(false)} />
          <CloseFlockModal flock={f} open={closeOpen} onClose={() => setCloseOpen(false)} />
        </>
      ) : null}
    </>
  );
}
