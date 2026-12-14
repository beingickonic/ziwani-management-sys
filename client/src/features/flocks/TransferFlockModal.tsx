import { zodResolver } from '@hookform/resolvers/zod';
import { transferFlockSchema, type FlockItem, type TransferFlockInput } from '@ziwani/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Button, Modal, SelectField, TextField, useToast } from '../../components';
import { ApiError } from '../../lib/api';
import { formatNumber } from '../../lib/format';
import { flocksService } from '../../services/flocks';
import { housesService } from '../../services/houses';

const FORM_ID = 'transfer-flock-form';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function TransferFlockModal({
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
  const [confirmed, setConfirmed] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const housesQuery = useQuery({
    queryKey: ['houses-active-options'],
    queryFn: () => housesService.list({ status: 'ACTIVE', pageSize: 100 }),
    enabled: open,
  });

  const eligibleHouses = (housesQuery.data?.items ?? []).filter((h) => h.id !== flock.houseId);
  const houseOptions = [
    {
      value: '',
      label: housesQuery.isLoading
        ? 'Loading active houses...'
        : eligibleHouses.length === 0
          ? 'No other active houses available'
          : 'Select destination house',
    },
    ...eligibleHouses.map((h) => ({
      value: String(h.id),
      label: `${h.code} — ${h.name} (${formatNumber(h.availableCapacity)} available of ${formatNumber(h.capacity)})`,
    })),
  ];

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<z.input<typeof transferFlockSchema>, unknown, TransferFlockInput>({
    resolver: zodResolver(transferFlockSchema),
    defaultValues: {
      houseId: '' as unknown as number,
      eventDate: todayIso(),
      reason: '',
      notes: '',
    },
  });

  useEffect(() => {
    if (open) {
      reset({
        houseId: '' as unknown as number,
        eventDate: todayIso(),
        reason: '',
        notes: '',
      });
      setConfirmed(false);
      setFormError(null);
    }
  }, [open, reset]);

  const transfer = useMutation({
    mutationFn: (input: TransferFlockInput) => flocksService.transfer(flock.id, input),
    onSuccess: (updated) => {
      toast.show(`Flock ${updated.reference} transferred to ${updated.houseCode}`);
      void queryClient.invalidateQueries({ queryKey: ['flock', flock.id] });
      void queryClient.invalidateQueries({ queryKey: ['flock-events', flock.id] });
      void queryClient.invalidateQueries({ queryKey: ['flocks'] });
      void queryClient.invalidateQueries({ queryKey: ['houses'] });
      void queryClient.invalidateQueries({ queryKey: ['houses-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['house', flock.houseId] });
      void queryClient.invalidateQueries({ queryKey: ['house-flocks', flock.houseId] });
      void queryClient.invalidateQueries({ queryKey: ['house-history', flock.houseId] });
      void queryClient.invalidateQueries({ queryKey: ['house', updated.houseId] });
      void queryClient.invalidateQueries({ queryKey: ['house-flocks', updated.houseId] });
      void queryClient.invalidateQueries({ queryKey: ['house-history', updated.houseId] });
      onClose();
    },
    onError: (err) => setFormError(err instanceof ApiError ? err.message : 'Could not transfer flock.'),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Transfer ${flock.reference}`}
      description={`Current house: ${flock.houseCode} — ${flock.houseName}. This transfers the entire flock of ${formatNumber(flock.currentPopulation)} birds. Partial bird transfers are not supported.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={FORM_ID}
            disabled={transfer.isPending || !confirmed || eligibleHouses.length === 0}
          >
            {transfer.isPending ? 'Transferring' : 'Confirm transfer'}
          </Button>
        </>
      }
    >
      <form
        id={FORM_ID}
        noValidate
        onSubmit={handleSubmit((v) => {
          if (transfer.isPending || !confirmed) return;
          setFormError(null);
          transfer.mutate(v);
        })}
        className="flex flex-col gap-lg"
      >
        <SelectField
          label="Destination active house"
          options={houseOptions}
          error={errors.houseId?.message}
          {...register('houseId')}
        />
        <TextField
          label="Transfer date"
          type="date"
          error={errors.eventDate?.message}
          {...register('eventDate')}
        />
        <TextField
          label="Reason (optional)"
          placeholder="e.g. House cleaning or space balancing"
          error={errors.reason?.message}
          {...register('reason')}
        />
        <TextField
          label="Notes (optional)"
          error={errors.notes?.message}
          {...register('notes')}
        />
        <label className="flex items-start gap-sm rounded-control border border-border bg-surface-subtle p-md text-body-md text-ink">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
            className="mt-xs h-4 w-4 accent-pine"
          />
          <span>
            I confirm moving all {formatNumber(flock.currentPopulation)} birds from {flock.houseCode} to the selected destination house.
          </span>
        </label>
        {formError ? (
          <p role="alert" className="text-body-md text-brick-text">
            {formError}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
