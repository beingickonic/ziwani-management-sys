import { zodResolver } from '@hookform/resolvers/zod';
import {
  updateEggCollectionSchema,
  type EggCollectionItem,
  type UpdateEggCollectionInput,
} from '@ziwani/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Button, Modal, TextField, useToast } from '../../components';
import { ApiError } from '../../lib/api';
import { formatDate, formatNumber } from '../../lib/format';
import { eggsService } from '../../services/eggs';

const FORM_ID = 'edit-eggs-form';

export function EditEggsModal({
  collection,
  open,
  onClose,
}: {
  collection: EggCollectionItem;
  open: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    reset,
    formState: { errors },
  } = useForm<z.input<typeof updateEggCollectionSchema>, unknown, UpdateEggCollectionInput>({
    resolver: zodResolver(updateEggCollectionSchema),
    defaultValues: {
      normalEggs: collection.normalEggs,
      smallEggs: collection.smallEggs,
      crackedEggs: collection.crackedEggs,
      damagedEggs: collection.damagedEggs,
      notes: collection.notes ?? '',
    },
  });

  useEffect(() => {
    if (open) {
      reset({
        normalEggs: collection.normalEggs,
        smallEggs: collection.smallEggs,
        crackedEggs: collection.crackedEggs,
        damagedEggs: collection.damagedEggs,
        notes: collection.notes ?? '',
      });
      setFormError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, collection.id, reset]);

  const watched = watch(['normalEggs', 'smallEggs', 'crackedEggs', 'damagedEggs']);
  const totalPreview = watched.reduce<number>(
    (sum, v) => sum + (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0),
    0,
  );

  const update = useMutation({
    mutationFn: (input: UpdateEggCollectionInput) => eggsService.updateCollection(collection.id, input),
    onSuccess: (updated) => {
      toast.show(`Updated egg collection (${formatNumber(updated.totalEggs)} eggs)`);
      void queryClient.invalidateQueries({ queryKey: ['egg-collections'] });
      void queryClient.invalidateQueries({ queryKey: ['egg-summary'] });
      onClose();
    },
    onError: (err) => setFormError(err instanceof ApiError ? err.message : 'Could not update collection.'),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Edit collection — ${collection.flockReference}`}
      description={`Date: ${formatDate(collection.collectionDate)} in ${collection.houseCode}. Flock, house, and date cannot be changed.`}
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
            normalEggs: v.normalEggs,
            smallEggs: v.smallEggs,
            crackedEggs: v.crackedEggs,
            damagedEggs: v.damagedEggs,
            notes: v.notes ? v.notes : null,
          });
        })}
        className="grid grid-cols-1 gap-lg sm:grid-cols-2"
      >
        <TextField label="Normal eggs" inputMode="numeric" error={errors.normalEggs?.message} {...register('normalEggs')} />
        <TextField label="Small eggs" inputMode="numeric" error={errors.smallEggs?.message} {...register('smallEggs')} />
        <TextField label="Cracked eggs" inputMode="numeric" error={errors.crackedEggs?.message} {...register('crackedEggs')} />
        <TextField label="Damaged eggs" inputMode="numeric" error={errors.damagedEggs?.message} {...register('damagedEggs')} />
        <div className="rounded-control border border-border bg-surface-subtle px-md py-sm text-body-md text-ink sm:col-span-2">
          Reconciled total: <strong className="tabular-nums">{formatNumber(totalPreview)}</strong> individual eggs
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
