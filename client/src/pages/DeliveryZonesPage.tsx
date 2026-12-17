import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createDeliveryZoneSchema,
  formatKsh,
  updateDeliveryZoneSchema,
  type DeliveryMode,
  type DeliveryZoneItem,
} from '@ziwani/shared';
import { Plus } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  Button,
  EmptyState,
  Modal,
  PageHeader,
  Panel,
  SelectField,
  StatusDot,
  TextField,
  useToast,
} from '../components';
import { useAuth } from '../features/auth/AuthContext';
import { minorToKshInput, parseKshToMinor } from '../features/products/productLabels';
import { ApiError } from '../lib/api';
import { ordersService } from '../services/orders';

const MODE_LABEL: Record<DeliveryMode, string> = {
  BODA: 'Boda to door',
  PARCEL: 'Parcel to stage',
};

function ZoneFormModal({
  open,
  zone,
  onClose,
}: {
  open: boolean;
  zone: DeliveryZoneItem | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();

  const [name, setName] = useState('');
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>('BODA');
  const [description, setDescription] = useState('');
  const [feeKsh, setFeeKsh] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (zone) {
      setName(zone.name);
      setDeliveryMode(zone.deliveryMode ?? 'BODA');
      setDescription(zone.description ?? '');
      setFeeKsh(zone.feeMinor === null ? '' : minorToKshInput(zone.feeMinor));
      setIsActive(zone.isActive);
    } else {
      setName('');
      setDeliveryMode('BODA');
      setDescription('');
      setFeeKsh('');
      setIsActive(true);
    }
    setErrors({});
    setServerError(null);
  }, [open, zone]);

  const mutation = useMutation({
    mutationFn: async () => {
      const trimmedFee = feeKsh.trim();
      let feeMinor: number | null = null;
      if (trimmedFee !== '') {
        const parsedFee = parseKshToMinor(trimmedFee);
        if (parsedFee === null || parsedFee < 0) {
          throw new Error('FEE_INVALID');
        }
        feeMinor = parsedFee;
      }

      if (isActive && feeMinor === null) {
        throw new Error('FEE_REQUIRED_FOR_ACTIVE');
      }

      if (zone) {
        const parsed = updateDeliveryZoneSchema.safeParse({
          name: name.trim(),
          deliveryMode,
          description: description.trim() || null,
          feeMinor,
          isActive,
        });
        if (!parsed.success) {
          const next: Record<string, string> = {};
          for (const issue of parsed.error.issues) {
            const key = String(issue.path[0] ?? 'form');
            if (!next[key]) next[key] = issue.message;
          }
          setErrors(next);
          throw new Error('VALIDATION');
        }
        return ordersService.updateDeliveryZone(zone.id, parsed.data);
      }

      const parsed = createDeliveryZoneSchema.safeParse({
        name: name.trim(),
        deliveryMode,
        description: description.trim() || null,
        feeMinor,
        isActive,
      });
      if (!parsed.success) {
        const next: Record<string, string> = {};
        for (const issue of parsed.error.issues) {
          const key = String(issue.path[0] ?? 'form');
          if (!next[key]) next[key] = issue.message;
        }
        setErrors(next);
        throw new Error('VALIDATION');
      }
      return ordersService.createDeliveryZone(parsed.data);
    },
    onSuccess: async (saved) => {
      await qc.invalidateQueries({ queryKey: ['delivery-zones'] });
      toast.show(zone ? `Updated ${saved.name}` : `Added ${saved.name}`);
      onClose();
    },
    onError: (err) => {
      if (err instanceof Error && err.message === 'VALIDATION') return;
      if (err instanceof Error && err.message === 'FEE_INVALID') {
        setErrors({ feeMinor: 'Enter a valid fee in KSh (0 or more).' });
        return;
      }
      if (err instanceof Error && err.message === 'FEE_REQUIRED_FOR_ACTIVE') {
        setErrors({ feeMinor: 'Set a delivery fee before activating this zone.' });
        return;
      }
      setServerError(err instanceof ApiError ? err.message : 'Could not save delivery zone.');
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrors({});
    setServerError(null);
    mutation.mutate();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={zone ? `Edit ${zone.name}` : 'Add delivery zone'}
    >
      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-md">
        <TextField
          label="Zone name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={errors.name}
          placeholder="e.g. Meru Town and environs"
        />

        <SelectField
          label="Delivery mode"
          value={deliveryMode}
          onChange={(e) => setDeliveryMode(e.target.value as DeliveryMode)}
          options={[
            { value: 'BODA', label: 'Boda to door' },
            { value: 'PARCEL', label: 'Parcel to stage' },
          ]}
        />

        <div className="flex flex-col gap-xs">
          <label htmlFor="zone-description" className="text-label-md font-medium text-ink">
            Description and transport note
          </label>
          <textarea
            id="zone-description"
            rows={3}
            maxLength={300}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Shown at checkout (e.g. who the customer pays and collection stage)."
            className="w-full rounded-control border border-border bg-white p-3 text-body-md text-ink placeholder:text-ink-subtle focus:border-pine focus:outline-none focus:ring-2 focus:ring-pine/20"
          />
          {errors.description ? <p className="text-body-sm text-brick-text">{errors.description}</p> : null}
        </div>

        <TextField
          label="Fee (KSh)"
          type="text"
          inputMode="decimal"
          value={feeKsh}
          onChange={(e) => setFeeKsh(e.target.value)}
          error={errors.feeMinor}
          placeholder="e.g. 150 (0 for free, blank if not set)"
        />

        <label className="flex min-h-[44px] items-center gap-sm text-body-md text-ink">
          <input
            type="checkbox"
            checked={isActive}
            onChange={(e) => setIsActive(e.target.checked)}
            className="h-4 w-4 rounded border-border-strong text-pine focus:ring-pine"
          />
          <span>Active (visible at checkout when a fee is set)</span>
        </label>

        {serverError ? (
          <p role="alert" className="rounded-control border border-brick bg-brick-tint px-md py-sm text-body-sm text-brick-text">
            {serverError}
          </p>
        ) : null}

        <div className="flex justify-end gap-sm pt-sm">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving...' : zone ? 'Save changes' : 'Add zone'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function DeliveryZonesPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const canManage = user?.role === 'ADMIN' || user?.role === 'MANAGER';

  const [modalOpen, setModalOpen] = useState(false);
  const [editingZone, setEditingZone] = useState<DeliveryZoneItem | null>(null);

  const zonesQuery = useQuery({
    queryKey: ['delivery-zones'],
    queryFn: ordersService.listDeliveryZones,
  });

  const toggleActive = useMutation({
    mutationFn: (z: DeliveryZoneItem) => ordersService.updateDeliveryZone(z.id, { isActive: !z.isActive }),
    onSuccess: async (updated) => {
      await qc.invalidateQueries({ queryKey: ['delivery-zones'] });
      toast.show(`${updated.name} ${updated.isActive ? 'activated' : 'deactivated'}`);
    },
    onError: (err) => {
      toast.show(err instanceof ApiError ? err.message : 'Could not update delivery zone.');
    },
  });

  const zones = zonesQuery.data ?? [];

  return (
    <div className="flex flex-col gap-lg">
      <PageHeader
        description="Manage delivery areas, delivery modes, checkout wording, and transport fees."
        actions={
          canManage ? (
            <Button
              onClick={() => {
                setEditingZone(null);
                setModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add zone
            </Button>
          ) : undefined
        }
      />

      {zonesQuery.isLoading ? (
        <Panel className="p-xl">
          <p className="text-center text-body-md text-ink-muted" role="status">
            Loading delivery zones...
          </p>
        </Panel>
      ) : zonesQuery.isError ? (
        <Panel className="p-xl">
          <EmptyState
            title="Could not load delivery zones"
            description="Check your connection and try again."
            action={
              <Button variant="secondary" onClick={() => void zonesQuery.refetch()}>
                Retry
              </Button>
            }
          />
        </Panel>
      ) : zones.length === 0 ? (
        <Panel className="p-xl">
          <EmptyState
            title="No delivery zones yet."
            description="No delivery zones yet. Add the areas the farm delivers to and the fee for each."
            action={
              canManage ? (
                <Button
                  onClick={() => {
                    setEditingZone(null);
                    setModalOpen(true);
                  }}
                >
                  Add zone
                </Button>
              ) : undefined
            }
          />
        </Panel>
      ) : (
        <Panel className="overflow-hidden">
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-body-sm">
              <thead>
                <tr className="border-b border-border bg-surface-subtle text-label-sm text-ink-muted">
                  <th className="px-md py-sm font-semibold">Zone</th>
                  <th className="px-md py-sm font-semibold">Mode</th>
                  <th className="px-md py-sm font-semibold">Description</th>
                  <th className="px-md py-sm font-semibold">Fee</th>
                  <th className="px-md py-sm font-semibold">Status</th>
                  {canManage ? <th className="px-md py-sm text-right font-semibold">Actions</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {zones.map((z) => {
                  const mode = z.deliveryMode ?? 'BODA';
                  return (
                    <tr key={z.id} className="hover:bg-surface-subtle/50">
                      <td className="px-md py-md font-semibold text-ink">{z.name}</td>
                      <td className="px-md py-md text-ink">{MODE_LABEL[mode]}</td>
                      <td className="max-w-md px-md py-md text-ink-muted">{z.description || '—'}</td>
                      <td className="px-md py-md tabular-nums">
                        {z.feeMinor === null ? (
                          <StatusDot tone="amber" label="Fee not set" />
                        ) : z.feeMinor === 0 ? (
                          <span className="font-medium text-ink">Free</span>
                        ) : (
                          <span className="font-medium text-ink">{formatKsh(z.feeMinor)}</span>
                        )}
                      </td>
                      <td className="px-md py-md">
                        <StatusDot
                          tone={z.isActive ? 'green' : 'grey'}
                          label={z.isActive ? 'Active' : 'Inactive'}
                        />
                      </td>
                      {canManage ? (
                        <td className="px-md py-md text-right">
                          <div className="inline-flex items-center gap-xs">
                            <Button
                              variant="secondary"
                              onClick={() => {
                                setEditingZone(z);
                                setModalOpen(true);
                              }}
                            >
                              Edit
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={toggleActive.isPending || (!z.isActive && z.feeMinor === null)}
                              onClick={() => toggleActive.mutate(z)}
                            >
                              {z.isActive ? 'Deactivate' : 'Reactivate'}
                            </Button>
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <ul className="divide-y divide-border md:hidden">
            {zones.map((z) => {
              const mode = z.deliveryMode ?? 'BODA';
              return (
                <li key={z.id} className="flex flex-col gap-sm p-md">
                  <div className="flex items-start justify-between gap-sm">
                    <div>
                      <p className="font-semibold text-ink">{z.name}</p>
                      <p className="text-label-sm text-ink-muted">{MODE_LABEL[mode]}</p>
                    </div>
                    <StatusDot
                      tone={z.isActive ? 'green' : 'grey'}
                      label={z.isActive ? 'Active' : 'Inactive'}
                    />
                  </div>
                  {z.description ? <p className="text-body-sm text-ink-muted">{z.description}</p> : null}
                  <div className="flex items-center justify-between gap-sm">
                    <div>
                      {z.feeMinor === null ? (
                        <StatusDot tone="amber" label="Fee not set" />
                      ) : z.feeMinor === 0 ? (
                        <span className="text-body-md font-semibold text-ink">Free</span>
                      ) : (
                        <span className="text-body-md font-semibold tabular-nums text-ink">
                          {formatKsh(z.feeMinor)}
                        </span>
                      )}
                    </div>
                    {canManage ? (
                      <div className="flex gap-xs">
                        <Button
                          variant="secondary"
                          onClick={() => {
                            setEditingZone(z);
                            setModalOpen(true);
                          }}
                        >
                          Edit
                        </Button>
                        <Button
                          variant="secondary"
                          disabled={toggleActive.isPending || (!z.isActive && z.feeMinor === null)}
                          onClick={() => toggleActive.mutate(z)}
                        >
                          {z.isActive ? 'Deactivate' : 'Reactivate'}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}

      {canManage ? (
        <ZoneFormModal
          open={modalOpen}
          zone={editingZone}
          onClose={() => {
            setModalOpen(false);
            setEditingZone(null);
          }}
        />
      ) : null}
    </div>
  );
}
