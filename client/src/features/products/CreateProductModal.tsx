import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createProductSchema,
  PRODUCT_BASE_UNIT_TYPES,
  PRODUCT_CATEGORIES,
  type ProductBaseUnitType,
  type ProductCategory,
  type ProductItem,
} from '@ziwani/shared';
import { useState, type FormEvent } from 'react';
import { Button, Modal, SelectField, TextField, useToast } from '../../components';
import { ApiError } from '../../lib/api';
import { eggsService } from '../../services/eggs';
import { productsService } from '../../services/products';
import {
  normalizeAllCapsProductName,
  parseKshToMinor,
  PRODUCT_BASE_UNIT_LABEL,
  PRODUCT_CATEGORY_LABEL,
} from './productLabels';

interface CreateProductModalProps {
  open: boolean;
  onClose: () => void;
  onCreated?: (product: ProductItem) => void;
}

export function CreateProductModal({ open, onClose, onCreated }: CreateProductModalProps) {
  const qc = useQueryClient();
  const toast = useToast();

  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ProductCategory>('EGGS');
  const [saleUnitLabel, setSaleUnitLabel] = useState('');
  const [eggPackagingUnitId, setEggPackagingUnitId] = useState('');
  const [baseUnitType, setBaseUnitType] = useState<ProductBaseUnitType>('EGG_PIECES');
  const [baseUnitsPerSaleUnit, setBaseUnitsPerSaleUnit] = useState('1');
  const [priceKsh, setPriceKsh] = useState('');
  const [lowStockThreshold, setLowStockThreshold] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [isCustomerVisible, setIsCustomerVisible] = useState(false);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);

  const packagingQuery = useQuery({
    queryKey: ['egg-packaging'],
    queryFn: eggsService.listPackaging,
    enabled: open && category === 'EGGS',
  });
  const activePackaging = (packagingQuery.data ?? []).filter((u) => u.isActive);

  function resetForm() {
    setName('');
    setSku('');
    setDescription('');
    setCategory('EGGS');
    setSaleUnitLabel('');
    setEggPackagingUnitId('');
    setBaseUnitType('EGG_PIECES');
    setBaseUnitsPerSaleUnit('1');
    setPriceKsh('');
    setLowStockThreshold('');
    setImageUrl('');
    setIsActive(true);
    setIsCustomerVisible(false);
    setErrors({});
    setServerError(null);
  }

  function handleCategoryChange(next: ProductCategory) {
    setCategory(next);
    if (next === 'EGGS') {
      setBaseUnitType('EGG_PIECES');
    } else {
      setEggPackagingUnitId('');
      if (next === 'POULTRY' && baseUnitType === 'EGG_PIECES') {
        setBaseUnitType('BIRDS');
      } else if (baseUnitType === 'EGG_PIECES') {
        setBaseUnitType('UNITS');
      }
      setBaseUnitsPerSaleUnit('1');
    }
  }

  function handlePackagingChange(pkgIdStr: string) {
    setEggPackagingUnitId(pkgIdStr);
    const found = activePackaging.find((u) => String(u.id) === pkgIdStr);
    if (found) {
      setBaseUnitsPerSaleUnit(String(found.eggsPerUnit));
      if (!saleUnitLabel.trim()) setSaleUnitLabel(found.name);
    }
  }

  const mutation = useMutation({
    mutationFn: productsService.create,
    onSuccess: async (created) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['products'] }),
        qc.invalidateQueries({ queryKey: ['products-summary'] }),
      ]);
      toast.show(`Product ${created.sku} created`);
      resetForm();
      onClose();
      onCreated?.(created);
    },
    onError: (err) => {
      setServerError(err instanceof ApiError ? err.message : 'Could not create product.');
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrors({});
    setServerError(null);

    const priceMinor = parseKshToMinor(priceKsh);
    if (priceMinor === null || priceMinor <= 0) {
      setErrors({ unitPriceMinor: 'Enter a valid selling price in KSh greater than zero (e.g. 450 or 450.50).' });
      return;
    }

    const parsed = createProductSchema.safeParse({
      sku,
      name: normalizeAllCapsProductName(name),
      category,
      description: description.trim() || null,
      imageUrl: imageUrl.trim() || null,
      saleUnitLabel,
      eggPackagingUnitId: category === 'EGGS' && eggPackagingUnitId ? Number(eggPackagingUnitId) : null,
      baseUnitType,
      baseUnitsPerSaleUnit: Number(baseUnitsPerSaleUnit),
      unitPriceMinor: priceMinor,
      lowStockThresholdUnits: lowStockThreshold.trim() === '' ? null : Number(lowStockThreshold),
      isActive,
      isCustomerVisible,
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

  const unitOptions = PRODUCT_BASE_UNIT_TYPES.filter((u) => {
    if (category === 'EGGS') return u === 'EGG_PIECES';
    if (category === 'POULTRY') return u !== 'EGG_PIECES';
    return true;
  }).map((u) => ({ value: u, label: PRODUCT_BASE_UNIT_LABEL[u] }));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create product"
      description="Register a farm product for internal stock allocation and optional customer catalogue publishing."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="create-product-form" disabled={mutation.isPending}>
            {mutation.isPending ? 'Creating...' : 'Create product'}
          </Button>
        </>
      }
    >
      <form id="create-product-form" onSubmit={handleSubmit} className="flex flex-col gap-md" noValidate>
        {serverError ? (
          <div className="rounded-control border border-brick bg-brick/5 px-md py-sm text-body-md text-brick-text" role="alert">
            {serverError}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <TextField
            label="Product name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={errors.name}
            placeholder="e.g. Farm Fresh Eggs Tray"
            required
          />
          <TextField
            label="SKU"
            value={sku}
            onChange={(e) => setSku(e.target.value.toUpperCase())}
            error={errors.sku}
            placeholder="e.g. EGG-TRAY-30"
            hint="Letters, numbers, hyphens, or underscores."
            required
          />
        </div>

        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <SelectField
            label="Category"
            value={category}
            onChange={(e) => handleCategoryChange(e.target.value as ProductCategory)}
            error={errors.category}
            options={PRODUCT_CATEGORIES.map((c) => ({ value: c, label: PRODUCT_CATEGORY_LABEL[c] }))}
          />
          <SelectField
            label="Base unit type"
            value={baseUnitType}
            onChange={(e) => setBaseUnitType(e.target.value as ProductBaseUnitType)}
            error={errors.baseUnitType}
            options={unitOptions}
          />
        </div>

        {category === 'EGGS' ? (
          <SelectField
            label="Egg packaging unit"
            value={eggPackagingUnitId}
            onChange={(e) => handlePackagingChange(e.target.value)}
            error={errors.eggPackagingUnitId}
            options={[
              {
                value: '',
                label: packagingQuery.isLoading ? 'Loading packaging units...' : 'Select configured packaging unit (optional)',
              },
              ...activePackaging.map((u) => ({
                value: String(u.id),
                label: `${u.code} — ${u.name} (${u.eggsPerUnit} eggs)`,
              })),
            ]}
          />
        ) : null}

        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <TextField
            label="Sale unit label"
            value={saleUnitLabel}
            onChange={(e) => setSaleUnitLabel(e.target.value)}
            error={errors.saleUnitLabel}
            placeholder="e.g. Tray, Bird, 50 kg bag"
            required
          />
          <TextField
            label="Base units per sale unit"
            type="number"
            min={1}
            value={baseUnitsPerSaleUnit}
            onChange={(e) => setBaseUnitsPerSaleUnit(e.target.value)}
            error={errors.baseUnitsPerSaleUnit}
            readOnly={category === 'EGGS' && Boolean(eggPackagingUnitId)}
            hint={category === 'EGGS' && eggPackagingUnitId ? 'Synced from selected packaging unit.' : undefined}
            required
          />
        </div>

        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <TextField
            label="Selling price (KSh)"
            inputMode="decimal"
            value={priceKsh}
            onChange={(e) => setPriceKsh(e.target.value)}
            error={errors.unitPriceMinor}
            placeholder="e.g. 450 or 450.50"
            required
          />
          <TextField
            label="Low-stock threshold (sale units)"
            type="number"
            min={0}
            value={lowStockThreshold}
            onChange={(e) => setLowStockThreshold(e.target.value)}
            error={errors.lowStockThresholdUnits}
            placeholder="Optional"
          />
        </div>

        <TextField
          label="Description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          error={errors.description}
          placeholder="Optional product details"
        />

        <TextField
          label="Product image URL (HTTPS)"
          type="url"
          value={imageUrl}
          onChange={(e) => setImageUrl(e.target.value)}
          error={errors.imageUrl}
          placeholder="https://..."
          hint="Optional curated HTTPS image URL."
        />

        <div className="flex flex-col gap-sm rounded-control border border-border bg-surface-subtle p-md">
          <label className="flex items-start gap-sm text-body-md text-ink">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-border-strong text-pine"
            />
            <span>
              <strong className="font-semibold">Active internally</strong> — allows stock allocations and operational use.
            </span>
          </label>
          <label className="flex items-start gap-sm text-body-md text-ink">
            <input
              type="checkbox"
              checked={isCustomerVisible}
              onChange={(e) => setIsCustomerVisible(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-border-strong text-pine"
            />
            <span>
              <strong className="font-semibold">Customer visible</strong> — publishes to the customer catalogue when also active.
            </span>
          </label>
        </div>
      </form>
    </Modal>
  );
}
