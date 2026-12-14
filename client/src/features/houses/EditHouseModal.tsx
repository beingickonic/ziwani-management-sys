import { zodResolver } from '@hookform/resolvers/zod';
import { HOUSE_TYPES, updateHouseSchema, type HouseItem, type UpdateHouseInput } from '@ziwani/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Button, Modal, SelectField, TextField, useToast } from '../../components';
import { ApiError } from '../../lib/api';
import { formatNumber } from '../../lib/format';
import { housesService } from '../../services/houses';
import { HOUSE_TYPE_LABEL } from './houseLabels';

const FORM_ID = 'edit-house-form';
const TYPE_OPTIONS = HOUSE_TYPES.map((t) => ({ value: t, label: HOUSE_TYPE_LABEL[t] }));

export function EditHouseModal({
  house,
  open,
  onClose,
}: {
  house: HouseItem;
  open: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<z.input<typeof updateHouseSchema>, unknown, UpdateHouseInput>({
    resolver: zodResolver(updateHouseSchema),
    defaultValues: {
      code: house.code,
      name: house.name,
      houseType: house.houseType,
      capacity: house.capacity,
      section: house.section ?? '',
      description: house.description ?? '',
    },
  });

  useEffect(() => {
    if (!open) return;
    reset({
      code: house.code,
      name: house.name,
      houseType: house.houseType,
      capacity: house.capacity,
      section: house.section ?? '',
      description: house.description ?? '',
    });
    setFormError(null);
  }, [open, house, reset]);

  const update = useMutation({
    mutationFn: (input: UpdateHouseInput) => housesService.update(house.id, input),
    onSuccess: (saved) => {
      toast.show(`House ${saved.code} updated`);
      void queryClient.invalidateQueries({ queryKey: ['houses'] });
      void queryClient.invalidateQueries({ queryKey: ['houses-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['house', house.id] });
      onClose();
    },
    onError: (err) => setFormError(err instanceof ApiError ? err.message : 'Could not update house.'),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Edit ${house.code}`}
      description={
        house.currentOccupancy > 0
          ? `Current occupancy: ${formatNumber(house.currentOccupancy)} birds. Minimum capacity: ${formatNumber(house.currentOccupancy)}.`
          : 'No active birds currently assigned.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={FORM_ID} disabled={update.isPending}>
            {update.isPending ? 'Saving' : 'Save changes'}
          </Button>
        </>
      }
    >
      <form
        id={FORM_ID}
        noValidate
        onSubmit={handleSubmit((v) => {
          if (update.isPending) return;
          setFormError(null);
          update.mutate({
            ...v,
            section: v.section === '' ? null : v.section,
            description: v.description === '' ? null : v.description,
          });
        })}
        className="grid grid-cols-1 gap-lg sm:grid-cols-2"
      >
        <TextField label="House code" error={errors.code?.message} {...register('code')} />
        <TextField label="House name" error={errors.name?.message} {...register('name')} />
        <SelectField label="House type" options={TYPE_OPTIONS} error={errors.houseType?.message} {...register('houseType')} />
        <TextField label="Capacity (birds)" inputMode="numeric" error={errors.capacity?.message} {...register('capacity')} />
        <div className="sm:col-span-2">
          <TextField label="Section / location (optional)" error={errors.section?.message} {...register('section')} />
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
