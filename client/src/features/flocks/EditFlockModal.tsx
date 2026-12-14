import { zodResolver } from '@hookform/resolvers/zod';
import {
  FLOCK_PURPOSES,
  updateFlockSchema,
  type FlockItem,
  type UpdateFlockInput,
} from '@ziwani/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Button, Modal, SelectField, TextField, useToast } from '../../components';
import { ApiError } from '../../lib/api';
import { flocksService } from '../../services/flocks';
import { FLOCK_PURPOSE_LABEL } from './flockLabels';

const FORM_ID = 'edit-flock-form';

const PURPOSE_OPTIONS = [
  { value: '', label: 'Not specified' },
  ...FLOCK_PURPOSES.map((p) => ({ value: p, label: FLOCK_PURPOSE_LABEL[p] })),
];

export function EditFlockModal({
  flock,
  open,
  onClose,
}: {
  flock: FlockItem;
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
  } = useForm<z.input<typeof updateFlockSchema>, unknown, UpdateFlockInput>({
    resolver: zodResolver(updateFlockSchema),
    defaultValues: {
      name: flock.name,
      breed: flock.breed ?? '',
      purpose: flock.purpose ?? null,
      sourceName: flock.sourceName ?? '',
      notes: flock.notes ?? '',
    },
  });

  useEffect(() => {
    if (open) {
      reset({
        name: flock.name,
        breed: flock.breed ?? '',
        purpose: flock.purpose ?? null,
        sourceName: flock.sourceName ?? '',
        notes: flock.notes ?? '',
      });
      setFormError(null);
    }
    // Reset only when the modal opens or target flock changes, not on background refetches.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, flock.id, reset]);

  const update = useMutation({
    mutationFn: (input: UpdateFlockInput) => flocksService.update(flock.id, input),
    onSuccess: (updated) => {
      toast.show(`Flock ${updated.reference} updated`);
      void queryClient.invalidateQueries({ queryKey: ['flock', flock.id] });
      void queryClient.invalidateQueries({ queryKey: ['flocks'] });
      void queryClient.invalidateQueries({ queryKey: ['house-flocks', updated.houseId] });
      onClose();
    },
    onError: (err) => setFormError(err instanceof ApiError ? err.message : 'Could not update flock.'),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Edit ${flock.reference}`}
      description="Update flock metadata. Population, house assignment, and status are managed through lifecycle actions."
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
            name: v.name,
            breed: v.breed ? v.breed : null,
            purpose: v.purpose ?? null,
            sourceName: v.sourceName ? v.sourceName : null,
            notes: v.notes ? v.notes : null,
          });
        })}
        className="grid grid-cols-1 gap-lg sm:grid-cols-2"
      >
        <div className="sm:col-span-2">
          <TextField label="Flock name" error={errors.name?.message} {...register('name')} />
        </div>
        <TextField label="Breed (optional)" error={errors.breed?.message} {...register('breed')} />
        <SelectField
          label="Purpose (optional)"
          options={PURPOSE_OPTIONS}
          error={errors.purpose?.message}
          {...register('purpose', { setValueAs: (v) => (v === '' ? null : v) })}
        />
        <div className="sm:col-span-2">
          <TextField label="Source / supplier (optional)" error={errors.sourceName?.message} {...register('sourceName')} />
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
