import { zodResolver } from '@hookform/resolvers/zod';
import {
  createEggPackagingSchema,
  type CreateEggPackagingInput,
  type EggPackagingUnitItem,
} from '@ziwani/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Button, Modal, StatusDot, TextField, useToast } from '../../components';
import { ApiError } from '../../lib/api';
import { formatNumber } from '../../lib/format';
import { eggsService } from '../../services/eggs';

export function PackagingConfigModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);

  const unitsQuery = useQuery({
    queryKey: ['egg-packaging'],
    queryFn: eggsService.listPackaging,
    enabled: open,
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<z.input<typeof createEggPackagingSchema>, unknown, CreateEggPackagingInput>({
    resolver: zodResolver(createEggPackagingSchema),
    defaultValues: { code: '', name: '', eggsPerUnit: '' as unknown as number, isDefault: false },
  });

  const create = useMutation({
    mutationFn: eggsService.createPackaging,
    onSuccess: (u) => {
      toast.show(`Packaging unit ${u.code} added (${u.eggsPerUnit} eggs)`);
      void queryClient.invalidateQueries({ queryKey: ['egg-packaging'] });
      reset({ code: '', name: '', eggsPerUnit: '' as unknown as number, isDefault: false });
      setFormError(null);
    },
    onError: (err) => setFormError(err instanceof ApiError ? err.message : 'Could not add packaging unit.'),
  });

  const toggle = useMutation({
    mutationFn: ({ id, data }: { id: number; data: { isActive?: boolean; isDefault?: boolean } }) =>
      eggsService.updatePackaging(id, data),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['egg-packaging'] });
    },
    onError: (err) => toast.show(err instanceof ApiError ? err.message : 'Could not update unit.', 'error'),
  });

  const units = unitsQuery.data ?? [];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Egg packaging units"
      description="Configure packaging conversions for display. All egg records are stored internally as individual eggs."
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="flex flex-col gap-lg">
        {units.length === 0 ? (
          <p className="text-body-md text-ink-muted">No packaging units configured yet.</p>
        ) : (
          <ul className="divide-y divide-border rounded-control border border-border">
            {units.map((u: EggPackagingUnitItem) => (
              <li key={u.id} className="flex flex-wrap items-center justify-between gap-sm px-md py-sm">
                <div>
                  <p className="text-body-medium text-ink">
                    {u.code} — {u.name} ({formatNumber(u.eggsPerUnit)} eggs)
                  </p>
                  <div className="mt-xs flex items-center gap-md">
                    <StatusDot tone={u.isActive ? 'green' : 'grey'} label={u.isActive ? 'Active' : 'Inactive'} />
                    {u.isDefault ? <span className="text-label-sm text-pine">Default display</span> : null}
                  </div>
                </div>
                <div className="flex gap-sm">
                  {!u.isDefault && u.isActive ? (
                    <Button
                      variant="secondary"
                      disabled={toggle.isPending}
                      onClick={() => toggle.mutate({ id: u.id, data: { isDefault: true } })}
                    >
                      Set default
                    </Button>
                  ) : null}
                  <Button
                    variant="secondary"
                    disabled={toggle.isPending}
                    onClick={() => toggle.mutate({ id: u.id, data: { isActive: !u.isActive } })}
                  >
                    {u.isActive ? 'Disable' : 'Enable'}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}

        <form
          noValidate
          onSubmit={handleSubmit((v) => {
            if (create.isPending) return;
            setFormError(null);
            create.mutate(v);
          })}
          className="grid grid-cols-1 gap-md border-t border-border pt-md sm:grid-cols-3"
        >
          <TextField label="Unit code" placeholder="e.g. TRAY" error={errors.code?.message} {...register('code')} />
          <TextField label="Unit name" placeholder="e.g. Full tray" error={errors.name?.message} {...register('name')} />
          <TextField
            label="Eggs per unit"
            inputMode="numeric"
            placeholder="e.g. 30"
            error={errors.eggsPerUnit?.message}
            {...register('eggsPerUnit')}
          />
          <div className="flex items-center justify-between sm:col-span-3">
            <label className="flex items-center gap-sm text-body-md text-ink">
              <input type="checkbox" className="h-4 w-4 accent-pine" {...register('isDefault')} />
              <span>Use as default display unit</span>
            </label>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? 'Adding' : 'Add unit'}
            </Button>
          </div>
          {formError ? (
            <p role="alert" className="text-body-md text-brick-text sm:col-span-3">
              {formError}
            </p>
          ) : null}
        </form>
      </div>
    </Modal>
  );
}
