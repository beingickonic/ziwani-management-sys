import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  createVeterinaryConsultationSchema,
  type CreateVeterinaryConsultationInput,
  type FlockItem,
  type HealthIncidentItem,
} from '@ziwani/shared';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button, Modal, SelectField, TextField, useToast } from '../../components';
import { ApiError } from '../../lib/api';
import { poultryHealthService } from '../../services/poultryHealth';

interface Props {
  open: boolean;
  onClose: () => void;
  flocks: FlockItem[];
  incidents: HealthIncidentItem[];
  defaultFlockId?: number;
  defaultIncidentId?: number;
}

export function CreateConsultationModal({
  open,
  onClose,
  flocks,
  incidents,
  defaultFlockId,
  defaultIncidentId,
}: Props) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [serverError, setServerError] = useState<string | null>(null);
  const today = new Date().toISOString().slice(0, 10);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors },
  } = useForm<CreateVeterinaryConsultationInput>({
    resolver: zodResolver(createVeterinaryConsultationSchema),
    defaultValues: {
      flockId: defaultFlockId ?? flocks[0]?.id,
      incidentId: defaultIncidentId,
      consultationDate: today,
    },
  });

  const selectedFlockId = Number(watch('flockId') || 0);
  const matchingIncidents = incidents.filter((i) => !selectedFlockId || i.flockId === selectedFlockId);

  useEffect(() => {
    if (open) {
      setServerError(null);
      reset({
        flockId: defaultFlockId ?? flocks[0]?.id,
        incidentId: defaultIncidentId,
        consultationDate: today,
        vetName: '',
        vetLicenseOrClinic: '',
        vetContact: '',
        diagnosis: '',
        recommendations: '',
        followUpDate: undefined,
        notes: '',
      });
    }
  }, [open, defaultFlockId, defaultIncidentId, flocks, reset, today]);

  const mutation = useMutation({
    mutationFn: (data: CreateVeterinaryConsultationInput) => poultryHealthService.createConsultation(data),
    onSuccess: (c) => {
      toast.show(`Consultation with ${c.vetName} recorded`);
      void queryClient.invalidateQueries({ queryKey: ['poultry-health-consultations'] });
      void queryClient.invalidateQueries({ queryKey: ['poultry-health-summary'] });
      if (c.incidentId) {
        void queryClient.invalidateQueries({ queryKey: ['poultry-health-incident', c.incidentId] });
      }
      onClose();
    },
    onError: (err) => setServerError(err instanceof ApiError ? err.message : 'Could not save consultation.'),
  });

  return (
    <Modal open={open} onClose={onClose} title="Record veterinary consultation">
      <form
        className="space-y-md"
        onSubmit={handleSubmit((data) => {
          setServerError(null);
          mutation.mutate({
            ...data,
            incidentId: data.incidentId || undefined,
          });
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
            label="Flock"
            error={errors.flockId?.message}
            options={[
              { value: '', label: 'Select flock' },
              ...flocks.map((f) => ({ value: String(f.id), label: `${f.reference} — ${f.name}` })),
            ]}
            {...register('flockId')}
          />
          <SelectField
            label="Linked incident (optional)"
            error={errors.incidentId?.message}
            options={[
              { value: '', label: 'None' },
              ...matchingIncidents.map((i) => ({ value: String(i.id), label: `${i.reference} — ${i.title}` })),
            ]}
            {...register('incidentId')}
          />
        </div>

        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <TextField label="Consultation date" type="date" error={errors.consultationDate?.message} {...register('consultationDate')} />
          <TextField label="Veterinary officer" placeholder="e.g. Dr. Jane Mwangi" error={errors.vetName?.message} {...register('vetName')} />
        </div>

        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <TextField label="Clinic / KVB license" placeholder="Optional" error={errors.vetLicenseOrClinic?.message} {...register('vetLicenseOrClinic')} />
          <TextField label="Vet contact" placeholder="Phone or email" error={errors.vetContact?.message} {...register('vetContact')} />
        </div>

        <TextField label="Veterinary diagnosis (if confirmed)" placeholder="Leave blank if pending lab/vet confirmation" error={errors.diagnosis?.message} {...register('diagnosis')} />

        <div>
          <label className="mb-xs block text-label-md text-ink" htmlFor="vet-recs">
            Veterinary recommendations & instructions
          </label>
          <textarea
            id="vet-recs"
            rows={3}
            className="w-full rounded-control border border-border bg-white px-md py-sm text-body-md text-ink focus:border-pine focus:outline-none"
            placeholder="Record exact instructions from the veterinary professional"
            {...register('recommendations')}
          />
          {errors.recommendations && <p className="mt-xs text-label-sm text-brick-text">{errors.recommendations.message}</p>}
        </div>

        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <TextField
            label="Follow-up date"
            type="date"
            error={errors.followUpDate?.message}
            {...register('followUpDate', { setValueAs: (v) => (v === '' ? undefined : v) })}
          />
          <TextField label="Notes" placeholder="Optional notes" error={errors.notes?.message} {...register('notes')} />
        </div>

        <div className="flex justify-end gap-sm pt-sm">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving...' : 'Save consultation'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
