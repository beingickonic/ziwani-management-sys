import { useQuery } from '@tanstack/react-query';
import {
  HEALTH_INCIDENT_STATUSES,
  HEALTH_SEVERITIES,
  type HealthIncidentItem,
  type HealthIncidentStatus,
  type HealthObservationItem,
  type HealthSeverity,
  type VeterinaryConsultationItem,
} from '@ziwani/shared';
import { Plus, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import {
  Button,
  DataTable,
  EmptyState,
  PageHeader,
  Panel,
  SelectField,
  StatusDot,
  TextField,
  type Column,
} from '../components';
import { useAuth } from '../features/auth/AuthContext';
import { CreateConsultationModal } from '../features/health/CreateConsultationModal';
import { CreateIncidentModal } from '../features/health/CreateIncidentModal';
import {
  INCIDENT_STATUS_LABEL,
  INCIDENT_STATUS_TONE,
  SEVERITY_LABEL,
  SEVERITY_TONE,
} from '../features/health/healthLabels';
import { IncidentDetailModal } from '../features/health/IncidentDetailModal';
import { MedicationsTab } from '../features/health/MedicationsTab';
import { RecordObservationModal } from '../features/health/RecordObservationModal';
import { TreatmentsTab } from '../features/health/TreatmentsTab';
import { VaccinationsTab } from '../features/health/VaccinationsTab';
import { WithdrawalsTab } from '../features/health/WithdrawalsTab';
import { ApiError } from '../lib/api';
import { formatDate, formatNumber } from '../lib/format';
import { flocksService } from '../services/flocks';
import { poultryHealthService } from '../services/poultryHealth';

type HealthTab =
  | 'overview'
  | 'incidents'
  | 'observations'
  | 'consultations'
  | 'vaccinations'
  | 'medications'
  | 'treatments'
  | 'withdrawals';

export function HealthPage() {
  const { user } = useAuth();
  const canManage = user?.role === 'ADMIN' || user?.role === 'MANAGER';

  const [tab, setTab] = useState<HealthTab>('overview');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<HealthIncidentStatus | ''>('');
  const [severityFilter, setSeverityFilter] = useState<HealthSeverity | ''>('');
  const [page, setPage] = useState(1);

  const [createIncidentOpen, setCreateIncidentOpen] = useState(false);
  const [selectedIncidentId, setSelectedIncidentId] = useState<number | null>(null);
  const [obsIncident, setObsIncident] = useState<HealthIncidentItem | null>(null);
  const [consultOpen, setConsultOpen] = useState(false);
  const [consultIncident, setConsultIncident] = useState<HealthIncidentItem | null>(null);

  const summaryQuery = useQuery({
    queryKey: ['poultry-health-summary', 14],
    queryFn: () => poultryHealthService.summary(14),
  });

  const incidentsQuery = useQuery({
    queryKey: ['poultry-health-incidents', search, statusFilter, severityFilter, page],
    queryFn: () =>
      poultryHealthService.listIncidents({
        search: search || undefined,
        status: statusFilter || undefined,
        severity: severityFilter || undefined,
        page,
        pageSize: 20,
      }),
  });

  const observationsQuery = useQuery({
    queryKey: ['poultry-health-observations', severityFilter, page],
    queryFn: () =>
      poultryHealthService.listObservations({
        severity: severityFilter || undefined,
        page,
        pageSize: 20,
      }),
    enabled: tab === 'observations',
  });

  const consultationsQuery = useQuery({
    queryKey: ['poultry-health-consultations', search, page],
    queryFn: () =>
      poultryHealthService.listConsultations({
        search: search || undefined,
        page,
        pageSize: 20,
      }),
    enabled: tab === 'consultations',
  });

  const activeFlocksQuery = useQuery({
    queryKey: ['active-flocks-for-health'],
    queryFn: () => flocksService.list({ status: 'ACTIVE', pageSize: 100 }),
    enabled: canManage,
  });

  const activeFlocks = activeFlocksQuery.data?.items ?? [];
  const incidents = incidentsQuery.data?.items ?? [];

  const incidentColumns: Column<HealthIncidentItem>[] = [
    { key: 'reference', header: 'Reference', primary: true, render: (r) => r.reference },
    { key: 'date', header: 'Date', render: (r) => formatDate(r.incidentDate) },
    { key: 'flock', header: 'Flock', render: (r) => `${r.flockReference} (${r.houseCode})` },
    { key: 'title', header: 'Title', render: (r) => r.title },
    {
      key: 'severity',
      header: 'Severity',
      render: (r) => <StatusDot tone={SEVERITY_TONE[r.severity]} label={SEVERITY_LABEL[r.severity]} />,
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusDot tone={INCIDENT_STATUS_TONE[r.status]} label={INCIDENT_STATUS_LABEL[r.status]} />,
    },
    {
      key: 'actions',
      header: 'Details',
      align: 'right',
      render: (r) => (
        <Button variant="secondary" onClick={() => setSelectedIncidentId(r.id)}>
          View
        </Button>
      ),
    },
  ];

  const observationColumns: Column<HealthObservationItem>[] = [
    { key: 'date', header: 'Date', primary: true, render: (r) => formatDate(r.observationDate) },
    { key: 'incident', header: 'Incident', render: (r) => r.incidentReference ?? `#${r.incidentId}` },
    { key: 'flock', header: 'Flock', render: (r) => r.flockReference ?? '-' },
    { key: 'condition', header: 'Condition', render: (r) => r.flockCondition },
    { key: 'symptoms', header: 'Observed symptoms', render: (r) => r.observedSymptoms },
    {
      key: 'severity',
      header: 'Severity',
      render: (r) => <StatusDot tone={SEVERITY_TONE[r.severity]} label={SEVERITY_LABEL[r.severity]} />,
    },
    {
      key: 'deceased',
      header: 'Deceased',
      align: 'right',
      render: (r) => (r.deceasedCount > 0 ? `${formatNumber(r.deceasedCount)} (Event #${r.flockEventId})` : '0'),
    },
  ];

  const consultationColumns: Column<VeterinaryConsultationItem>[] = [
    { key: 'date', header: 'Date', primary: true, render: (r) => formatDate(r.consultationDate) },
    { key: 'vet', header: 'Veterinary officer', render: (r) => r.vetName },
    { key: 'flock', header: 'Flock', render: (r) => r.flockReference ?? `#${r.flockId}` },
    { key: 'diagnosis', header: 'Vet diagnosis', render: (r) => r.diagnosis ?? 'Pending / none' },
    { key: 'recommendations', header: 'Recommendations', render: (r) => r.recommendations },
    {
      key: 'followUp',
      header: 'Follow-up',
      render: (r) => (r.followUpDate ? formatDate(r.followUpDate) : '-'),
    },
  ];

  const s = summaryQuery.data;

  return (
    <>
      <PageHeader
        title="Poultry health"
        description="Flock health monitoring, observations, mortality linkage, and veterinary consultations."
        actions={
          <div className="flex flex-wrap gap-sm">
            <Button
              variant="secondary"
              onClick={() => {
                void summaryQuery.refetch();
                void incidentsQuery.refetch();
                if (tab === 'observations') void observationsQuery.refetch();
                if (tab === 'consultations') void consultationsQuery.refetch();
              }}
            >
              <RefreshCw className="mr-xs h-4 w-4" aria-hidden="true" />
              Refresh
            </Button>
            {canManage && (
              <>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setConsultIncident(null);
                    setConsultOpen(true);
                  }}
                >
                  <Plus className="mr-xs h-4 w-4" aria-hidden="true" />
                  Log vet consultation
                </Button>
                <Button onClick={() => setCreateIncidentOpen(true)}>
                  <Plus className="mr-xs h-4 w-4" aria-hidden="true" />
                  Report incident
                </Button>
              </>
            )}
          </div>
        }
      />

      <div className="mb-lg flex flex-wrap gap-sm border-b border-border pb-sm" role="tablist" aria-label="Health sections">
        {([
          ['overview', 'Overview'],
          ['incidents', 'Incidents'],
          ['observations', 'Observations'],
          ['consultations', 'Veterinary consultations'],
          ['vaccinations', 'Vaccinations'],
          ['medications', 'Medication inventory'],
          ['treatments', 'Treatments'],
          ['withdrawals', 'Withdrawals'],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => {
              setTab(key);
              setPage(1);
            }}
            className={`rounded-control px-md py-xs text-label-md transition-colors ${
              tab === key
                ? 'bg-pine text-white'
                : 'bg-surface-subtle text-ink hover:bg-paper-hover'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="space-y-lg">
          {summaryQuery.isLoading && (
            <Panel>
              <p className="py-lg text-body-md text-ink-muted" role="status">
                Loading health summary
              </p>
            </Panel>
          )}
          {summaryQuery.isError && (
            <Panel>
              <p role="alert" className="text-body-md text-brick-text">
                {summaryQuery.error instanceof ApiError ? summaryQuery.error.message : 'Could not load health summary.'}
              </p>
            </Panel>
          )}
          {s && (
            <>
              <div className="grid grid-cols-2 gap-md lg:grid-cols-5">
                {[
                  { label: 'Open incidents', value: formatNumber(s.openIncidentsCount) },
                  { label: 'Monitoring', value: formatNumber(s.monitoringIncidentsCount) },
                  { label: 'High / critical active', value: formatNumber(s.criticalHighIncidentsCount) },
                  { label: 'Pending follow-ups', value: formatNumber(s.pendingFollowUpsCount) },
                  { label: `Mortality (${s.periodDays}d)`, value: formatNumber(s.mortalityInPeriod) },
                ].map((k) => (
                  <Panel key={k.label}>
                    <p className="text-label-sm text-ink-subtle">{k.label}</p>
                    <p className="mt-xs text-numeric-stat tabular-nums text-ink">{k.value}</p>
                  </Panel>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-lg lg:grid-cols-2">
                <Panel title="Recent health incidents">
                  {s.recentIncidents.length === 0 ? (
                    <EmptyState title="No health incidents" description="No incidents have been recorded yet." />
                  ) : (
                    <ul className="divide-y divide-border">
                      {s.recentIncidents.map((inc) => (
                        <li key={inc.id} className="flex items-center justify-between gap-sm py-sm">
                          <div>
                            <button
                              type="button"
                              onClick={() => setSelectedIncidentId(inc.id)}
                              className="text-left text-body-medium text-pine hover:underline"
                            >
                              {inc.reference} · {inc.title}
                            </button>
                            <p className="text-label-sm text-ink-muted">
                              {inc.flockReference} ({inc.houseCode}) · {formatDate(inc.incidentDate)}
                            </p>
                          </div>
                          <StatusDot tone={SEVERITY_TONE[inc.severity]} label={SEVERITY_LABEL[inc.severity]} />
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>

                <Panel title="Upcoming follow-ups">
                  {s.upcomingFollowUps.length === 0 ? (
                    <EmptyState title="No pending follow-ups" description="All scheduled incident and veterinary follow-ups are clear." />
                  ) : (
                    <ul className="divide-y divide-border">
                      {s.upcomingFollowUps.map((f) => (
                        <li key={`${f.type}-${f.id}`} className="flex items-center justify-between gap-sm py-sm">
                          <div>
                            <p className="text-body-medium text-ink">{f.label}</p>
                            <p className="text-label-sm text-ink-muted">
                              {f.reference} · {f.flockReference}
                            </p>
                          </div>
                          <span className="text-label-sm tabular-nums text-ink">{formatDate(f.followUpDate)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'incidents' && (
        <Panel title="Health incidents">
          <div className="mb-md grid grid-cols-1 gap-md sm:grid-cols-3">
            <TextField
              label="Search"
              placeholder="Reference, title, symptom or flock"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
            <SelectField
              label="Status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as HealthIncidentStatus | '');
                setPage(1);
              }}
              options={[
                { value: '', label: 'All statuses' },
                ...HEALTH_INCIDENT_STATUSES.map((st) => ({ value: st, label: INCIDENT_STATUS_LABEL[st] })),
              ]}
            />
            <SelectField
              label="Severity"
              value={severityFilter}
              onChange={(e) => {
                setSeverityFilter(e.target.value as HealthSeverity | '');
                setPage(1);
              }}
              options={[
                { value: '', label: 'All severities' },
                ...HEALTH_SEVERITIES.map((sv) => ({ value: sv, label: SEVERITY_LABEL[sv] })),
              ]}
            />
          </div>

          {incidentsQuery.isLoading ? (
            <p className="py-lg text-body-md text-ink-muted">Loading incidents...</p>
          ) : incidentsQuery.isError ? (
            <p role="alert" className="text-body-md text-brick-text">
              {incidentsQuery.error instanceof ApiError ? incidentsQuery.error.message : 'Could not load incidents.'}
            </p>
          ) : incidents.length === 0 ? (
            <EmptyState title="No matching incidents" description="Adjust filters or report a new health incident." />
          ) : (
            <DataTable
              caption="Health incidents"
              columns={incidentColumns}
              rows={incidents}
              rowKey={(r) => r.id}
            />
          )}
        </Panel>
      )}

      {tab === 'observations' && (
        <Panel title="Health observations">
          {observationsQuery.isLoading ? (
            <p className="py-lg text-body-md text-ink-muted">Loading observations...</p>
          ) : observationsQuery.isError ? (
            <p role="alert" className="text-body-md text-brick-text">
              {observationsQuery.error instanceof ApiError ? observationsQuery.error.message : 'Could not load observations.'}
            </p>
          ) : (observationsQuery.data?.items.length ?? 0) === 0 ? (
            <EmptyState title="No observations recorded" description="Open a health incident to record clinical observations." />
          ) : (
            <DataTable
              caption="Health observations"
              columns={observationColumns}
              rows={observationsQuery.data?.items ?? []}
              rowKey={(r) => r.id}
            />
          )}
        </Panel>
      )}

      {tab === 'consultations' && (
        <Panel title="Veterinary consultations">
          {consultationsQuery.isLoading ? (
            <p className="py-lg text-body-md text-ink-muted">Loading consultations...</p>
          ) : consultationsQuery.isError ? (
            <p role="alert" className="text-body-md text-brick-text">
              {consultationsQuery.error instanceof ApiError ? consultationsQuery.error.message : 'Could not load consultations.'}
            </p>
          ) : (consultationsQuery.data?.items.length ?? 0) === 0 ? (
            <EmptyState title="No consultations recorded" description="Log veterinary visits, diagnoses, and recommendations here." />
          ) : (
            <DataTable
              caption="Veterinary consultations"
              columns={consultationColumns}
              rows={consultationsQuery.data?.items ?? []}
              rowKey={(r) => r.id}
            />
          )}
        </Panel>
      )}

      {tab === 'vaccinations' && <VaccinationsTab canManage={canManage} flocks={activeFlocks} />}

      {tab === 'medications' && <MedicationsTab canManage={canManage} isAdmin={user?.role === 'ADMIN'} />}

      {tab === 'treatments' && <TreatmentsTab canManage={canManage} flocks={activeFlocks} />}

      {tab === 'withdrawals' && <WithdrawalsTab canManage={canManage} flocks={activeFlocks} />}

      {canManage && (
        <>
          <CreateIncidentModal
            open={createIncidentOpen}
            onClose={() => setCreateIncidentOpen(false)}
            flocks={activeFlocks}
          />
          <RecordObservationModal
            open={obsIncident !== null}
            onClose={() => setObsIncident(null)}
            incident={obsIncident}
          />
          <CreateConsultationModal
            open={consultOpen}
            onClose={() => setConsultOpen(false)}
            flocks={activeFlocks}
            incidents={incidents}
            defaultFlockId={consultIncident?.flockId}
            defaultIncidentId={consultIncident?.id}
          />
        </>
      )}

      <IncidentDetailModal
        incidentId={selectedIncidentId}
        onClose={() => setSelectedIncidentId(null)}
        canManage={canManage}
        onRecordObservation={(inc) => setObsIncident(inc)}
        onRecordConsultation={(inc) => {
          setConsultIncident(inc);
          setConsultOpen(true);
        }}
      />
    </>
  );
}
