import { zodResolver } from '@hookform/resolvers/zod';
import {
  formatKg,
  recordFeedIssueSchema,
  type FeedTypeItem,
  type RecordFeedIssueInput,
} from '@ziwani/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Button, Modal, SelectField, TextField, useToast } from '../../components';
import { ApiError } from '../../lib/api';
import { feedService } from '../../services/feed';
import { flocksService } from '../../services/flocks';

const FORM_ID = 'issue-feed-form';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function makeKey(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `iss-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function IssueFeedModal({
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

  const flocksQuery = useQuery({
    queryKey: ['flocks-active-for-feed'],
    queryFn: () => flocksService.list({ status: 'ACTIVE', pageSize: 100 }),
    enabled: open,
  });

  const activeTypes = feedTypes.filter((f) => f.isActive && f.currentStockGrams > 0);
  const activeFlocks = flocksQuery.data?.items ?? [];

  const typeOptions = [
    { value: '', label: activeTypes.length === 0 ? 'No feed types with stock' : 'Select feed type' },
    ...activeTypes.map((f) => ({
      value: String(f.id),
      label: `${f.code} — ${f.name} (${formatKg(f.currentStockGrams)} available)`,
    })),
  ];

  const flockOptions = [
    {
      value: '',
      label: flocksQuery.isLoading
        ? 'Loading active flocks...'
        : activeFlocks.length === 0
          ? 'No active flocks available'
          : 'Select an active flock',
    },
    ...activeFlocks.map((f) => ({
      value: String(f.id),
      label: `${f.reference} — ${f.name} (${f.houseCode})`,
    })),
  ];

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<z.input<typeof recordFeedIssueSchema>, unknown, RecordFeedIssueInput>({
    resolver: zodResolver(recordFeedIssueSchema),
    defaultValues: {
      feedTypeId: '' as unknown as number,
      flockId: '' as unknown as number,
      quantityKg: '' as unknown as number,
      movementDate: todayIso(),
      referenceNo: '',
      notes: '',
      idempotencyKey: makeKey(),
    },
  });

  useEffect(() => {
    if (open) {
      reset({
        feedTypeId: '' as unknown as number,
        flockId: '' as unknown as number,
        quantityKg: '' as unknown as number,
        movementDate: todayIso(),
        referenceNo: '',
        notes: '',
        idempotencyKey: makeKey(),
      });
      setConfirmed(false);
      setFormError(null);
    }
  }, [open, reset]);

  const mutation = useMutation({
    mutationFn: feedService.recordIssue,
    onSuccess: (res) => {
      toast.show(
        `Issued ${formatKg(Math.abs(res.movement.quantityDeltaGrams))} of ${res.movement.feedTypeCode} to ${res.movement.flockReference}`,
      );
      void queryClient.invalidateQueries({ queryKey: ['feed-types'] });
      void queryClient.invalidateQueries({ queryKey: ['feed-movements'] });
      void queryClient.invalidateQueries({ queryKey: ['feed-summary'] });
      onClose();
    },
    onError: (err) => setFormError(err instanceof ApiError ? err.message : 'Could not issue feed.'),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record feed issue"
      description="Issue feed from stock to an active flock and its assigned active house."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={FORM_ID}
            disabled={mutation.isPending || !confirmed || activeTypes.length === 0 || activeFlocks.length === 0}
          >
            {mutation.isPending ? 'Saving' : 'Issue feed'}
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
        className="grid grid-cols-1 gap-lg sm:grid-cols-2"
      >
        <input type="hidden" {...register('idempotencyKey')} />
        <div className="sm:col-span-2">
          <SelectField label="Feed type" options={typeOptions} error={errors.feedTypeId?.message} {...register('feedTypeId')} />
        </div>
        <div className="sm:col-span-2">
          <SelectField label="Active flock" options={flockOptions} error={errors.flockId?.message} {...register('flockId')} />
        </div>
        <TextField
          label="Quantity issued (kg)"
          inputMode="decimal"
          placeholder="e.g. 50"
          error={errors.quantityKg?.message}
          {...register('quantityKg')}
        />
        <TextField label="Issue date" type="date" error={errors.movementDate?.message} {...register('movementDate')} />
        <div className="sm:col-span-2">
          <TextField label="Reference (optional)" error={errors.referenceNo?.message} {...register('referenceNo')} />
        </div>
        <div className="sm:col-span-2">
          <TextField label="Notes (optional)" error={errors.notes?.message} {...register('notes')} />
        </div>
        <label className="flex items-start gap-sm rounded-control border border-border bg-surface-subtle p-md text-body-md text-ink sm:col-span-2">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
            className="mt-xs h-4 w-4 accent-pine"
          />
          <span>I confirm issuing this feed quantity from available inventory to the selected active flock.</span>
        </label>
        {formError ? (
          <p role="alert" className="text-body-md text-brick-text sm:col-span-2">
            {formError}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
