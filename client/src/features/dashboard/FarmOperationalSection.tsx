import { formatKg, type EggCollectionItem, type EggSummary, type FarmOverview, type FeedStockMovementItem, type FeedSummary, type FlockEventItem, type HealthOperationsDashboardSummary, type MedicationInventorySummary, type OperationalAlert, type PoultryHealthSummary, type TreatmentSummary, type VaccinationSummary, type WithdrawalSummary } from '@ziwani/shared';
import { Link } from 'react-router-dom';
import { DataTable, EmptyState, LineChart, Panel, SelectField, StatusDot, type Column } from '../../components';
import { formatDate, formatNumber, formatShortDate } from '../../lib/format';
import { FEED_MOVEMENT_LABEL, FEED_MOVEMENT_TONE } from '../feed/feedLabels';
import { FLOCK_STATUS_LABEL, FLOCK_STATUS_TONE, POULTRY_TYPE_LABEL } from '../flocks/flockLabels';
import { INCIDENT_STATUS_LABEL, INCIDENT_STATUS_TONE, SEVERITY_LABEL, SEVERITY_TONE, TREATMENT_STATUS_LABEL, TREATMENT_STATUS_TONE, WITHDRAWAL_TYPE_LABEL } from '../health/healthLabels';
import { EVENT_TYPE_LABEL, getOccupancyState } from '../houses/houseLabels';

