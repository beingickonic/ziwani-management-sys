import { zodResolver } from '@hookform/resolvers/zod';
import { STAFF_CREATE_ROLES, createStaffSchema, type CreateStaffInput } from '@ziwani/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Button, Modal, SelectField, TextField, useToast } from '../../components';
import { ApiError } from '../../lib/api';
import { usersService } from '../../services/users';

const FORM_ID = 'create-staff-form';

const ROLE_OPTIONS = STAFF_CREATE_ROLES.map((r) => ({
  value: r,
  label: r.charAt(0) + r.slice(1).toLowerCase(),
}));

export function CreateStaffModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<z.input<typeof createStaffSchema>, unknown, CreateStaffInput>({
    resolver: zodResolver(createStaffSchema),
    defaultValues: { fullName: '', email: '', phone: '', password: '', role: 'WORKER' },
  });

  const create = useMutation({
    mutationFn: usersService.createStaff,
    onSuccess: (user) => {
      toast.show(`Staff account created for ${user.fullName}`);
      void queryClient.invalidateQueries({ queryKey: ['users'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
      reset();
      setFormError(null);
      onClose();
    },
    onError: (err) => setFormError(err instanceof ApiError ? err.message : 'Could not create staff account.'),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create staff account"
      description="Staff accounts become active immediately."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={FORM_ID} disabled={create.isPending}>
            {create.isPending ? 'Creating' : 'Create account'}
          </Button>
        </>
      }
    >
      <form
        id={FORM_ID}
        noValidate
        onSubmit={handleSubmit((v) => {
          setFormError(null);
          create.mutate(v);
        })}
        className="flex flex-col gap-lg"
      >
        <TextField label="Full name" error={errors.fullName?.message} {...register('fullName')} />
        <TextField label="Email" type="email" inputMode="email" error={errors.email?.message} {...register('email')} />
        <TextField label="Phone (optional)" type="tel" error={errors.phone?.message} {...register('phone')} />
        <SelectField label="Role" options={ROLE_OPTIONS} error={errors.role?.message} {...register('role')} />
        <TextField
          label="Initial password"
          type="password"
          autoComplete="new-password"
          hint="At least 8 characters."
          error={errors.password?.message}
          {...register('password')}
        />
        {formError ? (
          <p role="alert" className="rounded-control border border-brick bg-brick-tint px-md py-sm text-body-md text-brick-text">
            {formError}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
