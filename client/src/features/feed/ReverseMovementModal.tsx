import { zodResolver } from '@hookform/resolvers/zod';
import {
  formatKg,
  reverseFeedMovementSchema,
  type FeedStockMovementItem,
  type ReverseFeedMovementInput,
} from '@ziwani/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Button, Modal, TextField, useToast } from '../../components';
import { ApiError } from '../../lib/api';
import { feedService } from '../../services/feed';
import { FEED_MOVEMENT_LABEL } from './feedLabels';

const FORM_ID = 'reverse-movement-form';

function makeKey(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `rev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function ReverseMovementModal({
  movement,
  open,
  onClose,
}: {
  movement: FeedStockMovementItem | null;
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
  } = useForm<z.input<typeof reverseFeedMovementSchema>, unknown, ReverseFeedMovementInput>({
    resolver: zodResolver(reverseFeedMovementSchema),
    defaultValues: { reason: '', notes: '', idempotencyKey: makeKey() },
  });

  useEffect(() => {
    if (open) {
      reset({ reason: '', notes: '', idempotencyKey: makeKey() });
      setConfirmed(false);
      setFormError(null);
    }
  }, [open, movement?.id, reset]);

  const mutation = useMutation({
    mutationFn: (input: ReverseFeedMovementInput) => {
      if (!movement) throw new Error('Missing movement');
      return feedService.reverseMovement(movement.id, input);
    },
    onSuccess: (res) => {
      toast.show(`Reversed movement #${res.movement.reversedMovementId} for ${res.movement.feedTypeCode}`);
      void queryClient.invalidateQueries({ queryKey: ['feed-types'] });
      void queryClient.invalidateQueries({ queryKey: ['feed-movements'] });
      void queryClient.invalidateQueries({ queryKey: ['feed-summary'] });
      onClose();
    },
    onError: (err) => setFormError(err instanceof ApiError ? err.message : 'Could not reverse movement.'),
  });

  if (!movement) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Reverse movement #${movement.id}`}
      description={`Creates an immutable STOCK_REVERSAL for ${FEED_MOVEMENT_LABEL[movement.movementType]} (${formatKg(movement.quantityDeltaGrams)}) on ${movement.feedTypeCode}.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={FORM_ID} disabled={mutation.isPending || !confirmed}>
            {mutation.isPending ? 'Reversing' : 'Confirm reversal'}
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
        <TextField
          label="Reversal reason"
          placeholder="e.g. Duplicate entry or wrong flock selected"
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
          <span>I confirm creating an immutable reversal of {formatKg(-movement.quantityDeltaGrams)}.</span>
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