const PERIOD_OPTIONS = [
  { value: '7', label: 'Last 7 days' },
  { value: '14', label: 'Last 14 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
];

export function FarmOperationalSection({
  overview,
  eggSummary,
  feedSummary,
  healthOperations,
  healthSummary: healthSummaryProp,
  vaccinationSummary: vaccinationSummaryProp,
  medicationSummary: medicationSummaryProp,
  days,
  onDaysChange,
  canManage,
  hideSummaryStrip = false,
}: {
  overview: FarmOverview;
  eggSummary?: EggSummary;
  feedSummary?: FeedSummary;
  healthOperations?: HealthOperationsDashboardSummary;
  healthSummary?: PoultryHealthSummary;
  vaccinationSummary?: VaccinationSummary;
  medicationSummary?: MedicationInventorySummary;
  days: number;
  onDaysChange: (days: number) => void;
  canManage: boolean;
  hideSummaryStrip?: boolean;
}) {
  const healthSummary = healthOperations?.health ?? healthSummaryProp;
  const vaccinationSummary = healthOperations?.vaccinations ?? vaccinationSummaryProp;
  const medicationSummary = healthOperations?.medications ?? medicationSummaryProp;
  const treatmentSummary: TreatmentSummary | undefined = healthOperations?.treatments;
  const withdrawalSummary: WithdrawalSummary | undefined = healthOperations?.withdrawals;
  const houseColumns: Column<FarmOverview['houseOccupancy'][number]>[] = [
    {
      key: 'code',
      header: 'House',
      primary: true,
      render: (h) => (
        <Link to={`/houses/${h.houseId}`} className="font-medium text-pine underline">
          {h.code} — {h.name}
        </Link>
      ),
    },
    {
      key: 'occ',
      header: 'Occupied',
      align: 'right',
      render: (h) => `${formatNumber(h.currentOccupancy)} / ${formatNumber(h.capacity)}`,
    },
    {
      key: 'pct',
      header: 'Utilisation',
      align: 'right',
      render: (h) => `${h.occupancyPercent}%`,
    },
    {
      key: 'status',
      header: 'Status',
      render: (h) => {
        const st = getOccupancyState(h);
        return <StatusDot tone={st.tone} label={st.label} />;
      },
    },
  ];

  const flockColumns: Column<FarmOverview['activeFlockList'][number]>[] = [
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
    { key: 'name', header: 'Name', render: (f) => f.name },
    { key: 'type', header: 'Type', render: (f) => POULTRY_TYPE_LABEL[f.poultryType] },
    { key: 'pop', header: 'Population', align: 'right', render: (f) => formatNumber(f.currentPopulation) },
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
      key: 'status',
      header: 'Status',
      render: (f) => <StatusDot tone={FLOCK_STATUS_TONE[f.status]} label={FLOCK_STATUS_LABEL[f.status]} />,
    },
  ];

  const eventColumns: Column<FlockEventItem>[] = [
    { key: 'date', header: 'Date', render: (e) => formatDate(e.eventDate) },
    { key: 'type', header: 'Activity', primary: true, render: (e) => EVENT_TYPE_LABEL[e.eventType] },
    {
      key: 'flock',
      header: 'Flock',
      render: (e) => (
        <Link to={`/flocks/${e.flockId}`} className="text-pine underline">
          {e.flockReference}
        </Link>
      ),
    },
    {
      key: 'change',
      header: 'Details',
      render: (e) => {
        const parts: string[] = [];
        if (e.quantityDelta !== 0) {
          parts.push(
            `${e.quantityDelta > 0 ? '+' : ''}${formatNumber(e.quantityDelta)} (${formatNumber(e.populationBefore)} → ${formatNumber(e.populationAfter)})`,
          );
        }
        if (e.fromHouseCode && e.toHouseCode) parts.push(`${e.fromHouseCode} → ${e.toHouseCode}`);
        else if (e.toHouseCode) parts.push(`House ${e.toHouseCode}`);
        if (e.reason) parts.push(e.reason);
        return parts.join(' — ') || '-';
      },
    },
    { key: 'user', header: 'Recorded by', render: (e) => e.recordedByName },
  ];

  const summaryCards = [
    { label: 'Active birds', value: formatNumber(overview.flocks.currentBirdPopulation) },
    { label: 'Active flocks', value: formatNumber(overview.flocks.active) },
    {
      label: 'Active houses',
      value: `${formatNumber(overview.houses.active)} / ${formatNumber(overview.houses.total)}`,
    },
    { label: 'Available capacity', value: formatNumber(overview.houses.availableCapacity) },
  ];

  const renderAlert = (a: OperationalAlert) => {
    const href = a.entityType === 'House' ? `/houses/${a.entityId}` : `/flocks/${a.entityId}`;
    return (
      <li key={a.id} className="flex flex-col gap-xs px-lg py-md sm:flex-row sm:items-center sm:justify-between">
        <div>
          <StatusDot tone={a.severity === 'warning' ? 'brick' : 'amber'} label={a.title} />
          <p className="mt-xs text-label-sm text-ink-muted">{a.message}</p>
        </div>
        <Link to={href} className="text-label-md text-pine underline">
          View {a.entityType.toLowerCase()}
        </Link>
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-xl">
      {!hideSummaryStrip ? (
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-panel border border-border bg-border sm:grid-cols-4">
          {summaryCards.map((c) => (
            <div key={c.label} className="bg-white p-lg">
              <dt className="text-label-sm text-ink-muted">{c.label}</dt>
              <dd className="mt-xs text-numeric-stat text-ink tabular-nums">{c.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      <Panel title="Operational alerts" flush>
        {overview.alerts.length === 0 ? (
          <div className="p-lg">
            <EmptyState
              title="No active operational alerts"
              description="All active houses and flocks are within configured capacity and status rules."
            />
          </div>
        ) : (
          <ul className="divide-y divide-border">{overview.alerts.map(renderAlert)}</ul>
        )}
      </Panel>

      <div className="grid grid-cols-1 gap-xl lg:grid-cols-2">
        <Panel
          title="House occupancy"
          action={
            <Link to="/houses" className="text-label-md text-pine underline">
              {canManage ? 'Manage houses' : 'View houses'}
            </Link>
          }
          flush
        >
          <DataTable
            caption="House occupancy"
            columns={houseColumns}
            rows={overview.houseOccupancy}
            rowKey={(h) => h.houseId}
            empty={<EmptyState title="No houses registered" description="Register a poultry house to track occupancy." />}
          />
        </Panel>

        <Panel
          title="Population activity"
          action={
            <div className="w-40">
              <SelectField
                label="Period"
                options={PERIOD_OPTIONS}
                value={String(days)}
                onChange={(e) => onDaysChange(Number(e.target.value))}
              />
            </div>
          }
        >
          <dl className="grid grid-cols-2 gap-md">
            <div className="rounded-control border border-border bg-surface-subtle p-md">
              <dt className="text-label-sm text-ink-muted">Mortality ({overview.periodDays}d)</dt>
              <dd className="mt-xs text-numeric-stat text-ink tabular-nums">
                {formatNumber(overview.population.mortality)}
              </dd>
            </div>
            <div className="rounded-control border border-border bg-surface-subtle p-md">
              <dt className="text-label-sm text-ink-muted">Additions ({overview.periodDays}d)</dt>
              <dd className="mt-xs text-numeric-stat text-ink tabular-nums">
                {formatNumber(overview.population.additions)}
              </dd>
            </div>
            <div className="rounded-control border border-border bg-surface-subtle p-md">
              <dt className="text-label-sm text-ink-muted">Net adjustments ({overview.periodDays}d)</dt>
              <dd className="mt-xs text-numeric-stat text-ink tabular-nums">
                {overview.population.adjustmentsNet > 0
                  ? `+${formatNumber(overview.population.adjustmentsNet)}`
                  : formatNumber(overview.population.adjustmentsNet)}
              </dd>
            </div>
            <div className="rounded-control border border-border bg-surface-subtle p-md">
              <dt className="text-label-sm text-ink-muted">House transfers ({overview.periodDays}d)</dt>
              <dd className="mt-xs text-numeric-stat text-ink tabular-nums">
                {formatNumber(overview.population.transfers)}
              </dd>
            </div>
          </dl>
          <p className="mt-md text-label-sm text-ink-muted">
            Active flock initial vs current: {formatNumber(overview.flocks.activeInitialPopulation)} initial →{' '}
            {formatNumber(overview.flocks.currentBirdPopulation)} current birds.
          </p>
        </Panel>
      </div>

      <Panel
        title="Active flock overview"
        action={
          <Link to="/flocks" className="text-label-md text-pine underline">
            {canManage ? 'Manage flocks' : 'View flocks'}
          </Link>
        }
        flush
      >
        <DataTable
          caption="Active flocks"
          columns={flockColumns}
          rows={overview.activeFlockList}
          rowKey={(f) => f.id}
          empty={<EmptyState title="No active flocks" description="Register and place a flock to see it here." />}
        />
      </Panel>

      <Panel title="Recent farm activity" flush>
        <DataTable
          caption="Recent flock and house activity"
          columns={eventColumns}
          rows={overview.recentEvents}
          rowKey={(e) => e.id}
          empty={<EmptyState title="No farm events recorded" description="Placements, transfers, mortality, additions, and closures appear here." />}
        />
      </Panel>

      {eggSummary ? (
        <div className="grid grid-cols-1 gap-xl lg:grid-cols-2">
          <Panel
            title="Egg production (today & 14-day trend)"
            action={
              <Link to="/eggs" className="text-label-md text-pine underline">
                {canManage ? 'Manage eggs' : 'View eggs'}
              </Link>
            }
          >
            <dl className="mb-lg grid grid-cols-2 gap-md sm:grid-cols-5">
              {[
                ['Today', eggSummary.today.totalEggs],
                ['Normal', eggSummary.today.normalEggs],
                ['Small', eggSummary.today.smallEggs],
                ['Cracked', eggSummary.today.crackedEggs],
                ['Damaged', eggSummary.today.damagedEggs],
              ].map(([label, val]) => (
                <div key={String(label)} className="rounded-control border border-border bg-surface-subtle p-sm">
                  <dt className="text-label-sm text-ink-muted">{label}</dt>
                  <dd className="mt-xs text-numeric-stat text-ink tabular-nums">{formatNumber(val as number)}</dd>
                </div>
              ))}
            </dl>
            {eggSummary.trend.length === 0 ? (
              <EmptyState title="No egg production trend yet" description="Record daily egg collections to view the 14-day trend." />
            ) : (
              <LineChart
                ariaLabel="14-day egg production trend"
                data={eggSummary.trend.map((t) => ({ label: formatShortDate(t.date), value: t.totalEggs }))}
                formatValue={(v) => formatNumber(v)}
              />
            )}
          </Panel>

          <Panel
            title="Recent egg collections"
            action={
              <Link to="/eggs" className="text-label-md text-pine underline">
                All collections
              </Link>
            }
            flush
          >
            <DataTable
              caption="Recent egg collections"
              rowKey={(c: EggCollectionItem) => c.id}
              rows={eggSummary.recentCollections.slice(0, 5)}
              columns={[
                { key: 'date', header: 'Date', render: (c) => formatDate(c.collectionDate) },
                {
                  key: 'flock',
                  header: 'Flock',
                  primary: true,
                  render: (c) => (
                    <Link to={`/flocks/${c.flockId}`} className="text-pine underline">
                      {c.flockReference}
                    </Link>
                  ),
                },
                { key: 'house', header: 'House', render: (c) => c.houseCode },
                { key: 'total', header: 'Total', align: 'right', render: (c) => formatNumber(c.totalEggs) },
                {
                  key: 'rate',
                  header: 'Laying rate',
                  align: 'right',
                  render: (c) => (c.layingRatePct !== null ? `${c.layingRatePct}%` : 'N/A'),
                },
              ]}
              empty={<EmptyState title="No collections recorded" description="Daily egg collections appear here." />}
            />
          </Panel>
        </div>
      ) : null}

      {feedSummary ? (
        <div className="grid grid-cols-1 gap-xl lg:grid-cols-2">
          <Panel
            title="Feed stock & consumption"
            action={
              <Link to="/feed" className="text-label-md text-pine underline">
                {canManage ? 'Manage feed' : 'View feed'}
              </Link>
            }
          >
            <dl className="mb-lg grid grid-cols-2 gap-md sm:grid-cols-3">
              <div className="rounded-control border border-border bg-surface-subtle p-sm">
                <dt className="text-label-sm text-ink-muted">Available stock</dt>
                <dd className="mt-xs text-numeric-stat text-ink tabular-nums">
                  {formatKg(feedSummary.totalStockGrams)}
                </dd>
              </div>
              <div className="rounded-control border border-border bg-surface-subtle p-sm">
                <dt className="text-label-sm text-ink-muted">Consumed today</dt>
                <dd className="mt-xs text-numeric-stat text-ink tabular-nums">
                  {formatKg(feedSummary.todayConsumedGrams)}
                </dd>
              </div>
              <div className="rounded-control border border-border bg-surface-subtle p-sm">
                <dt className="text-label-sm text-ink-muted">Low-stock alerts</dt>
                <dd className="mt-xs text-numeric-stat text-ink tabular-nums">
                  {formatNumber(feedSummary.lowStockAlerts.length)}
                </dd>
              </div>
            </dl>
            {feedSummary.lowStockAlerts.length > 0 ? (
              <ul className="divide-y divide-border rounded-control border border-border">
                {feedSummary.lowStockAlerts.map((a) => (
                  <li key={a.feedTypeId} className="px-md py-sm">
                    <StatusDot
                      tone="brick"
                      label={`${a.code} — ${a.name}: ${formatKg(a.currentStockGrams)} (threshold ${formatKg(a.lowStockThresholdGrams)})`}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-body-md text-ink-muted">
                {feedSummary.activeFeedTypes === 0
                  ? 'No active feed types configured yet.'
                  : 'All configured feed thresholds are within stock levels.'}
              </p>
            )}
          </Panel>

          <Panel
            title="Recent feed movements"
            action={
              <Link to="/feed" className="text-label-md text-pine underline">
                All movements
              </Link>
            }
            flush
          >
            <DataTable
              caption="Recent feed stock movements"
              rowKey={(m: FeedStockMovementItem) => m.id}
              rows={feedSummary.recentMovements.slice(0, 5)}
              columns={[
                { key: 'date', header: 'Date', render: (m) => formatDate(m.movementDate) },
                {
                  key: 'type',
                  header: 'Movement',
                  primary: true,
                  render: (m) => (
                    <StatusDot tone={FEED_MOVEMENT_TONE[m.movementType]} label={FEED_MOVEMENT_LABEL[m.movementType]} />
                  ),
                },
                { key: 'feed', header: 'Feed', render: (m) => m.feedTypeCode },
                {
                  key: 'qty',
                  header: 'Quantity',
                  align: 'right',
                  render: (m) => `${m.quantityDeltaGrams > 0 ? '+' : ''}${formatKg(m.quantityDeltaGrams)}`,
                },
                { key: 'flock', header: 'Flock', render: (m) => m.flockReference ?? '-' },
              ]}
              empty={<EmptyState title="No feed movements recorded" description="Receipts, issues, and adjustments appear here." />}
            />
          </Panel>
        </div>
      ) : null}

      {healthSummary ? (
        <div className="grid grid-cols-1 gap-xl lg:grid-cols-2">
          <Panel
            title="Poultry health & follow-ups"
            action={
              <Link to="/health" className="text-label-md text-pine underline">
                Open health
              </Link>
            }
          >
            <dl className="mb-md grid grid-cols-2 gap-md sm:grid-cols-4">
              <div className="rounded-control border border-border bg-surface-subtle p-sm">
                <dt className="text-label-sm text-ink-muted">Open incidents</dt>
                <dd className="mt-xs text-numeric-stat tabular-nums text-ink">{formatNumber(healthSummary.openIncidentsCount)}</dd>
              </div>
              <div className="rounded-control border border-border bg-surface-subtle p-sm">
                <dt className="text-label-sm text-ink-muted">High / critical</dt>
                <dd className="mt-xs text-numeric-stat tabular-nums text-ink">{formatNumber(healthSummary.criticalHighIncidentsCount)}</dd>
              </div>
              <div className="rounded-control border border-border bg-surface-subtle p-sm">
                <dt className="text-label-sm text-ink-muted">Vet follow-ups</dt>
                <dd className="mt-xs text-numeric-stat tabular-nums text-ink">{formatNumber(healthSummary.pendingFollowUpsCount)}</dd>
              </div>
              <div className="rounded-control border border-border bg-surface-subtle p-sm">
                <dt className="text-label-sm text-ink-muted">Mortality ({healthSummary.periodDays}d)</dt>
                <dd className="mt-xs text-numeric-stat tabular-nums text-ink">{formatNumber(healthSummary.mortalityInPeriod)}</dd>
              </div>
            </dl>
            {healthSummary.upcomingFollowUps.length === 0 ? (
              <p className="text-body-md text-ink-muted">No pending veterinary or incident follow-ups.</p>
            ) : (
              <ul className="divide-y divide-border">
                {healthSummary.upcomingFollowUps.slice(0, 4).map((f) => (
                  <li key={`${f.type}-${f.id}`} className="flex items-center justify-between gap-sm py-xs text-body-md">
                    <span className="text-ink">{f.flockReference} · {f.label}</span>
                    <span className="text-label-sm tabular-nums text-ink-muted">{formatDate(f.followUpDate)}</span>
                  </li>
                ))}
              </ul>
            )}
            {healthSummary.recentIncidents.length > 0 && (
              <div className="mt-md border-t border-border pt-sm">
                <p className="mb-xs text-label-sm text-ink-muted">Recent incidents</p>
                <ul className="divide-y divide-border">
                  {healthSummary.recentIncidents.slice(0, 3).map((inc) => (
                    <li key={inc.id} className="flex items-center justify-between gap-sm py-xs">
                      <span className="text-body-md text-ink">{inc.reference} · {inc.flockReference} · {inc.title}</span>
                      <StatusDot tone={INCIDENT_STATUS_TONE[inc.status]} label={INCIDENT_STATUS_LABEL[inc.status]} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Panel>

          <Panel
            title="Recent health observations"
            action={
              <Link to="/health" className="text-label-md text-pine underline">
                All observations
              </Link>
            }
          >
            {healthSummary.recentObservations.length === 0 ? (
              <p className="text-body-md text-ink-muted">No recent clinical observations recorded.</p>
            ) : (
              <ul className="divide-y divide-border">
                {healthSummary.recentObservations.slice(0, 5).map((o) => (
                  <li key={o.id} className="flex items-center justify-between gap-sm py-xs">
                    <div>
                      <p className="text-body-medium text-ink">{o.flockReference ?? '-'} · {o.flockCondition}</p>
                      <p className="text-label-sm text-ink-muted">{formatDate(o.observationDate)} · {o.observedSymptoms}</p>
                    </div>
                    <StatusDot tone={SEVERITY_TONE[o.severity]} label={SEVERITY_LABEL[o.severity]} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      ) : null}

      {vaccinationSummary ? (
        <Panel
          title="Vaccinations & schedule reminders"
          action={
            <Link to="/health" className="text-label-md text-pine underline">
              {canManage ? 'Manage vaccinations' : 'View vaccinations'}
            </Link>
          }
        >
          <dl className="mb-md grid grid-cols-2 gap-md sm:grid-cols-4">
            <div className="rounded-control border border-border bg-surface-subtle p-sm">
              <dt className="text-label-sm text-ink-muted">Upcoming schedules</dt>
              <dd className="mt-xs text-numeric-stat tabular-nums text-ink">{formatNumber(vaccinationSummary.upcomingCount)}</dd>
            </div>
            <div className="rounded-control border border-border bg-surface-subtle p-sm">
              <dt className="text-label-sm text-ink-muted">Overdue schedules</dt>
              <dd className="mt-xs text-numeric-stat tabular-nums text-ink">{formatNumber(vaccinationSummary.overdueCount)}</dd>
            </div>
            <div className="rounded-control border border-border bg-surface-subtle p-sm">
              <dt className="text-label-sm text-ink-muted">Postponed</dt>
              <dd className="mt-xs text-numeric-stat tabular-nums text-ink">{formatNumber(vaccinationSummary.postponedCount)}</dd>
            </div>
            <div className="rounded-control border border-border bg-surface-subtle p-sm">
              <dt className="text-label-sm text-ink-muted">Administered (14d)</dt>
              <dd className="mt-xs text-numeric-stat tabular-nums text-ink">{formatNumber(vaccinationSummary.completedRecentCount)}</dd>
            </div>
          </dl>
          {vaccinationSummary.overdueSchedules.length > 0 && (
            <div className="mb-sm">
              <p className="mb-xs text-label-md text-brick-text">Overdue schedules</p>
              <ul className="divide-y divide-border">
                {vaccinationSummary.overdueSchedules.slice(0, 3).map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-sm py-xs text-body-md">
                    <span className="text-ink">{s.flockReference} · {s.vaccineName}</span>
                    <span className="text-label-sm tabular-nums text-brick-text">{formatDate(s.effectiveDate)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {vaccinationSummary.upcomingSchedules.length === 0 && vaccinationSummary.overdueSchedules.length === 0 ? (
            <p className="text-body-md text-ink-muted">No upcoming or overdue vaccination schedules.</p>
          ) : (
            vaccinationSummary.upcomingSchedules.slice(0, 3).map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-sm border-t border-border py-xs text-body-md">
                <span className="text-ink">{s.flockReference} · {s.vaccineName}</span>
                <span className="text-label-sm tabular-nums text-ink-muted">{formatDate(s.effectiveDate)}</span>
              </div>
            ))
          )}
          <p className="mt-sm border-t border-border pt-sm text-label-sm text-ink-muted">
            {canManage
              ? 'Reminder notifications are synced manually in Health → Vaccinations (not sent automatically).'
              : 'Read-only vaccination schedule overview.'}
          </p>
        </Panel>
      ) : null}

      {medicationSummary ? (
        <Panel
          title="Medication inventory & expiry"
          action={
            <Link to="/health" className="text-label-md text-pine underline">
              {canManage ? 'Open medication store' : 'View medication store'}
            </Link>
          }
        >
          <dl className="mb-md grid grid-cols-2 gap-md sm:grid-cols-4">
            <div className="rounded-control border border-border bg-surface-subtle p-sm">
              <dt className="text-label-sm text-ink-muted">Active medications</dt>
              <dd className="mt-xs text-numeric-stat tabular-nums text-ink">{formatNumber(medicationSummary.activeMedicationsCount)}</dd>
            </div>
            <div className="rounded-control border border-border bg-surface-subtle p-sm">
              <dt className="text-label-sm text-ink-muted">Low-stock meds</dt>
              <dd className="mt-xs text-numeric-stat tabular-nums text-ink">{formatNumber(medicationSummary.lowStockMedicationsCount)}</dd>
            </div>
            <div className="rounded-control border border-border bg-surface-subtle p-sm">
              <dt className="text-label-sm text-ink-muted">Near expiry ({medicationSummary.nearExpiryDays}d)</dt>
              <dd className="mt-xs text-numeric-stat tabular-nums text-ink">{formatNumber(medicationSummary.nearExpiryBatchesCount)}</dd>
            </div>
            <div className="rounded-control border border-border bg-surface-subtle p-sm">
              <dt className="text-label-sm text-ink-muted">Expired batches</dt>
              <dd className="mt-xs text-numeric-stat tabular-nums text-ink">{formatNumber(medicationSummary.expiredBatchesCount)}</dd>
            </div>
          </dl>
          {(medicationSummary.lowStockAlerts.length > 0 || medicationSummary.expiryAlerts.length > 0) && (
            <div className="mb-md grid grid-cols-1 gap-md lg:grid-cols-2">
              {medicationSummary.lowStockAlerts.length > 0 && (
                <ul className="divide-y divide-border rounded-control border border-border">
                  {medicationSummary.lowStockAlerts.slice(0, 4).map((a) => (
                    <li key={a.medicationId} className="px-md py-sm">
                      <StatusDot
                        tone="brick"
                        label={`Low stock: ${a.code} — ${a.name} (${formatNumber(a.usableStockUnits)} / ${formatNumber(a.lowStockThresholdUnits)} ${a.baseUnit})`}
                      />
                    </li>
                  ))}
                </ul>
              )}
              {medicationSummary.expiryAlerts.length > 0 && (
                <ul className="divide-y divide-border rounded-control border border-border">
                  {medicationSummary.expiryAlerts.slice(0, 4).map((b) => (
                    <li key={b.batchId} className="px-md py-sm">
                      <StatusDot
                        tone={b.status === 'EXPIRED' ? 'brick' : 'amber'}
                        label={`${b.status === 'EXPIRED' ? 'Expired' : 'Near expiry'}: ${b.medicationCode} batch ${b.batchNumber} (${formatDate(b.expiryDate)})`}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {medicationSummary.recentMovements.length === 0 ? (
            <p className="text-body-md text-ink-muted">No medication stock movements recorded yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {medicationSummary.recentMovements.slice(0, 4).map((mv) => (
                <li key={mv.id} className="flex items-center justify-between gap-sm py-xs text-body-md">
                  <span className="text-ink">{mv.medicationCode} · {mv.batchNumber ?? '-'}</span>
                  <span className="text-label-sm tabular-nums text-ink-muted">
                    {mv.quantityDeltaUnits > 0 ? '+' : ''}{formatNumber(mv.quantityDeltaUnits)} {mv.baseUnit} ({formatDate(mv.movementDate)})
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      ) : null}

      {treatmentSummary ? (
        <div className="grid grid-cols-1 gap-xl lg:grid-cols-2">
          <Panel
            title="Treatment plans (lifecycle)"
            action={
              <Link to="/health" className="text-label-md text-pine underline">
                {canManage ? 'Manage treatments' : 'View treatments'}
              </Link>
            }
          >
            <dl className="mb-md grid grid-cols-2 gap-md sm:grid-cols-5">
              <div className="rounded-control border border-border bg-surface-subtle p-sm">
                <dt className="text-label-sm text-ink-muted">Planned</dt>
                <dd className="mt-xs text-numeric-stat tabular-nums text-ink">{formatNumber(treatmentSummary.plannedCount)}</dd>
              </div>
              <div className="rounded-control border border-border bg-surface-subtle p-sm">
                <dt className="text-label-sm text-ink-muted">In progress</dt>
                <dd className="mt-xs text-numeric-stat tabular-nums text-ink">{formatNumber(treatmentSummary.activeCount)}</dd>
              </div>
              <div className="rounded-control border border-border bg-surface-subtle p-sm">
                <dt className="text-label-sm text-ink-muted">Completed</dt>
                <dd className="mt-xs text-numeric-stat tabular-nums text-ink">{formatNumber(treatmentSummary.completedCount)}</dd>
              </div>
              <div className="rounded-control border border-border bg-surface-subtle p-sm">
                <dt className="text-label-sm text-ink-muted">Cancelled</dt>
                <dd className="mt-xs text-numeric-stat tabular-nums text-ink">{formatNumber(treatmentSummary.discontinuedCount)}</dd>
              </div>
              <div className="rounded-control border border-border bg-surface-subtle p-sm">
                <dt className="text-label-sm text-ink-muted">Overdue</dt>
                <dd className="mt-xs text-numeric-stat tabular-nums text-brick-text">{formatNumber(treatmentSummary.overdueCount)}</dd>
              </div>
            </dl>
            {treatmentSummary.overdueTreatments.length > 0 && (
              <div className="mb-sm">
                <p className="mb-xs text-label-md text-brick-text">Overdue treatment plans</p>
                <ul className="divide-y divide-border">
                  {treatmentSummary.overdueTreatments.slice(0, 4).map((t) => (
                    <li key={t.id} className="flex items-center justify-between gap-sm py-xs text-body-md">
                      <span className="text-ink">{t.reference} · {t.flockReference} · {t.medicationCode}</span>
                      <span className="text-label-sm tabular-nums text-brick-text">
                        End {t.endDate ? formatDate(t.endDate) : '-'}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {treatmentSummary.upcomingTreatments.length === 0 && treatmentSummary.overdueTreatments.length === 0 ? (
              <p className="text-body-md text-ink-muted">No active or planned treatment schedules.</p>
            ) : (
              treatmentSummary.upcomingTreatments.slice(0, 4).map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-sm border-t border-border py-xs text-body-md">
                  <span className="text-ink">{t.reference} · {t.flockReference} · {t.medicationCode}</span>
                  <StatusDot tone={TREATMENT_STATUS_TONE[t.status]} label={`${TREATMENT_STATUS_LABEL[t.status]} (${formatDate(t.startDate)})`} />
                </div>
              ))
            )}
          </Panel>

          <Panel
            title="Actual medication administrations"
            action={
              <Link to="/health" className="text-label-md text-pine underline">
                All administrations
              </Link>
            }
          >
            <dl className="mb-md grid grid-cols-1 gap-md sm:grid-cols-2">
              <div className="rounded-control border border-border bg-surface-subtle p-sm">
                <dt className="text-label-sm text-ink-muted">Administrations ({treatmentSummary.periodDays}d)</dt>
                <dd className="mt-xs text-numeric-stat tabular-nums text-ink">{formatNumber(treatmentSummary.administrationsInPeriodCount)}</dd>
              </div>
              <div className="rounded-control border border-border bg-surface-subtle p-sm">
                <dt className="text-label-sm text-ink-muted">Record type</dt>
                <dd className="mt-xs text-label-md text-ink">Verified stock-deducted doses (separate from treatment plans)</dd>
              </div>
            </dl>
            {treatmentSummary.recentAdministrations.length === 0 ? (
              <p className="text-body-md text-ink-muted">No actual medication administrations recorded yet.</p>
            ) : (
              <ul className="divide-y divide-border">
                {treatmentSummary.recentAdministrations.slice(0, 5).map((adm) => (
                  <li key={adm.id} className="flex items-center justify-between gap-sm py-xs text-body-md">
                    <div>
                      <p className="text-ink">
                        {adm.treatmentReference} · {adm.flockReference} ({adm.houseCode}) · {adm.medicationCode}
                      </p>
                      <p className="text-label-sm text-ink-muted">
                        {adm.displayQuantity && adm.displayUnit
                          ? `${adm.displayQuantity} ${adm.displayUnit}`
                          : adm.quantityIssuedUnits !== null
                            ? `${formatNumber(adm.quantityIssuedUnits)} ${adm.medicationBaseUnit}`
                            : '-'}{' '}
                        · {adm.birdsAdministered !== null ? `${formatNumber(adm.birdsAdministered)} birds` : 'Birds N/A'}
                      </p>
                    </div>
                    <span className="text-label-sm tabular-nums text-ink-muted">{formatDate(adm.eventDate)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      ) : null}

      {withdrawalSummary ? (
        <Panel
          title="Withdrawal compliance (Egg & Meat)"
          action={
            <Link to="/health" className="text-label-md text-pine underline">
              {canManage ? 'Manage withdrawals' : 'View withdrawals'}
            </Link>
          }
        >
          <dl className="mb-md grid grid-cols-2 gap-md sm:grid-cols-3 lg:grid-cols-6">
            <div className="rounded-control border border-border bg-surface-subtle p-sm">
              <dt className="text-label-sm text-ink-muted">Active egg blocks</dt>
              <dd className="mt-xs text-numeric-stat tabular-nums text-ink">{formatNumber(withdrawalSummary.activeEggCount)}</dd>
            </div>
            <div className="rounded-control border border-border bg-surface-subtle p-sm">
              <dt className="text-label-sm text-ink-muted">Active meat blocks</dt>
              <dd className="mt-xs text-numeric-stat tabular-nums text-ink">{formatNumber(withdrawalSummary.activeMeatCount)}</dd>
            </div>
            <div className="rounded-control border border-border bg-surface-subtle p-sm">
              <dt className="text-label-sm text-ink-muted">Expiring soon ({withdrawalSummary.expiringSoonDays}d)</dt>
              <dd className="mt-xs text-numeric-stat tabular-nums text-ink">{formatNumber(withdrawalSummary.expiringSoonCount)}</dd>
            </div>
            <div className="rounded-control border border-border bg-surface-subtle p-sm">
              <dt className="text-label-sm text-ink-muted">Expired still active</dt>
              <dd className="mt-xs text-numeric-stat tabular-nums text-brick-text">{formatNumber(withdrawalSummary.expiredStillActiveCount)}</dd>
            </div>
            <div className="rounded-control border border-border bg-surface-subtle p-sm">
              <dt className="text-label-sm text-ink-muted">Cleared (14d)</dt>
              <dd className="mt-xs text-numeric-stat tabular-nums text-ink">{formatNumber(withdrawalSummary.clearedRecentCount)}</dd>
            </div>
            <div className="rounded-control border border-border bg-surface-subtle p-sm">
              <dt className="text-label-sm text-ink-muted">Superseded (14d)</dt>
              <dd className="mt-xs text-numeric-stat tabular-nums text-ink">{formatNumber(withdrawalSummary.supersededRecentCount)}</dd>
            </div>
          </dl>

          {withdrawalSummary.activeEggRestrictions.length === 0 &&
          withdrawalSummary.activeMeatRestrictions.length === 0 &&
          withdrawalSummary.expiredStillActiveRestrictions.length === 0 ? (
            <EmptyState
              title="No active or pending-review withdrawal restrictions"
              description={`Checked against UTC date ${formatDate(withdrawalSummary.referenceDate)}.`}
            />
          ) : (
            <div className="flex flex-col gap-md">
              {(withdrawalSummary.activeEggRestrictions.length > 0 || withdrawalSummary.activeMeatRestrictions.length > 0) && (
                <ul className="divide-y divide-border rounded-control border border-border">
                  {[...withdrawalSummary.activeEggRestrictions, ...withdrawalSummary.activeMeatRestrictions].slice(0, 6).map((w) => (
                    <li key={w.id} className="flex flex-col gap-xs px-md py-sm sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <StatusDot
                          tone="amber"
                          label={`${WITHDRAWAL_TYPE_LABEL[w.restrictionType]}: ${w.flockReference} · ${w.medicationCode}`}
                        />
                        <p className="mt-xs text-label-sm text-ink-muted">
                          Restricted through {w.restrictionEndDate ? formatDate(w.restrictionEndDate) : '-'}
                          {w.nextEligibleDate ? ` · Eligible from ${formatDate(w.nextEligibleDate)}` : ''}
                        </p>
                      </div>
                      {w.restrictionEndDate && withdrawalSummary.expiringSoonRestrictions.some((e) => e.id === w.id) && (
                        <StatusDot tone="green" label="Expiring soon" />
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {withdrawalSummary.expiredStillActiveRestrictions.length > 0 && (
                <div className="rounded-control border border-border p-md">
                  <p className="mb-xs text-label-md text-brick-text">
                    Expired restrictions still marked ACTIVE (require manual review/clearance; not auto-cleared)
                  </p>
                  <ul className="divide-y divide-border">
                    {withdrawalSummary.expiredStillActiveRestrictions.slice(0, 4).map((w) => (
                      <li key={w.id} className="flex items-center justify-between gap-sm py-xs text-body-md">
                        <StatusDot
                          tone="brick"
                          label={`${WITHDRAWAL_TYPE_LABEL[w.restrictionType]}: ${w.flockReference} · ${w.medicationCode}`}
                        />
                        <span className="text-label-sm tabular-nums text-brick-text">
                          Ended {w.restrictionEndDate ? formatDate(w.restrictionEndDate) : '-'}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </Panel>
      ) : null}
    </div>
  );
}
