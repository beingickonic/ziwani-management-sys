import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  HEALTH_SEVERITIES,
  createHealthObservationSchema,
  type CreateHealthObservationInput,
  type HealthIncidentItem,
} from '@ziwani/shared';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button, Modal, SelectField, TextField, useToast } from '../../components';
import { ApiError } from '../../lib/api';
import { flocksService } from '../../services/flocks';
import { poultryHealthService } from '../../services/poultryHealth';
import { SEVERITY_LABEL } from './healthLabels';

interface Props {
  open: boolean;
  onClose: () => void;
  incident: HealthIncidentItem | null;
}

type MortalityMode = 'none' | 'record' | 'link';

export function RecordObservationModal({ open, onClose, incident }: Props) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [serverError, setServerError] = useState<string | null>(null);
  const [mortalityMode, setMortalityMode] = useState<MortalityMode>('none');
  const today = new Date().toISOString().slice(0, 10);

  const flockEventsQuery = useQuery({
    queryKey: ['flock-events-for-health', incident?.flockId],
    queryFn: () => flocksService.events(incident!.flockId),
    enabled: open && Boolean(incident?.flockId) && mortalityMode === 'link',
  });

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(createHealthObservationSchema),
    defaultValues: {
      observationDate: today,
      severity: 'MODERATE' as const,
      deceasedCount: 0,
    },
  });

  useEffect(() => {
    if (open && incident) {
      setServerError(null);
      setMortalityMode('none');
      reset({
        observationDate: today,
        observedSymptoms: '',
        flockCondition: '',
        severity: incident.severity,
        deceasedCount: 0,
        mortalityReason: '',
        notes: '',
      });
    }
  }, [open, incident, reset, today]);

  const mutation = useMutation({
    mutationFn: (data: CreateHealthObservationInput) => poultryHealthService.createObservation(incident!.id, data),
    onSuccess: () => {
      toast.show('Observation recorded');
      void queryClient.invalidateQueries({ queryKey: ['poultry-health-incident', incident?.id] });
      void queryClient.invalidateQueries({ queryKey: ['poultry-health-observations'] });
      void queryClient.invalidateQueries({ queryKey: ['poultry-health-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['flocks'] });
      void queryClient.invalidateQueries({ queryKey: ['farm-overview'] });
      onClose();
    },
    onError: (err) => setServerError(err instanceof ApiError ? err.message : 'Could not save observation.'),
  });

  if (!incident) return null;

  const mortalityEvents = (flockEventsQuery.data ?? []).filter((ev) => ev.eventType === 'MORTALITY');

  return (
    <Modal open={open} onClose={onClose} title={`Record observation — ${incident.reference}`}>
      <form
        className="space-y-md"
        onSubmit={handleSubmit((data) => {
          setServerError(null);
          const payload: CreateHealthObservationInput = {
            ...(data as CreateHealthObservationInput),
            deceasedCount: mortalityMode === 'none' ? 0 : Number(data.deceasedCount ?? 0),
            existingMortalityEventId: mortalityMode === 'link' ? Number(data.existingMortalityEventId) : undefined,
            mortalityReason: mortalityMode === 'record' ? data.mortalityReason : undefined,
          };
          mutation.mutate(payload);
        })}
        noValidate
      >
        {serverError && (
          <p role="alert" className="rounded-control border border-brick bg-brick-tint px-md py-sm text-body-md text-brick-text">
            {serverError}
          </p>
        )}

        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <TextField label="Observation date" type="date" error={errors.observationDate?.message} {...register('observationDate')} />
          <SelectField
            label="Severity"
            error={errors.severity?.message}
            options={HEALTH_SEVERITIES.map((s) => ({ value: s, label: SEVERITY_LABEL[s] }))}
            {...register('severity')}
          />
        </div>

        <TextField label="Observed symptoms" placeholder="Factual clinical signs" error={errors.observedSymptoms?.message} {...register('observedSymptoms')} />

        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <TextField label="General flock condition" placeholder="e.g. Alert, reduced feed intake" error={errors.flockCondition?.message} {...register('flockCondition')} />
          <TextField
            label="Affected birds"
            type="number"
            min={0}
            error={errors.affectedCount?.message}
            {...register('affectedCount', {
              setValueAs: (v) => (v === '' || v === null || v === undefined ? undefined : Number(v)),
            })}
          />
        </div>

        <div className="rounded-panel border border-border bg-surface-subtle p-md space-y-sm">
          <p className="text-label-md text-ink">Mortality confirmation</p>
          <div className="flex flex-wrap gap-sm">
            {([
              ['none', 'No mortality'],
              ['record', 'Record new mortality'],
              ['link', 'Link existing mortality event'],
            ] as const).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  setMortalityMode(mode);
                  if (mode === 'none') {
                    setValue('deceasedCount', 0);
                    setValue('existingMortalityEventId', undefined);
                    setValue('mortalityReason', '');
                  }
                }}
                className={`rounded-control border px-md py-xs text-label-sm ${
                  mortalityMode === mode
                    ? 'border-pine bg-pine text-white'
                    : 'border-border bg-white text-ink hover:bg-paper-hover'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {mortalityMode === 'record' && (
            <div className="grid grid-cols-1 gap-md pt-xs sm:grid-cols-2">
              <TextField
                label="Deceased birds"
                type="number"
                min={1}
                error={errors.deceasedCount?.message}
                {...register('deceasedCount')}
              />
              <TextField
                label="Mortality reason"
                placeholder="Required for flock ledger"
                error={errors.mortalityReason?.message}
                {...register('mortalityReason')}
              />
            </div>
          )}

          {mortalityMode === 'link' && (
            <div className="pt-xs">
              <SelectField
                label="Existing mortality event (will not decrement population again)"
                error={errors.existingMortalityEventId?.message}
                options={[
                  { value: '', label: flockEventsQuery.isLoading ? 'Loading mortality events...' : 'Select mortality event' },
                  ...mortalityEvents.map((ev) => ({
                    value: String(ev.id),
                    label: `#${ev.id} · ${ev.eventDate} · ${Math.abs(ev.quantityDelta)} birds (${ev.reason ?? 'No reason'})`,
                  })),
                ]}
                {...register('existingMortalityEventId', {
                  onChange: (e) => {
                    const selected = mortalityEvents.find((ev) => String(ev.id) === e.target.value);
                    if (selected) setValue('deceasedCount', Math.abs(selected.quantityDelta));
                  },
                })}
              />
            </div>
          )}
        </div>

        <TextField label="Notes" placeholder="Optional follow-up notes" error={errors.notes?.message} {...register('notes')} />

        <div className="flex justify-end gap-sm pt-sm">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving...' : 'Save observation'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
