import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  FOLLOW_UP_STATUSES,
  HEALTH_SEVERITIES,
  createHealthIncidentSchema,
  type CreateHealthIncidentInput,
  type FlockItem,
} from '@ziwani/shared';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button, Modal, SelectField, TextField, useToast } from '../../components';
import { ApiError } from '../../lib/api';
import { poultryHealthService } from '../../services/poultryHealth';
import { FOLLOW_UP_LABEL, SEVERITY_LABEL } from './healthLabels';

interface Props {
  open: boolean;
  onClose: () => void;
  flocks: FlockItem[];
  defaultFlockId?: number;
}

export function CreateIncidentModal({ open, onClose, flocks, defaultFlockId }: Props) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [serverError, setServerError] = useState<string | null>(null);
  const today = new Date().toISOString().slice(0, 10);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(createHealthIncidentSchema),
    defaultValues: {
      flockId: defaultFlockId ?? flocks[0]?.id,
      incidentDate: today,
      severity: 'MODERATE' as const,
      followUpStatus: 'PENDING' as const,
    },
  });

  useEffect(() => {
    if (open) {
      setServerError(null);
      reset({
        flockId: defaultFlockId ?? flocks[0]?.id,
        incidentDate: today,
        title: '',
        observedSymptoms: '',
        suspectedCondition: '',
        severity: 'MODERATE',
        affectedCount: undefined,
        followUpDate: undefined,
        followUpStatus: 'PENDING',
        notes: '',
      });
    }
  }, [open, defaultFlockId, flocks, reset, today]);

  const create = useMutation({
    mutationFn: (data: CreateHealthIncidentInput) => poultryHealthService.createIncident(data),
    onSuccess: (inc) => {
      toast.show(`Incident ${inc.reference} recorded`);
      void queryClient.invalidateQueries({ queryKey: ['poultry-health-incidents'] });
      void queryClient.invalidateQueries({ queryKey: ['poultry-health-summary'] });
      onClose();
    },
    onError: (err) => setServerError(err instanceof ApiError ? err.message : 'Could not record incident.'),
  });

  return (
    <Modal open={open} onClose={onClose} title="Report health incident">
      <form
        className="space-y-md"
        onSubmit={handleSubmit((data) => {
          setServerError(null);
          create.mutate(data);
        })}
        noValidate
      >
        {serverError && (
          <p role="alert" className="rounded-control border border-brick bg-brick-tint px-md py-sm text-body-md text-brick-text">
            {serverError}
          </p>
        )}

        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <SelectField
            label="Active flock"
            error={errors.flockId?.message}
            options={[
              { value: '', label: 'Select flock' },
              ...flocks.map((f) => ({
                value: String(f.id),
                label: `${f.reference} — ${f.name} (${f.houseCode}, ${f.currentPopulation} birds)`,
              })),
            ]}
            {...register('flockId')}
          />
          <TextField label="Incident date" type="date" error={errors.incidentDate?.message} {...register('incidentDate')} />
        </div>

        <TextField label="Incident title" placeholder="e.g. Respiratory sneezing in east bay" error={errors.title?.message} {...register('title')} />

        <div>
          <label className="mb-xs block text-label-md text-ink" htmlFor="inc-symptoms">
            Observed symptoms
          </label>
          <textarea
            id="inc-symptoms"
            rows={3}
            className="w-full rounded-control border border-border bg-white px-md py-sm text-body-md text-ink focus:border-pine focus:outline-none"
            placeholder="Describe factual clinical signs observed"
            {...register('observedSymptoms')}
          />
          {errors.observedSymptoms && <p className="mt-xs text-label-sm text-brick-text">{errors.observedSymptoms.message}</p>}
        </div>

        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <TextField
            label="Suspected condition (non-diagnostic)"
            placeholder="Optional staff note"
            error={errors.suspectedCondition?.message}
            {...register('suspectedCondition')}
          />
          <SelectField
            label="Severity"
            error={errors.severity?.message}
            options={HEALTH_SEVERITIES.map((s) => ({ value: s, label: SEVERITY_LABEL[s] }))}
            {...register('severity')}
          />
        </div>

        <div className="grid grid-cols-1 gap-md sm:grid-cols-3">
          <TextField
            label="Affected birds"
            type="number"
            min={0}
            error={errors.affectedCount?.message}
            {...register('affectedCount', {
              setValueAs: (v) => (v === '' || v === null || v === undefined ? undefined : Number(v)),
            })}
          />
          <TextField
            label="Follow-up date"
            type="date"
            error={errors.followUpDate?.message}
            {...register('followUpDate', { setValueAs: (v) => (v === '' ? undefined : v) })}
          />
          <SelectField
            label="Follow-up status"
            error={errors.followUpStatus?.message}
            options={FOLLOW_UP_STATUSES.map((s) => ({ value: s, label: FOLLOW_UP_LABEL[s] }))}
            {...register('followUpStatus')}
          />
        </div>

        <TextField label="Notes" placeholder="Additional context" error={errors.notes?.message} {...register('notes')} />

        <div className="flex justify-end gap-sm pt-sm">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? 'Saving...' : 'Save incident'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
