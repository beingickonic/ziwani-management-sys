import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { updateProductSchema, type ProductItem } from '@ziwani/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { Button, Modal, SelectField, TextField, useToast } from '../../components';
import { ApiError } from '../../lib/api';
import { formatNumber } from '../../lib/format';
import { eggsService } from '../../services/eggs';
import { productsService } from '../../services/products';
import { minorToKshInput, normalizeAllCapsProductName, parseKshToMinor } from './productLabels';

interface EditProductModalProps {
  product: ProductItem | null;
  open: boolean;
  onClose: () => void;
}

export function EditProductModal({ product, open, onClose }: EditProductModalProps) {
  const qc = useQueryClient();
  const toast = useToast();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saleUnitLabel, setSaleUnitLabel] = useState('');
  const [priceKsh, setPriceKsh] = useState('');
  const [lowStockThreshold, setLowStockThreshold] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [eggPackagingUnitId, setEggPackagingUnitId] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);

  const packagingQuery = useQuery({
    queryKey: ['egg-packaging-units'],
    queryFn: eggsService.listPackaging,
    enabled: open && product?.category === 'EGGS',
  });
  const activePackaging = (packagingQuery.data ?? []).filter((u) => u.isActive);

  useEffect(() => {
    if (!product || !open) return;
    setName(product.name);
    setDescription(product.description ?? '');
    setSaleUnitLabel(product.saleUnitLabel);
    setPriceKsh(minorToKshInput(product.unitPriceMinor));
    setLowStockThreshold(product.lowStockThresholdUnits === null ? '' : String(product.lowStockThresholdUnits));
    setImageUrl(product.imageUrl ?? '');
    setEggPackagingUnitId(product.eggPackagingUnitId ? String(product.eggPackagingUnitId) : '');
    setErrors({});
    setServerError(null);
  }, [product, open]);

  const mutation = useMutation({
    mutationFn: (input: Parameters<typeof productsService.update>[1]) => productsService.update(product!.id, input),
    onSuccess: async (updated) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['products'] }),
        qc.invalidateQueries({ queryKey: ['products-summary'] }),
        qc.invalidateQueries({ queryKey: ['product', updated.id] }),
      ]);
      toast.show(`Updated ${updated.sku}`);
      onClose();
    },
    onError: (err) => {
      setServerError(err instanceof ApiError ? err.message : 'Could not update product.');
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!product) return;
    setErrors({});
    setServerError(null);

    const priceMinor = parseKshToMinor(priceKsh);
    if (priceMinor === null || priceMinor <= 0) {
      setErrors({ unitPriceMinor: 'Enter a valid selling price in KSh greater than zero.' });
      return;
    }

    const selectedPackagingId =
      product.category === 'EGGS' && eggPackagingUnitId ? Number(eggPackagingUnitId) : undefined;
    const packagingChanged =
      selectedPackagingId !== undefined && selectedPackagingId !== product.eggPackagingUnitId;

    const parsed = updateProductSchema.safeParse({
      name: normalizeAllCapsProductName(name),
      description: description.trim() || null,
      imageUrl: imageUrl.trim() || null,
      saleUnitLabel,
      ...(packagingChanged ? { eggPackagingUnitId: selectedPackagingId } : {}),
      unitPriceMinor: priceMinor,
      lowStockThresholdUnits: lowStockThreshold.trim() === '' ? null : Number(lowStockThreshold),
    });

    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!next[key]) next[key] = issue.message;
      }
      setErrors(next);
      return;
    }

    mutation.mutate(parsed.data);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={product ? `Edit ${product.sku}` : 'Edit product'}
      description="Stock balances cannot be edited here; use the stock ledger operations instead."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="edit-product-form" disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving...' : 'Save changes'}
          </Button>
        </>
      }
    >
      <form id="edit-product-form" onSubmit={handleSubmit} className="flex flex-col gap-md" noValidate>
        {serverError ? (
          <div className="rounded-control border border-brick bg-brick/5 px-md py-sm text-body-md text-brick-text" role="alert">
            {serverError}
          </div>
        ) : null}

        <TextField label="Product name" value={name} onChange={(e) => setName(e.target.value)} error={errors.name} required />
        {product?.category === 'EGGS' ? (
          <div className="flex flex-col gap-xs">
            <SelectField
              label="Egg packaging unit"
              value={eggPackagingUnitId}
              onChange={(e) => setEggPackagingUnitId(e.target.value)}
              error={errors.eggPackagingUnitId}
              options={[
                {
                  value: '',
                  label: packagingQuery.isLoading ? 'Loading packaging units...' : 'Select packaging unit',
                },
                ...activePackaging.map((u) => ({
                  value: String(u.id),
                  label: `${u.code} — ${u.name} (${formatNumber(u.eggsPerUnit)} eggs)`,
                })),
              ]}
            />
            <p className="text-body-sm text-ink-muted">
              Current: {formatNumber(product.baseUnitsPerSaleUnit)} eggs per {product.saleUnitLabel}. Can only be changed when stock is 0 and no movements, reservations, or orders exist.
            </p>
          </div>
        ) : null}
        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <TextField
            label="Sale unit label"
            value={saleUnitLabel}
            onChange={(e) => setSaleUnitLabel(e.target.value)}
            error={errors.saleUnitLabel}
            required
          />
          <TextField
            label="Selling price (KSh)"
            inputMode="decimal"
            value={priceKsh}
            onChange={(e) => setPriceKsh(e.target.value)}
            error={errors.unitPriceMinor}
            required
          />
        </div>
        <TextField
          label="Low-stock threshold (sale units)"
          type="number"
          min={0}
          value={lowStockThreshold}
          onChange={(e) => setLowStockThreshold(e.target.value)}
          error={errors.lowStockThresholdUnits}
          placeholder="Optional"
        />
        <TextField
          label="Description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          error={errors.description}
        />
        <TextField
          label="Product image URL (HTTPS)"
          type="url"
          value={imageUrl}
          onChange={(e) => setImageUrl(e.target.value)}
          error={errors.imageUrl}
          placeholder="https://..."
        />
      </form>
    </Modal>
  );
}
