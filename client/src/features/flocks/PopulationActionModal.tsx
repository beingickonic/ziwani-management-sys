import { zodResolver } from '@hookform/resolvers/zod';
import {
  recordAdditionSchema,
  recordAdjustmentSchema,
  recordMortalitySchema,
  type FlockItem,
} from '@ziwani/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button, Modal, TextField, useToast } from '../../components';
import { ApiError } from '../../lib/api';
import { formatNumber } from '../../lib/format';
import { flocksService } from '../../services/flocks';

export type PopulationActionMode = 'MORTALITY' | 'ADDITION' | 'ADJUSTMENT';

const FORM_ID = 'population-action-form';

const MODE_META: Record<
  PopulationActionMode,
  {
    title: string;
    quantityLabel: string;
    quantityHint: string;
    reasonPlaceholder: string;
    submitLabel: string;
    confirmText: (flock: FlockItem) => string;
  }
> = {
  MORTALITY: {
    title: 'Record mortality',
    quantityLabel: 'Mortality count (birds)',
    quantityHint: 'Must be a positive whole number and cannot exceed current population.',
    reasonPlaceholder: 'e.g. Heat stress or respiratory illness',
    submitLabel: 'Record mortality',
    confirmText: (f) => `I confirm deducting these birds from ${f.reference} (currently ${formatNumber(f.currentPopulation)} birds).`,
  },
  ADDITION: {
    title: 'Record bird addition',
    quantityLabel: 'Addition count (birds)',
    quantityHint: 'Must be a positive whole number within the assigned house available capacity.',
    reasonPlaceholder: 'e.g. Replacement pullets added',
    submitLabel: 'Record addition',
    confirmText: (f) => `I confirm adding these birds to ${f.reference} in house ${f.houseCode}.`,
  },
  ADJUSTMENT: {
    title: 'Adjust population',
    quantityLabel: 'Quantity change (+ or - birds)',
    quantityHint: 'Use a positive or negative whole number (non-zero) for headcount corrections.',
    reasonPlaceholder: 'e.g. Physical headcount reconciliation',
    submitLabel: 'Record adjustment',
    confirmText: (f) => `I confirm recording this auditable population correction for ${f.reference}.`,
  },
};

const formSchema = z.object({
  amount: z.string().trim().min(1, 'Enter bird count'),
  eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date (YYYY-MM-DD)'),
  reason: z.string().trim().min(3, 'Enter a reason (at least 3 characters)').max(200),
  notes: z.string().trim().max(500).optional(),
});

type FormValues = z.infer<typeof formSchema>;

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function PopulationActionModal({
  flock,
  mode,
  onClose,
}: {
  flock: FlockItem;
  mode: PopulationActionMode | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [confirmed, setConfirmed] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { amount: '', eventDate: todayIso(), reason: '', notes: '' },
  });

  useEffect(() => {
    if (mode) {
      reset({ amount: '', eventDate: todayIso(), reason: '', notes: '' });
      setConfirmed(false);
      setFormError(null);
    }
  }, [mode, flock.id, reset]);

  const mutation = useMutation({
    mutationFn: async (values: FormValues) => {
      if (!mode) throw new Error('Missing mode');
      const notes = values.notes?.trim() ? values.notes.trim() : undefined;
      if (mode === 'MORTALITY') {
        const parsed = recordMortalitySchema.safeParse({
          quantity: Number(values.amount),
          eventDate: values.eventDate,
          reason: values.reason,
          notes,
        });
        if (!parsed.success) {
          throw new Error(parsed.error.issues[0]?.message ?? 'Invalid mortality input.');
        }
        return flocksService.recordMortality(flock.id, parsed.data);
      }
      if (mode === 'ADDITION') {
        const parsed = recordAdditionSchema.safeParse({
          quantity: Number(values.amount),
          eventDate: values.eventDate,
          reason: values.reason,
          notes,
        });
        if (!parsed.success) {
          throw new Error(parsed.error.issues[0]?.message ?? 'Invalid addition input.');
        }
        return flocksService.recordAddition(flock.id, parsed.data);
      }
      const parsed = recordAdjustmentSchema.safeParse({
        quantityDelta: Number(values.amount),
        eventDate: values.eventDate,
        reason: values.reason,
        notes,
      });
      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message ?? 'Invalid adjustment input.');
      }
      return flocksService.recordAdjustment(flock.id, parsed.data);
    },
    onSuccess: (updated) => {
      toast.show(`Population updated for ${updated.reference} (${formatNumber(updated.currentPopulation)} birds)`);
      void queryClient.invalidateQueries({ queryKey: ['flock', flock.id] });
      void queryClient.invalidateQueries({ queryKey: ['flock-events', flock.id] });
      void queryClient.invalidateQueries({ queryKey: ['flocks'] });
      void queryClient.invalidateQueries({ queryKey: ['flocks-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['houses'] });
      void queryClient.invalidateQueries({ queryKey: ['houses-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['house', updated.houseId] });
      void queryClient.invalidateQueries({ queryKey: ['house-flocks', updated.houseId] });
      void queryClient.invalidateQueries({ queryKey: ['house-history', updated.houseId] });
      onClose();
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        setFormError(err.message);
      } else if (err instanceof Error) {
        setError('amount', { message: err.message });
      } else {
        setFormError('Could not update flock population.');
      }
    },
  });

  const meta = mode ? MODE_META[mode] : null;

  return (
    <Modal
      open={Boolean(mode)}
      onClose={onClose}
      title={meta ? `${meta.title} — ${flock.reference}` : ''}
      description={
        meta
          ? `Current population: ${formatNumber(flock.currentPopulation)} birds in house ${flock.houseCode}. ${meta.quantityHint}`
          : undefined
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={FORM_ID} disabled={mutation.isPending || !confirmed}>
            {mutation.isPending ? 'Saving' : meta?.submitLabel ?? 'Save'}
          </Button>
        </>
      }
    >
      <form
        id={FORM_ID}
        noValidate
        onSubmit={handleSubmit((v) => {
          if (mutation.isPending || !confirmed) return;
          setFormError(null);
          mutation.mutate(v);
        })}
        className="flex flex-col gap-lg"
      >
        <TextField
          label={meta?.quantityLabel ?? 'Quantity'}
          inputMode={mode === 'ADJUSTMENT' ? 'text' : 'numeric'}
          placeholder={mode === 'ADJUSTMENT' ? 'e.g. -5 or 10' : 'e.g. 10'}
          error={errors.amount?.message}
          {...register('amount')}
        />
        <TextField
          label="Event date"
          type="date"
          error={errors.eventDate?.message}
          {...register('eventDate')}
        />
        <TextField
          label="Reason"
          placeholder={meta?.reasonPlaceholder ?? 'Enter reason'}
          error={errors.reason?.message}
          {...register('reason')}
        />
        <TextField
          label="Notes (optional)"
          error={errors.notes?.message}
          {...register('notes')}
        />
        {meta ? (
          <label className="flex items-start gap-sm rounded-control border border-border bg-surface-subtle p-md text-body-md text-ink">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              className="mt-xs h-4 w-4 accent-pine"
            />
            <span>{meta.confirmText(flock)}</span>
          </label>
        ) : null}
        {formError ? (
          <p role="alert" className="text-body-md text-brick-text">
            {formError}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
