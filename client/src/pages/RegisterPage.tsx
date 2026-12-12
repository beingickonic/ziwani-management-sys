import { zodResolver } from '@hookform/resolvers/zod';
import { registerSchema, type RegisterInput } from '@ziwani/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import type { z } from 'zod';
import { Button, TextField, buttonClasses } from '../components';
import { AuthShell } from '../features/auth/AuthShell';
import { ApiError } from '../lib/api';
import { authService } from '../services/auth';

export function RegisterPage() {
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof registerSchema>, unknown, RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: { fullName: '', email: '', phone: '', password: '', address: '' },
  });

  const onSubmit = async (values: RegisterInput) => {
    setFormError(null);
    try {
      await authService.register(values);
      setDone(true);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
    }
  };

  if (done) {
    return (
      <AuthShell title="Create a customer account">
        <div className="flex flex-col gap-lg">
          <p role="status" className="rounded-control border border-field bg-field-tint px-md py-sm text-body-md text-field-text">
            Registered. An admin will approve your account shortly.
          </p>
          <Link to="/login" className={buttonClasses('primary')}>
            Back to sign in
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Create a customer account">
      <form noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-lg">
        <TextField label="Full name" autoComplete="name" error={errors.fullName?.message} {...register('fullName')} />
        <TextField label="Email" type="email" autoComplete="username" inputMode="email" error={errors.email?.message} {...register('email')} />
        <TextField label="Phone" type="tel" autoComplete="tel" error={errors.phone?.message} {...register('phone')} />
        <TextField
          label="Password"
          type="password"
          autoComplete="new-password"
          hint="At least 8 characters."
          error={errors.password?.message}
          {...register('password')}
        />
        <TextField label="Address (optional)" autoComplete="street-address" error={errors.address?.message} {...register('address')} />
        {formError ? (
          <p role="alert" className="rounded-control border border-brick bg-brick-tint px-md py-sm text-body-md text-brick-text">
            {formError}
          </p>
        ) : null}
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Registering' : 'Register'}
        </Button>
        <p className="text-body-md text-ink-muted">
          Already registered?{' '}
          <Link to="/login" className="rounded-control text-pine underline">
            Sign in
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}
