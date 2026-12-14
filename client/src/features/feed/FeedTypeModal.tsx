import { zodResolver } from '@hookform/resolvers/zod';
import {
  HOUSE_TYPES,
  createFeedTypeSchema,
  gramsToKg,
  updateFeedTypeSchema,
  type CreateFeedTypeInput,
  type FeedTypeItem,
  type UpdateFeedTypeInput,
} from '@ziwani/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Button, Modal, SelectField, TextField, useToast } from '../../components';
import { ApiError } from '../../lib/api';
import { feedService } from '../../services/feed';
import { HOUSE_TYPE_LABEL } from '../houses/houseLabels';

const FORM_ID = 'feed-type-form';

const CATEGORY_OPTIONS = [
  { value: '', label: 'All / general' },
  ...HOUSE_TYPES.map((t) => ({ value: t, label: HOUSE_TYPE_LABEL[t] })),
];

export function FeedTypeModal({
  editing,
  open,
  onClose,
}: {
  editing: FeedTypeItem | null;
  open: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const isEdit = Boolean(editing);

  const schema = isEdit ? updateFeedTypeSchema : createFeedTypeSchema;

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<z.input<typeof createFeedTypeSchema> & z.input<typeof updateFeedTypeSchema>>({
    resolver: zodResolver(schema as typeof createFeedTypeSchema),
    defaultValues: {
      code: '',
      name: '',
      description: '',
      poultryCategory: undefined,
      lowStockThresholdKg: undefined,
      isActive: true,
    },
  });

  useEffect(() => {
    if (open) {
      if (editing) {
        reset({
          code: editing.code,
          name: editing.name,
          description: editing.description ?? '',
          poultryCategory: editing.poultryCategory ?? undefined,
          lowStockThresholdKg:
            editing.lowStockThresholdGrams !== null ? gramsToKg(editing.lowStockThresholdGrams) : undefined,
          isActive: editing.isActive,
        });
      } else {
        reset({
          code: '',
          name: '',
          description: '',
          poultryCategory: undefined,
          lowStockThresholdKg: undefined,
          isActive: true,
        });
      }
      setFormError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing?.id, reset]);

  const mutation = useMutation({
    mutationFn: (v: Record<string, unknown>) => {
      if (editing) {
        const payload: UpdateFeedTypeInput = {
          name: String(v.name),
          description: v.description ? String(v.description) : null,
          poultryCategory: v.poultryCategory ? (v.poultryCategory as UpdateFeedTypeInput['poultryCategory']) : null,
          lowStockThresholdKg:
            v.lowStockThresholdKg === '' || v.lowStockThresholdKg === undefined ? null : Number(v.lowStockThresholdKg),
          isActive: Boolean(v.isActive),
        };
        return feedService.updateType(editing.id, payload);
      }
      const payload: CreateFeedTypeInput = {
        code: String(v.code),
        name: String(v.name),
        description: v.description ? String(v.description) : undefined,
        poultryCategory: v.poultryCategory ? (v.poultryCategory as CreateFeedTypeInput['poultryCategory']) : undefined,
        lowStockThresholdKg:
          v.lowStockThresholdKg === '' || v.lowStockThresholdKg === undefined
            ? undefined
            : Number(v.lowStockThresholdKg),
      };
      return feedService.createType(payload);
    },
    onSuccess: (ft) => {
      toast.show(isEdit ? `Feed type ${ft.code} updated` : `Feed type ${ft.code} added`);
      void queryClient.invalidateQueries({ queryKey: ['feed-types'] });
      void queryClient.invalidateQueries({ queryKey: ['feed-summary'] });
      onClose();
    },
    onError: (err) => setFormError(err instanceof ApiError ? err.message : 'Could not save feed type.'),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? `Edit ${editing.code}` : 'Add feed type'}
      description="Configure feed type details and optional low-stock alert threshold in kg."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={FORM_ID} disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving' : editing ? 'Save changes' : 'Add feed type'}
          </Button>
        </>
      }
    >
      <form
        id={FORM_ID}
        noValidate
        onSubmit={handleSubmit((v) => {
          if (mutation.isPending) return;
          setFormError(null);
          mutation.mutate(v as unknown as Record<string, unknown>);
        })}
        className="grid grid-cols-1 gap-lg sm:grid-cols-2"
      >
        {!isEdit ? (
          <TextField label="Feed code" placeholder="e.g. LAY-MASH" error={errors.code?.message} {...register('code')} />
        ) : null}
        <div className={isEdit ? 'sm:col-span-2' : ''}>
          <TextField label="Feed name" placeholder="e.g. Layers Mash" error={errors.name?.message} {...register('name')} />
        </div>
        <SelectField
          label="Poultry category (optional)"
          options={CATEGORY_OPTIONS}
          error={errors.poultryCategory?.message}
          {...register('poultryCategory', { setValueAs: (v) => (v === '' ? undefined : v) })}
        />
        <TextField
          label="Low-stock threshold (kg, optional)"
          inputMode="decimal"
          placeholder="Leave blank if none"
          error={errors.lowStockThresholdKg?.message}
          {...register('lowStockThresholdKg', { setValueAs: (v) => (v === '' ? undefined : v) })}
        />
        <div className="sm:col-span-2">
          <TextField label="Description (optional)" error={errors.description?.message} {...register('description')} />
        </div>
        {isEdit ? (
          <label className="flex items-center gap-sm text-body-md text-ink sm:col-span-2">
            <input type="checkbox" className="h-4 w-4 accent-pine" {...register('isActive')} />
            <span>Active (can receive and issue stock)</span>
          </label>
        ) : null}
        {formError ? (
          <p role="alert" className="text-body-md text-brick-text sm:col-span-2">
            {formError}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
