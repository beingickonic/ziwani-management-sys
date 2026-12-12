import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button, Modal, SelectField, TextField, useToast } from '../../components';
import type { HouseOption } from './RecordEggsModal';

const schema = z.object({
  houseId: z.string().min(1, 'Choose a house'),
  averageKg: z
    .string()
    .trim()
    .regex(/^\d{1,3}(\.\d{1,2})?$/, 'Enter a weight in kg, for example 1.85')
    .refine((v) => Number(v) > 0, 'Weight must be more than 0'),
  sampleSize: z
    .string()
    .trim()
    .regex(/^\d{1,5}$/, 'Enter a whole number')
    .refine((v) => Number(v) >= 1, 'Weigh at least 1 bird'),
});
type Values = z.infer<typeof schema>;

interface Props {
  open: boolean;
  onClose: () => void;
  houses: HouseOption[];
  houseId?: string | undefined;
}

const FORM_ID = 'record-weight-form';

export function RecordWeightModal({ open, onClose, houses, houseId }: Props) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record weight"
      description="Demonstration only: nothing is sent to the server yet."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={FORM_ID}>
            Save changes
          </Button>
        </>
      }
    >
      <WeightForm houses={houses} houseId={houseId} onDone={onClose} />
    </Modal>
  );
}

function WeightForm({ houses, houseId, onDone }: { houses: HouseOption[]; houseId: string | undefined; onDone: () => void }) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { houseId: houseId ?? houses[0]?.value ?? '', averageKg: '', sampleSize: '' },
  });

  return (
    <form
      id={FORM_ID}
      noValidate
      className="grid grid-cols-1 gap-lg sm:grid-cols-2"
      onSubmit={handleSubmit(() => {
        onDone();
        toast.show('Weight saved');
      })}
    >
      <div className="sm:col-span-2">
        <SelectField label="House" options={houses} error={errors.houseId?.message} {...register('houseId')} />
      </div>
      <TextField label="Average weight (kg)" inputMode="decimal" error={errors.averageKg?.message} {...register('averageKg')} />
      <TextField label="Birds weighed" inputMode="numeric" error={errors.sampleSize?.message} {...register('sampleSize')} />
    </form>
  );
}
