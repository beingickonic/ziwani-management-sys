import { useMutation, useQueryClient } from '@tanstack/react-query';
import { reverseProductMovementSchema, type ProductAllocationMovementItem } from '@ziwani/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { Button, Modal, TextField, useToast } from '../../components';
import { ApiError } from '../../lib/api';
import { formatDate, formatNumber } from '../../lib/format';
import { productsService } from '../../services/products';
import { createClientIdempotencyKey, PRODUCT_MOVEMENT_LABEL } from './productLabels';

interface ReverseMovementModalProps {
  movement: ProductAllocationMovementItem | null;
  open: boolean;
  onClose: () => void;
}

export function ReverseMovementModal({ movement, open, onClose }: ReverseMovementModalProps) {
  const qc = useQueryClient();
  const toast = useToast();

  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(() => createClientIdempotencyKey('rev'));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setReason('');
    setNotes('');
    setConfirmed(false);
    setIdempotencyKey(createClientIdempotencyKey('rev'));
    setError(null);
  }, [open, movement?.id]);

  const mutation = useMutation({
    mutationFn: (input: Parameters<typeof productsService.reverseMovement>[1]) =>
      productsService.reverseMovement(movement!.id, input),
    onSuccess: async (res) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['products'] }),
        qc.invalidateQueries({ queryKey: ['products-summary'] }),
        qc.invalidateQueries({ queryKey: ['product', movement!.productId] }),
        qc.invalidateQueries({ queryKey: ['product-movements', movement!.productId] }),
      ]);
      toast.show(`Movement reversed. New balance: ${formatNumber(res.movement.balanceAfterUnits)}`);
      onClose();
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : 'Could not reverse movement.');
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!movement) return;
    setError(null);

    if (!confirmed) {
      setError('Confirm this reversal before submitting.');
      return;
    }

    const parsed = reverseProductMovementSchema.safeParse({
      idempotencyKey,
      reason,
      notes: notes.trim() || null,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Enter a reversal reason.');
      return;
    }

    mutation.mutate(parsed.data);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Reverse stock movement"
      description="Reversal appends a new immutable REVERSAL ledger movement; original history is preserved."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="reverse-movement-form" disabled={mutation.isPending}>
            {mutation.isPending ? 'Reversing...' : 'Confirm reversal'}
          </Button>
        </>
      }
    >
      {movement ? (
        <form id="reverse-movement-form" onSubmit={handleSubmit} className="flex flex-col gap-md" noValidate>
          {error ? (
            <div className="rounded-control border border-brick bg-brick/5 px-md py-sm text-body-md text-brick-text" role="alert">
              {error}
            </div>
          ) : null}

          <div className="rounded-control border border-border bg-surface-subtle p-md text-body-sm">
            <p className="font-semibold text-ink">
              #{movement.id} · {PRODUCT_MOVEMENT_LABEL[movement.movementType]} ({movement.quantityDeltaUnits > 0 ? `+${movement.quantityDeltaUnits}` : movement.quantityDeltaUnits} units)
            </p>
            <p className="mt-xs text-ink-muted">
              Date: {formatDate(movement.movementDate)} · Reason: {movement.reason ?? '—'}
            </p>
          </div>

          <TextField
            label="Reversal reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Entered against wrong product"
            required
          />

          <TextField
            label="Notes (optional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />

          <label className="flex items-start gap-sm rounded-control border border-border bg-surface-subtle p-md text-body-md text-ink">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-border-strong text-pine"
            />
            <span>I understand this appends a compensating REVERSAL entry and cannot be undone.</span>
          </label>
        </form>
      ) : null}
    </Modal>
  );
}
