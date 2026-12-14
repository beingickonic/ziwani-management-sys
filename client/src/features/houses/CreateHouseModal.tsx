import { zodResolver } from '@hookform/resolvers/zod';
import { HOUSE_TYPES, createHouseSchema, type CreateHouseInput } from '@ziwani/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Button, Modal, SelectField, TextField, useToast } from '../../components';
import { ApiError } from '../../lib/api';
import { housesService } from '../../services/houses';
import { HOUSE_TYPE_LABEL } from './houseLabels';

const FORM_ID = 'create-house-form';

const TYPE_OPTIONS = HOUSE_TYPES.map((t) => ({ value: t, label: HOUSE_TYPE_LABEL[t] }));

export function CreateHouseModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<z.input<typeof createHouseSchema>, unknown, CreateHouseInput>({
    resolver: zodResolver(createHouseSchema),
    defaultValues: { code: '', name: '', houseType: 'LAYER', capacity: '' as unknown as number, section: '', description: '' },
  });

  const create = useMutation({
    mutationFn: housesService.create,
    onSuccess: (house) => {
      toast.show(`House ${house.code} registered`);
      void queryClient.invalidateQueries({ queryKey: ['houses'] });
      void queryClient.invalidateQueries({ queryKey: ['houses-summary'] });
      reset();
      setFormError(null);
      onClose();
    },
    onError: (err) => setFormError(err instanceof ApiError ? err.message : 'Could not register house.'),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Register poultry house"
      description="New houses start in Active status and can receive flock placements."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={FORM_ID} disabled={create.isPending}>
            {create.isPending ? 'Saving' : 'Register house'}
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
        <TextField label="House code" placeholder="e.g. LAY-01A" error={errors.code?.message} {...register('code')} />
        <TextField label="House name" placeholder="e.g. North Layer House 1" error={errors.name?.message} {...register('name')} />
        <SelectField label="House type" options={TYPE_OPTIONS} error={errors.houseType?.message} {...register('houseType')} />
        <TextField label="Capacity (birds)" inputMode="numeric" error={errors.capacity?.message} {...register('capacity')} />
        <div className="sm:col-span-2">
          <TextField label="Section / location (optional)" placeholder="e.g. North block" error={errors.section?.message} {...register('section')} />
        </div>
        <div className="sm:col-span-2">
          <TextField label="Description (optional)" error={errors.description?.message} {...register('description')} />
        </div>
        {formError ? (
          <p role="alert" className="rounded-control border border-brick bg-brick-tint px-md py-sm text-body-md text-brick-text sm:col-span-2">
            {formError}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
