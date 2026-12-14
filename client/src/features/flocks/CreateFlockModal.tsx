import { zodResolver } from '@hookform/resolvers/zod';
import {
  FLOCK_PURPOSES,
  POULTRY_TYPES,
  createFlockSchema,
  type CreateFlockInput,
} from '@ziwani/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Button, Modal, SelectField, TextField, useToast } from '../../components';
import { ApiError } from '../../lib/api';
import { formatNumber } from '../../lib/format';
import { flocksService } from '../../services/flocks';
import { housesService } from '../../services/houses';
import { FLOCK_PURPOSE_LABEL, POULTRY_TYPE_LABEL } from './flockLabels';

const FORM_ID = 'create-flock-form';

const POULTRY_OPTIONS = POULTRY_TYPES.map((t) => ({ value: t, label: POULTRY_TYPE_LABEL[t] }));
const PURPOSE_OPTIONS = [
  { value: '', label: 'Not specified' },
  ...FLOCK_PURPOSES.map((p) => ({ value: p, label: FLOCK_PURPOSE_LABEL[p] })),
];

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function CreateFlockModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);

  const housesQuery = useQuery({
    queryKey: ['houses-active-options'],
    queryFn: () => housesService.list({ status: 'ACTIVE', pageSize: 100 }),
    enabled: open,
  });

  const activeHouses = housesQuery.data?.items ?? [];
  const houseOptions = [
    {
      value: '',
      label: housesQuery.isLoading
        ? 'Loading active houses...'
        : activeHouses.length === 0
          ? 'No active houses available'
          : 'Select an active house',
    },
    ...activeHouses.map((h) => ({
      value: String(h.id),
      label: `${h.code} — ${h.name} (${formatNumber(h.availableCapacity)} available of ${formatNumber(h.capacity)})`,
    })),
  ];

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<z.input<typeof createFlockSchema>, unknown, CreateFlockInput>({
    resolver: zodResolver(createFlockSchema),
    defaultValues: {
      reference: '',
      name: '',
      poultryType: 'LAYER',
      purpose: undefined,
      breed: '',
      initialPopulation: '' as unknown as number,
      arrivalDate: todayIso(),
      houseId: '' as unknown as number,
      sourceName: '',
      notes: '',
    },
  });

  const create = useMutation({
    mutationFn: flocksService.create,
    onSuccess: (flock) => {
      toast.show(`Flock ${flock.reference} registered in ${flock.houseCode}`);
      void queryClient.invalidateQueries({ queryKey: ['flocks'] });
      void queryClient.invalidateQueries({ queryKey: ['flocks-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['houses'] });
      void queryClient.invalidateQueries({ queryKey: ['houses-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['house', flock.houseId] });
      void queryClient.invalidateQueries({ queryKey: ['house-flocks', flock.houseId] });
      void queryClient.invalidateQueries({ queryKey: ['house-history', flock.houseId] });
      reset();
      setFormError(null);
      onClose();
    },
    onError: (err) => setFormError(err instanceof ApiError ? err.message : 'Could not register flock.'),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Register flock"
      description="Place a new flock into an active poultry house with available capacity."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={FORM_ID} disabled={create.isPending || activeHouses.length === 0}>
            {create.isPending ? 'Saving' : 'Register flock'}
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
          label="Flock reference"
          placeholder="e.g. FLK-2026-01"
          error={errors.reference?.message}
          {...register('reference')}
        />
        <TextField
          label="Flock name"
          placeholder="e.g. Isa Brown Batch A"
          error={errors.name?.message}
          {...register('name')}
        />
        <SelectField
          label="Poultry type"
          options={POULTRY_OPTIONS}
          error={errors.poultryType?.message}
          {...register('poultryType')}
        />
        <SelectField
          label="Purpose (optional)"
          options={PURPOSE_OPTIONS}
          error={errors.purpose?.message}
          {...register('purpose', { setValueAs: (v) => (v === '' ? undefined : v) })}
        />
        <TextField
          label="Breed (optional)"
          placeholder="e.g. Isa Brown"
          error={errors.breed?.message}
          {...register('breed')}
        />
        <TextField
          label="Initial population (birds)"
          inputMode="numeric"
          error={errors.initialPopulation?.message}
          {...register('initialPopulation')}
        />
        <TextField
          label="Arrival date"
          type="date"
          error={errors.arrivalDate?.message}
          {...register('arrivalDate')}
        />
        <TextField
          label="Source / supplier (optional)"
          placeholder="e.g. Kenchic Hatchery"
          error={errors.sourceName?.message}
          {...register('sourceName')}
        />
        <div className="sm:col-span-2">
          <SelectField
            label="Assigned active house"
            options={houseOptions}
            error={errors.houseId?.message}
            {...register('houseId')}
          />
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
