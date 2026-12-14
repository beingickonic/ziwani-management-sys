import { useMutation, useQueryClient } from '@tanstack/react-query';
import { adjustProductStockSchema, type ProductItem } from '@ziwani/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { Button, Modal, SelectField, TextField, useToast } from '../../components';
import { ApiError } from '../../lib/api';
import { formatNumber } from '../../lib/format';
import { productsService } from '../../services/products';
import { createClientIdempotencyKey } from './productLabels';

interface AdjustStockModalProps {
  product: ProductItem;
  open: boolean;
  onClose: () => void;
}

export function AdjustStockModal({ product, open, onClose }: AdjustStockModalProps) {
  const qc = useQueryClient();
  const toast = useToast();

  const [direction, setDirection] = useState<'INCREASE' | 'DECREASE'>('INCREASE');
  const [quantity, setQuantity] = useState('1');
  const [movementDate, setMovementDate] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(() => createClientIdempotencyKey('adj'));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDirection('INCREASE');
    setQuantity('1');
    setMovementDate(new Date().toISOString().slice(0, 10));
    setReason('');
    setNotes('');
    setConfirmed(false);
    setIdempotencyKey(createClientIdempotencyKey('adj'));
    setError(null);
  }, [open]);

  const mutation = useMutation({
    mutationFn: (input: Parameters<typeof productsService.adjust>[1]) => productsService.adjust(product.id, input),
    onSuccess: async (res) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['products'] }),
        qc.invalidateQueries({ queryKey: ['products-summary'] }),
        qc.invalidateQueries({ queryKey: ['product', product.id] }),
        qc.invalidateQueries({ queryKey: ['product-movements', product.id] }),
      ]);
      toast.show(`Stock adjusted. New balance: ${formatNumber(res.movement.balanceAfterUnits)}`);
      onClose();
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : 'Could not adjust stock.');
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty <= 0) {
      setError('Enter a positive whole-unit quantity.');
      return;
    }
    const delta = direction === 'INCREASE' ? qty : -qty;
    if (delta < 0 && Math.abs(delta) > product.availableUnits) {
      setError(`Cannot decrease by ${qty}: only ${product.availableUnits} unit(s) available.`);
      return;
    }
    if (!confirmed) {
      setError('Confirm this stock adjustment before submitting.');
      return;
    }

    const parsed = adjustProductStockSchema.safeParse({
      quantityDeltaUnits: delta,
      movementDate,
      idempotencyKey,
      reason,
      notes: notes.trim() || null,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid stock adjustment.');
      return;
    }

    mutation.mutate(parsed.data);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Adjust stock — ${product.sku}`}
      description={`Current balance: ${formatNumber(product.availableUnits)} ${product.saleUnitLabel}(s). Creates an immutable ADJUSTMENT movement.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="adjust-stock-form" disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving...' : 'Confirm adjustment'}
          </Button>
        </>
      }
    >
      <form id="adjust-stock-form" onSubmit={handleSubmit} className="flex flex-col gap-md" noValidate>
        {error ? (
          <div className="rounded-control border border-brick bg-brick/5 px-md py-sm text-body-md text-brick-text" role="alert">
            {error}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <SelectField
            label="Adjustment direction"
            value={direction}
            onChange={(e) => setDirection(e.target.value as 'INCREASE' | 'DECREASE')}
            options={[
              { value: 'INCREASE', label: 'Increase (+)' },
              { value: 'DECREASE', label: 'Decrease (-)' },
            ]}
          />
          <TextField
            label={`Quantity (${product.saleUnitLabel}s)`}
            type="number"
            min={1}
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            required
          />
        </div>

        <TextField
          label="Movement date"
          type="date"
          value={movementDate}
          onChange={(e) => setMovementDate(e.target.value)}
          required
        />

        <TextField
          label="Reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Physical store recount"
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
          <span>
            I confirm recording a <strong>{direction === 'INCREASE' ? `+${quantity}` : `-${quantity}`}</strong> adjustment.
          </span>
        </label>
      </form>
    </Modal>
  );
}
