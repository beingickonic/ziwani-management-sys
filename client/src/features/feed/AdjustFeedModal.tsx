import { zodResolver } from '@hookform/resolvers/zod';
import {
  formatKg,
  recordFeedAdjustmentSchema,
  type FeedTypeItem,
  type RecordFeedAdjustmentInput,
} from '@ziwani/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Button, Modal, SelectField, TextField, useToast } from '../../components';
import { ApiError } from '../../lib/api';
import { feedService } from '../../services/feed';

const FORM_ID = 'adjust-feed-form';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function makeKey(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `adj-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function AdjustFeedModal({
  feedTypes,
  open,
  onClose,
}: {
  feedTypes: FeedTypeItem[];
  open: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [confirmed, setConfirmed] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const activeTypes = feedTypes.filter((f) => f.isActive);
  const typeOptions = [
    { value: '', label: activeTypes.length === 0 ? 'No active feed types' : 'Select feed type' },
    ...activeTypes.map((f) => ({
      value: String(f.id),
      label: `${f.code} — ${f.name} (${formatKg(f.currentStockGrams)} current)`,
    })),
  ];

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<z.input<typeof recordFeedAdjustmentSchema>, unknown, RecordFeedAdjustmentInput>({
    resolver: zodResolver(recordFeedAdjustmentSchema),
    defaultValues: {
      feedTypeId: '' as unknown as number,
      quantityDeltaKg: '' as unknown as number,
      movementDate: todayIso(),
      reason: '',
      notes: '',
      idempotencyKey: makeKey(),
    },
  });

  useEffect(() => {
    if (open) {
      reset({
        feedTypeId: '' as unknown as number,
        quantityDeltaKg: '' as unknown as number,
        movementDate: todayIso(),
        reason: '',
        notes: '',
        idempotencyKey: makeKey(),
      });
      setConfirmed(false);
      setFormError(null);
    }
  }, [open, reset]);

  const mutation = useMutation({
    mutationFn: feedService.recordAdjustment,
    onSuccess: (res) => {
      toast.show(`Adjusted ${res.movement.feedTypeCode} (${formatKg(res.movement.balanceAfterGrams)} remaining)`);
      void queryClient.invalidateQueries({ queryKey: ['feed-types'] });
      void queryClient.invalidateQueries({ queryKey: ['feed-movements'] });
      void queryClient.invalidateQueries({ queryKey: ['feed-summary'] });
      onClose();
    },
    onError: (err) => setFormError(err instanceof ApiError ? err.message : 'Could not adjust stock.'),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Adjust feed stock"
      description="Record a positive or negative stock correction with an explicit audit reason."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={FORM_ID} disabled={mutation.isPending || !confirmed || activeTypes.length === 0}>
            {mutation.isPending ? 'Saving' : 'Save adjustment'}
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
        <input type="hidden" {...register('idempotencyKey')} />
        <SelectField label="Feed type" options={typeOptions} error={errors.feedTypeId?.message} {...register('feedTypeId')} />
        <TextField
          label="Adjustment (+ or - kg)"
          inputMode="text"
          placeholder="e.g. -5 or 10"
          error={errors.quantityDeltaKg?.message}
          {...register('quantityDeltaKg')}
        />
        <TextField label="Adjustment date" type="date" error={errors.movementDate?.message} {...register('movementDate')} />
        <TextField
          label="Reason"
          placeholder="e.g. Physical store count reconciliation"
          error={errors.reason?.message}
          {...register('reason')}
        />
        <TextField label="Notes (optional)" error={errors.notes?.message} {...register('notes')} />
        <label className="flex items-start gap-sm rounded-control border border-border bg-surface-subtle p-md text-body-md text-ink">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
            className="mt-xs h-4 w-4 accent-pine"
          />
          <span>I confirm this auditable stock adjustment.</span>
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
