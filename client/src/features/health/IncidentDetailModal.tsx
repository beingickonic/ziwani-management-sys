import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  HEALTH_INCIDENT_STATUSES,
  HEALTH_SEVERITIES,
  type HealthIncidentItem,
  type HealthIncidentStatus,
  type HealthSeverity,
} from '@ziwani/shared';
import { useEffect, useState } from 'react';
import { Button, Modal, SelectField, StatusDot, TextField, useToast } from '../../components';
import { ApiError } from '../../lib/api';
import { formatDate, formatNumber } from '../../lib/format';
import { poultryHealthService } from '../../services/poultryHealth';
import { INCIDENT_STATUS_LABEL, INCIDENT_STATUS_TONE, SEVERITY_LABEL, SEVERITY_TONE } from './healthLabels';

interface Props {
  incidentId: number | null;
  onClose: () => void;
  canManage: boolean;
  onRecordObservation: (incident: HealthIncidentItem) => void;
  onRecordConsultation: (incident: HealthIncidentItem) => void;
}

export function IncidentDetailModal({
  incidentId,
  onClose,
  canManage,
  onRecordObservation,
  onRecordConsultation,
}: Props) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState<HealthIncidentStatus>('OPEN');
  const [severity, setSeverity] = useState<HealthSeverity>('MODERATE');
  const [confirmedDiagnosis, setConfirmedDiagnosis] = useState('');
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const detailQuery = useQuery({
    queryKey: ['poultry-health-incident', incidentId],
    queryFn: () => poultryHealthService.getIncident(incidentId!),
    enabled: incidentId !== null,
  });

  const inc = detailQuery.data?.incident;

  useEffect(() => {
    if (inc) {
      setStatus(inc.status);
      setSeverity(inc.severity);
      setConfirmedDiagnosis(inc.confirmedDiagnosis ?? '');
      setResolutionNotes(inc.resolutionNotes ?? '');
      setErrMsg(null);
    }
  }, [inc]);

  const updateMutation = useMutation({
    mutationFn: () =>
      poultryHealthService.updateIncident(inc!.id, {
        status,
        severity,
        confirmedDiagnosis: confirmedDiagnosis.trim() || undefined,
        resolutionNotes: resolutionNotes.trim() || undefined,
      }),
    onSuccess: () => {
      toast.show('Incident updated');
      void queryClient.invalidateQueries({ queryKey: ['poultry-health-incident', inc?.id] });
      void queryClient.invalidateQueries({ queryKey: ['poultry-health-incidents'] });
      void queryClient.invalidateQueries({ queryKey: ['poultry-health-summary'] });
    },
    onError: (err) => setErrMsg(err instanceof ApiError ? err.message : 'Could not update incident.'),
  });

  return (
    <Modal open={incidentId !== null} onClose={onClose} title={inc ? `${inc.reference} — ${inc.title}` : 'Incident details'}>
      {detailQuery.isLoading && <p className="py-md text-body-md text-ink-muted">Loading incident details...</p>}
      {detailQuery.isError && (
        <p role="alert" className="text-body-md text-brick-text">
          {detailQuery.error instanceof ApiError ? detailQuery.error.message : 'Could not load incident details.'}
        </p>
      )}
      {detailQuery.data && inc && (
        <div className="space-y-lg">
          <div className="flex flex-wrap items-center justify-between gap-sm rounded-panel border border-border bg-surface-subtle p-md">
            <div className="space-y-xs">
              <p className="text-body-medium text-ink">
                {inc.flockReference} · {inc.flockName} ({inc.houseCode})
              </p>
              <p className="text-label-sm text-ink-muted">
                Reported {formatDate(inc.incidentDate)} by {inc.recordedByName}
                {inc.affectedCount !== null ? ` · ${formatNumber(inc.affectedCount)} affected` : ''}
              </p>
            </div>
            <div className="flex items-center gap-md">
              <StatusDot tone={SEVERITY_TONE[inc.severity]} label={SEVERITY_LABEL[inc.severity]} />
              <StatusDot tone={INCIDENT_STATUS_TONE[inc.status]} label={INCIDENT_STATUS_LABEL[inc.status]} />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
            <div>
              <p className="text-label-sm text-ink-subtle">Observed symptoms</p>
              <p className="mt-xs text-body-md text-ink">{inc.observedSymptoms}</p>
            </div>
            <div>
              <p className="text-label-sm text-ink-subtle">Suspected condition (staff note)</p>
              <p className="mt-xs text-body-md text-ink">{inc.suspectedCondition ?? '-'}</p>
              <p className="mt-sm text-label-sm text-ink-subtle">Confirmed vet diagnosis</p>
              <p className="mt-xs text-body-md text-ink">{inc.confirmedDiagnosis ?? 'Not confirmed'}</p>
            </div>
          </div>

          {canManage && (
            <div className="rounded-panel border border-border p-md space-y-md">
              <p className="text-section-title text-ink">Update status & resolution</p>
              {errMsg && (
                <p role="alert" className="rounded-control border border-brick bg-brick-tint px-md py-sm text-body-md text-brick-text">
                  {errMsg}
                </p>
              )}
              <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
                <SelectField
                  label="Status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as HealthIncidentStatus)}
                  options={HEALTH_INCIDENT_STATUSES.map((s) => ({ value: s, label: INCIDENT_STATUS_LABEL[s] }))}
                />
                <SelectField
                  label="Severity"
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as HealthSeverity)}
                  options={HEALTH_SEVERITIES.map((s) => ({ value: s, label: SEVERITY_LABEL[s] }))}
                />
              </div>
              <TextField
                label="Confirmed veterinary diagnosis (only from vet)"
                value={confirmedDiagnosis}
                onChange={(e) => setConfirmedDiagnosis(e.target.value)}
                placeholder="Optional"
              />
              <TextField
                label="Resolution / status notes (required to close)"
                value={resolutionNotes}
                onChange={(e) => setResolutionNotes(e.target.value)}
                placeholder="Document outcome or resolution"
              />
              <div className="flex flex-wrap justify-between gap-sm">
                <div className="flex flex-wrap gap-sm">
                  {inc.status !== 'CLOSED' && (
                    <Button type="button" variant="secondary" onClick={() => onRecordObservation(inc)}>
                      Add observation
                    </Button>
                  )}
                  <Button type="button" variant="secondary" onClick={() => onRecordConsultation(inc)}>
                    Log vet consultation
                  </Button>
                </div>
                <Button type="button" disabled={updateMutation.isPending} onClick={() => updateMutation.mutate()}>
                  {updateMutation.isPending ? 'Saving...' : 'Save changes'}
                </Button>
              </div>
            </div>
          )}

          <div>
            <p className="mb-sm text-section-title text-ink">Observations ({detailQuery.data.observations.length})</p>
            {detailQuery.data.observations.length === 0 ? (
              <p className="text-body-md text-ink-muted">No follow-up observations recorded yet.</p>
            ) : (
              <ul className="space-y-sm">
                {detailQuery.data.observations.map((o) => (
                  <li key={o.id} className="rounded-control border border-border bg-white p-sm">
                    <div className="flex flex-wrap items-center justify-between gap-sm">
                      <span className="text-body-medium text-ink">{formatDate(o.observationDate)} · {o.flockCondition}</span>
                      <StatusDot tone={SEVERITY_TONE[o.severity]} label={SEVERITY_LABEL[o.severity]} />
                    </div>
                    <p className="mt-xs text-body-md text-ink">{o.observedSymptoms}</p>
                    <p className="mt-xs text-label-sm text-ink-muted">
                      Recorded by {o.recordedByName}
                      {o.deceasedCount > 0 ? ` · ${o.deceasedCount} deceased (FlockEvent #${o.flockEventId})` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <p className="mb-sm text-section-title text-ink">Veterinary consultations ({detailQuery.data.consultations.length})</p>
            {detailQuery.data.consultations.length === 0 ? (
              <p className="text-body-md text-ink-muted">No veterinary consultations linked to this incident.</p>
            ) : (
              <ul className="space-y-sm">
                {detailQuery.data.consultations.map((c) => (
                  <li key={c.id} className="rounded-control border border-border bg-white p-sm">
                    <p className="text-body-medium text-ink">{formatDate(c.consultationDate)} · {c.vetName}</p>
                    {c.diagnosis && <p className="mt-xs text-label-sm text-pine">Diagnosis: {c.diagnosis}</p>}
                    <p className="mt-xs text-body-md text-ink">{c.recommendations}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
