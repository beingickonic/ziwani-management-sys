import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button, Modal, SelectField, TextField, useToast } from '../../components';

const count = z.string().trim().regex(/^\d{1,7}$/, 'Enter a whole number, 0 or more');

const schema = z
  .object({ houseId: z.string().min(1, 'Choose a house'), morning: count, afternoon: count, cracked: count })
  .refine((v) => Number(v.cracked) <= Number(v.morning) + Number(v.afternoon), {
    path: ['cracked'],
    message: 'Cracked eggs cannot be more than the eggs collected',
  });
type Values = z.infer<typeof schema>;

export interface HouseOption {
  value: string;
  label: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  houses: HouseOption[];
  houseId?: string | undefined;
}

const FORM_ID = 'record-eggs-form';

export function RecordEggsModal({ open, onClose, houses, houseId }: Props) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record eggs"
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
      <EggsForm houses={houses} houseId={houseId} onDone={onClose} />
    </Modal>
  );
}

function EggsForm({ houses, houseId, onDone }: { houses: HouseOption[]; houseId: string | undefined; onDone: () => void }) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { houseId: houseId ?? houses[0]?.value ?? '', morning: '', afternoon: '', cracked: '0' },
  });

  return (
    <form
      id={FORM_ID}
      noValidate
      className="grid grid-cols-1 gap-lg sm:grid-cols-2"
      onSubmit={handleSubmit(() => {
        onDone();
        toast.show('Eggs saved');
      })}
    >
      <div className="sm:col-span-2">
        <SelectField label="House" options={houses} error={errors.houseId?.message} {...register('houseId')} />
      </div>
      <TextField label="Morning eggs" inputMode="numeric" error={errors.morning?.message} {...register('morning')} />
      <TextField label="Afternoon eggs" inputMode="numeric" error={errors.afternoon?.message} {...register('afternoon')} />
      <TextField label="Cracked eggs" inputMode="numeric" error={errors.cracked?.message} {...register('cracked')} />
    </form>
  );
}
