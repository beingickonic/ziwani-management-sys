import { zodResolver } from '@hookform/resolvers/zod';
import {
  formatKg,
  recordFeedReceiptSchema,
  type FeedTypeItem,
  type RecordFeedReceiptInput,
} from '@ziwani/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Button, Modal, SelectField, TextField, useToast } from '../../components';
import { ApiError } from '../../lib/api';
import { feedService } from '../../services/feed';

const FORM_ID = 'receive-feed-form';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function makeKey(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `rec-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function ReceiveFeedModal({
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
  const [formError, setFormError] = useState<string | null>(null);

  const activeTypes = feedTypes.filter((f) => f.isActive);
  const typeOptions = [
    { value: '', label: activeTypes.length === 0 ? 'No active feed types' : 'Select feed type' },
    ...activeTypes.map((f) => ({
      value: String(f.id),
      label: `${f.code} — ${f.name} (${formatKg(f.currentStockGrams)} in stock)`,
    })),
  ];

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<z.input<typeof recordFeedReceiptSchema>, unknown, RecordFeedReceiptInput>({
    resolver: zodResolver(recordFeedReceiptSchema),
    defaultValues: {
      feedTypeId: '' as unknown as number,
      quantityKg: '' as unknown as number,
      movementDate: todayIso(),
      referenceNo: '',
      sourceRef: '',
      notes: '',
      idempotencyKey: makeKey(),
    },
  });

  useEffect(() => {
    if (open) {
      reset({
        feedTypeId: '' as unknown as number,
        quantityKg: '' as unknown as number,
        movementDate: todayIso(),
        referenceNo: '',
        sourceRef: '',
        notes: '',
        idempotencyKey: makeKey(),
      });
      setFormError(null);
    }
  }, [open, reset]);

  const mutation = useMutation({
    mutationFn: feedService.recordReceipt,
    onSuccess: (res) => {
      toast.show(`Received ${formatKg(res.movement.quantityDeltaGrams)} of ${res.movement.feedTypeCode}`);
      void queryClient.invalidateQueries({ queryKey: ['feed-types'] });
      void queryClient.invalidateQueries({ queryKey: ['feed-movements'] });
      void queryClient.invalidateQueries({ queryKey: ['feed-summary'] });
      onClose();
    },
    onError: (err) => setFormError(err instanceof ApiError ? err.message : 'Could not record stock receipt.'),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Receive feed stock"
      description="Add incoming feed stock in kilograms (kg). Quantities are stored as exact integer grams."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={FORM_ID} disabled={mutation.isPending || activeTypes.length === 0}>
            {mutation.isPending ? 'Saving' : 'Record receipt'}
          </Button>
        </>
      }
    >
      <form
        id={FORM_ID}
        noValidate
        onSubmit={handleSubmit((v) => {
          if (mutation.isPending) return;
          setFormError(null);
          mutation.mutate(v);
        })}
        className="grid grid-cols-1 gap-lg sm:grid-cols-2"
      >
        <input type="hidden" {...register('idempotencyKey')} />
        <div className="sm:col-span-2">
          <SelectField
            label="Feed type"
            options={typeOptions}
            error={errors.feedTypeId?.message}
            {...register('feedTypeId')}
          />
        </div>
        <TextField
          label="Quantity received (kg)"
          inputMode="decimal"
          placeholder="e.g. 500"
          error={errors.quantityKg?.message}
          {...register('quantityKg')}
        />
        <TextField label="Receipt date" type="date" error={errors.movementDate?.message} {...register('movementDate')} />
        <TextField
          label="Batch / slip reference (optional)"
          placeholder="e.g. GRN-001"
          error={errors.referenceNo?.message}
          {...register('referenceNo')}
        />
        <TextField
          label="Source reference (optional)"
          placeholder="e.g. Delivery note"
          error={errors.sourceRef?.message}
          {...register('sourceRef')}
        />
        <div className="sm:col-span-2">
          <TextField label="Notes (optional)" error={errors.notes?.message} {...register('notes')} />
        </div>
        {formError ? (
          <p role="alert" className="text-body-md text-brick-text sm:col-span-2">
            {formError}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
