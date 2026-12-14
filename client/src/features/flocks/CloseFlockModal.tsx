import { zodResolver } from '@hookform/resolvers/zod';
import {
  FLOCK_CLOSED_STATUSES,
  closeFlockSchema,
  type CloseFlockInput,
  type FlockItem,
} from '@ziwani/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Button, Modal, SelectField, TextField, useToast } from '../../components';
import { ApiError } from '../../lib/api';
import { formatNumber } from '../../lib/format';
import { flocksService } from '../../services/flocks';
import { FLOCK_CLOSED_STATUS_LABEL } from './flockLabels';

const FORM_ID = 'close-flock-form';

const STATUS_OPTIONS = FLOCK_CLOSED_STATUSES.map((s) => ({
  value: s,
  label: FLOCK_CLOSED_STATUS_LABEL[s],
}));

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function CloseFlockModal({
  flock,
  open,
  onClose,
}: {
  flock: FlockItem;
  open: boolean;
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
    formState: { errors },
  } = useForm<z.input<typeof closeFlockSchema>, unknown, CloseFlockInput>({
    resolver: zodResolver(closeFlockSchema),
    defaultValues: {
      status: 'COMPLETED',
      eventDate: todayIso(),
      reason: '',
      notes: '',
    },
  });

  useEffect(() => {
    if (open) {
      reset({
        status: 'COMPLETED',
        eventDate: todayIso(),
        reason: '',
        notes: '',
      });
      setConfirmed(false);
      setFormError(null);
    }
  }, [open, reset]);

  const close = useMutation({
    mutationFn: (input: CloseFlockInput) => flocksService.close(flock.id, input),
    onSuccess: (updated) => {
      toast.show(`Flock ${updated.reference} closed`);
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
    onError: (err) => setFormError(err instanceof ApiError ? err.message : 'Could not close flock.'),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Close ${flock.reference} — ${flock.name}`}
      description="Closing a flock is a lifecycle operation. Once closed, metadata edits and house transfers are disabled, and house capacity is released."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={FORM_ID} disabled={close.isPending || !confirmed}>
            {close.isPending ? 'Closing' : 'Confirm closure'}
          </Button>
        </>
      }
    >
      <form
        id={FORM_ID}
        noValidate
        onSubmit={handleSubmit((v) => {
          if (close.isPending || !confirmed) return;
          setFormError(null);
          close.mutate(v);
        })}
        className="flex flex-col gap-lg"
      >
        <SelectField
          label="Closing status"
          options={STATUS_OPTIONS}
          error={errors.status?.message}
          {...register('status')}
        />
        <TextField
          label="Closure date"
          type="date"
          error={errors.eventDate?.message}
          {...register('eventDate')}
        />
        <TextField
          label="Closure reason"
          placeholder="e.g. End of laying cycle or batch sold"
          error={errors.reason?.message}
          {...register('reason')}
        />
        <TextField
          label="Notes (optional)"
          error={errors.notes?.message}
          {...register('notes')}
        />
        <label className="flex items-start gap-sm rounded-control border border-border bg-surface-subtle p-md text-body-md text-ink">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
            className="mt-xs h-4 w-4 accent-pine"
          />
          <span>
            I confirm closing flock {flock.reference} ({formatNumber(flock.currentPopulation)} birds) and releasing its occupancy in {flock.houseCode}.
          </span>
        </label>
        {formError ? (
          <p role="alert" className="text-body-md text-brick-text">
            {formError}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
