import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { allocateProductStockSchema, type ProductItem } from '@ziwani/shared';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Button, Modal, SelectField, TextField, useToast } from '../../components';
import { ApiError } from '../../lib/api';
import { formatDate, formatNumber } from '../../lib/format';
import { eggsService } from '../../services/eggs';
import { flocksService } from '../../services/flocks';
import { productsService } from '../../services/products';
import { createClientIdempotencyKey } from './productLabels';

interface AllocateStockModalProps {
  product: ProductItem;
  mode: 'ALLOCATE_IN' | 'DEALLOCATE_OUT';
  open: boolean;
  onClose: () => void;
}

interface EggRow {
  eggCollectionId: string;
  allocatedEggs: string;
}

export function AllocateStockModal({ product, mode, open, onClose }: AllocateStockModalProps) {
  const qc = useQueryClient();
  const toast = useToast();
  const todayIso = new Date().toISOString().slice(0, 10);

  const [quantityUnits, setQuantityUnits] = useState('1');
  const [movementDate, setMovementDate] = useState(todayIso);
  const [sourceFlockId, setSourceFlockId] = useState('');
  const [eggRows, setEggRows] = useState<EggRow[]>([{ eggCollectionId: '', allocatedEggs: '' }]);
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(() => createClientIdempotencyKey('alloc'));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuantityUnits('1');
    setMovementDate(new Date().toISOString().slice(0, 10));
    setSourceFlockId('');
    setEggRows([{ eggCollectionId: '', allocatedEggs: String(product.baseUnitsPerSaleUnit) }]);
    setReason('');
    setNotes('');
    setConfirmed(false);
    setIdempotencyKey(createClientIdempotencyKey(mode === 'ALLOCATE_IN' ? 'alloc-in' : 'dealloc-out'));
    setError(null);
  }, [open, mode, product.baseUnitsPerSaleUnit]);

  const collectionsQuery = useQuery({
    queryKey: ['egg-collections', 'for-product-alloc'],
    queryFn: () => eggsService.listCollections({ page: 1, pageSize: 50 }),
    enabled: open && product.category === 'EGGS' && mode === 'ALLOCATE_IN',
  });

  const flocksQuery = useQuery({
    queryKey: ['flocks', 'active-for-product-alloc'],
    queryFn: () => flocksService.list({ status: 'ACTIVE', pageSize: 100 }),
    enabled: open && product.category === 'POULTRY' && mode === 'ALLOCATE_IN',
  });

  const collections = collectionsQuery.data?.items ?? [];
  const flocks = flocksQuery.data?.items ?? [];

  const qtyNum = Number(quantityUnits) || 0;
  const requiredEggs = product.category === 'EGGS' ? qtyNum * product.baseUnitsPerSaleUnit : 0;
  const enteredEggs = eggRows.reduce((sum, r) => sum + (Number(r.allocatedEggs) || 0), 0);

  const mutation = useMutation({
    mutationFn: (input: Parameters<typeof productsService.allocate>[1]) => productsService.allocate(product.id, input),
    onSuccess: async (res) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['products'] }),
        qc.invalidateQueries({ queryKey: ['products-summary'] }),
        qc.invalidateQueries({ queryKey: ['product', product.id] }),
        qc.invalidateQueries({ queryKey: ['product-movements', product.id] }),
      ]);
      toast.show(
        mode === 'ALLOCATE_IN'
          ? `Allocated +${res.movement.quantityDeltaUnits} unit(s). New balance: ${formatNumber(res.movement.balanceAfterUnits)}`
          : `Deallocated ${Math.abs(res.movement.quantityDeltaUnits)} unit(s). New balance: ${formatNumber(res.movement.balanceAfterUnits)}`,
      );
      onClose();
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : 'Stock operation failed.');
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (mode === 'DEALLOCATE_OUT' && qtyNum > product.availableUnits) {
      setError(`Cannot deallocate ${qtyNum} unit(s): only ${product.availableUnits} unit(s) available.`);
      return;
    }

    if (mode === 'DEALLOCATE_OUT' && !confirmed) {
      setError('Confirm this deallocation before submitting.');
      return;
    }

    const eggCollectionAllocations =
      product.category === 'EGGS' && mode === 'ALLOCATE_IN'
        ? eggRows
            .filter((r) => r.eggCollectionId && Number(r.allocatedEggs) > 0)
            .map((r) => ({
              eggCollectionId: Number(r.eggCollectionId),
              allocatedEggs: Number(r.allocatedEggs),
            }))
        : undefined;

    if (product.category === 'EGGS' && mode === 'ALLOCATE_IN') {
      if (!eggCollectionAllocations || eggCollectionAllocations.length === 0) {
        setError('Select at least one recorded egg collection and enter allocated egg pieces.');
        return;
      }
      if (enteredEggs !== requiredEggs) {
        setError(
          `Allocated egg pieces (${formatNumber(enteredEggs)}) must equal ${formatNumber(qtyNum)} × ${formatNumber(product.baseUnitsPerSaleUnit)} (${formatNumber(requiredEggs)} eggs).`,
        );
        return;
      }
      for (const row of eggCollectionAllocations) {
        const col = collections.find((c) => c.id === row.eggCollectionId);
        if (col) {
          const eligible = col.normalEggs + col.smallEggs;
          if (row.allocatedEggs > eligible) {
            setError(
              `Collection #${col.id} only has ${formatNumber(eligible)} total eligible eggs (normal + small).`,
            );
            return;
          }
        }
      }
    }

    const parsed = allocateProductStockSchema.safeParse({
      movementType: mode,
      quantityUnits: qtyNum,
      movementDate,
      sourceFlockId: sourceFlockId ? Number(sourceFlockId) : null,
      eggCollectionAllocations,
      idempotencyKey,
      reason,
      notes: notes.trim() || null,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the stock form fields.');
      return;
    }

    mutation.mutate(parsed.data);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={mode === 'ALLOCATE_IN' ? `Allocate stock — ${product.sku}` : `Deallocate stock — ${product.sku}`}
      description={
        mode === 'ALLOCATE_IN'
          ? `Current balance: ${formatNumber(product.availableUnits)} ${product.saleUnitLabel}(s). Creates an immutable ALLOCATE_IN movement.`
          : `Current balance: ${formatNumber(product.availableUnits)} ${product.saleUnitLabel}(s). Creates an immutable DEALLOCATE_OUT movement.`
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="allocate-stock-form" disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving...' : mode === 'ALLOCATE_IN' ? 'Allocate stock' : 'Confirm deallocation'}
          </Button>
        </>
      }
    >
      <form id="allocate-stock-form" onSubmit={handleSubmit} className="flex flex-col gap-md" noValidate>
        {product.category === 'EGGS' ? (
          <p className="rounded-control border border-border bg-surface-subtle px-md py-sm text-body-sm text-ink">
            Packaging: <span className="font-semibold tabular-nums">{formatNumber(product.baseUnitsPerSaleUnit)}</span> eggs per {product.saleUnitLabel}
          </p>
        ) : null}
        {error ? (
          <div className="rounded-control border border-brick bg-brick/5 px-md py-sm text-body-md text-brick-text" role="alert">
            {error}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <TextField
            label={`Quantity (${product.saleUnitLabel}s)`}
            type="number"
            min={1}
            value={quantityUnits}
            onChange={(e) => setQuantityUnits(e.target.value)}
            required
          />
          <TextField
            label="Movement date"
            type="date"
            value={movementDate}
            onChange={(e) => setMovementDate(e.target.value)}
            required
          />
        </div>

        {product.category === 'EGGS' && mode === 'ALLOCATE_IN' ? (
          <div className="flex flex-col gap-sm rounded-control border border-border bg-surface-subtle p-md">
            <div className="flex flex-wrap items-center justify-between gap-sm">
              <div>
                <p className="text-label-md font-semibold text-ink">Source egg collections</p>
                <p className="text-body-sm text-ink-muted">
                  Required: <strong>{formatNumber(requiredEggs)}</strong> eggs ({formatNumber(qtyNum)} ×{' '}
                  {formatNumber(product.baseUnitsPerSaleUnit)}). Entered:{' '}
                  <strong className={enteredEggs === requiredEggs ? 'text-field' : 'text-brick-text'}>
                    {formatNumber(enteredEggs)}
                  </strong>{' '}
                  eggs.
                </p>
              </div>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setEggRows((prev) => [...prev, { eggCollectionId: '', allocatedEggs: '' }])}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add source
              </Button>
            </div>

            {eggRows.map((row, idx) => (
              <div key={idx} className="grid grid-cols-1 gap-sm sm:grid-cols-[1fr_130px_auto] sm:items-end">
                <SelectField
                  label={`Collection ${idx + 1}`}
                  value={row.eggCollectionId}
                  onChange={(e) =>
                    setEggRows((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, eggCollectionId: e.target.value } : r)),
                    )
                  }
                  options={[
                    {
                      value: '',
                      label: collectionsQuery.isLoading ? 'Loading egg collections...' : 'Select egg collection',
                    },
                    ...collections.map((c) => ({
                      value: String(c.id),
                      label: `#${c.id} · ${formatDate(c.collectionDate)} · ${c.flockReference} (${formatNumber(c.normalEggs + c.smallEggs)} eligible eggs)`,
                    })),
                  ]}
                />
                <TextField
                  label="Eggs"
                  type="number"
                  min={1}
                  value={row.allocatedEggs}
                  onChange={(e) =>
                    setEggRows((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, allocatedEggs: e.target.value } : r)),
                    )
                  }
                  placeholder="Pieces"
                />
                {eggRows.length > 1 ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setEggRows((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label={`Remove collection ${idx + 1}`}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                ) : null}
              </div>
            ))}

            <p className="text-label-sm text-ink-muted">
              Total eligible eggs = normal + small eggs. Remaining unallocated capacity and active EGG withdrawal restrictions are enforced atomically on submit.
            </p>
          </div>
        ) : null}

        {product.category === 'POULTRY' && mode === 'ALLOCATE_IN' ? (
          <SelectField
            label="Source flock (optional)"
            value={sourceFlockId}
            onChange={(e) => setSourceFlockId(e.target.value)}
            options={[
              {
                value: '',
                label: flocksQuery.isLoading ? 'Loading active flocks...' : 'No flock linked (optional)',
              },
              ...flocks.map((f) => ({
                value: String(f.id),
                label: `${f.reference} — ${f.name} (${formatNumber(f.currentPopulation)} birds)`,
              })),
            ]}
          />
        ) : null}

        <TextField
          label="Reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={mode === 'ALLOCATE_IN' ? 'e.g. Morning grading allocation' : 'e.g. Returned to farm store'}
          required
        />

        <TextField
          label="Notes (optional)"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Optional audit notes"
        />

        {mode === 'DEALLOCATE_OUT' ? (
          <label className="flex items-start gap-sm rounded-control border border-border bg-surface-subtle p-md text-body-md text-ink">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-border-strong text-pine"
            />
            <span>
              I confirm removing <strong>{formatNumber(qtyNum)}</strong> {product.saleUnitLabel}(s) from saleable stock.
            </span>
          </label>
        ) : null}
      </form>
    </Modal>
  );
}
