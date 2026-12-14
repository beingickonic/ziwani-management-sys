import { zodResolver } from '@hookform/resolvers/zod';
import { createEggCollectionSchema, type CreateEggCollectionInput } from '@ziwani/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Button, Modal, SelectField, TextField, useToast } from '../../components';
import { ApiError } from '../../lib/api';
import { formatNumber } from '../../lib/format';
import { eggsService } from '../../services/eggs';
import { flocksService } from '../../services/flocks';

const FORM_ID = 'record-eggs-form';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function RecordEggsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);

  const flocksQuery = useQuery({
    queryKey: ['flocks-active-for-eggs'],
    queryFn: () => flocksService.list({ status: 'ACTIVE', pageSize: 100 }),
    enabled: open,
  });

  const activeFlocks = flocksQuery.data?.items ?? [];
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
      label: `${f.reference} — ${f.name} (${f.houseCode}, ${formatNumber(f.currentPopulation)} birds)`,
    })),
  ];

  const {
    register,
    handleSubmit,
    watch,
    reset,
    formState: { errors },
  } = useForm<z.input<typeof createEggCollectionSchema>, unknown, CreateEggCollectionInput>({
    resolver: zodResolver(createEggCollectionSchema),
    defaultValues: {
      collectionDate: todayIso(),
      flockId: '' as unknown as number,
      normalEggs: 0,
      smallEggs: 0,
      crackedEggs: 0,
      damagedEggs: 0,
      notes: '',
    },
  });

  const watched = watch(['normalEggs', 'smallEggs', 'crackedEggs', 'damagedEggs']);
  const totalPreview = watched.reduce<number>(
    (sum, v) => sum + (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0),
    0,
  );

  const create = useMutation({
    mutationFn: eggsService.createCollection,
    onSuccess: (c) => {
      toast.show(`Recorded ${formatNumber(c.totalEggs)} eggs for ${c.flockReference}`);
      void queryClient.invalidateQueries({ queryKey: ['egg-collections'] });
      void queryClient.invalidateQueries({ queryKey: ['egg-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] });
      reset({
        collectionDate: todayIso(),
        flockId: '' as unknown as number,
        normalEggs: 0,
        smallEggs: 0,
        crackedEggs: 0,
        damagedEggs: 0,
        notes: '',
      });
      setFormError(null);
      onClose();
    },
    onError: (err) => setFormError(err instanceof ApiError ? err.message : 'Could not record egg collection.'),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record daily egg collection"
      description="Enter individual egg counts by grade. One daily collection record is allowed per flock per date."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={FORM_ID} disabled={create.isPending || activeFlocks.length === 0}>
            {create.isPending ? 'Saving' : 'Save collection'}
          </Button>
        </>
      }
    >
      <form
        id={FORM_ID}
        noValidate
        onSubmit={handleSubmit((v) => {
          if (create.isPending) return;
          setFormError(null);
          create.mutate(v);
        })}
        className="grid grid-cols-1 gap-lg sm:grid-cols-2"
      >
        <TextField
          label="Collection date"
          type="date"
          error={errors.collectionDate?.message}
          {...register('collectionDate')}
        />
        <SelectField
          label="Active flock"
          options={flockOptions}
          error={errors.flockId?.message}
          {...register('flockId')}
        />
        <TextField
          label="Normal eggs"
          inputMode="numeric"
          error={errors.normalEggs?.message}
          {...register('normalEggs')}
        />
        <TextField
          label="Small eggs"
          inputMode="numeric"
          error={errors.smallEggs?.message}
          {...register('smallEggs')}
        />
        <TextField
          label="Cracked eggs"
          inputMode="numeric"
          error={errors.crackedEggs?.message}
          {...register('crackedEggs')}
        />
        <TextField
          label="Damaged eggs"
          inputMode="numeric"
          error={errors.damagedEggs?.message}
          {...register('damagedEggs')}
        />
        <div className="rounded-control border border-border bg-surface-subtle px-md py-sm text-body-md text-ink sm:col-span-2">
          Total collected: <strong className="tabular-nums">{formatNumber(totalPreview)}</strong> individual eggs
        </div>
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
