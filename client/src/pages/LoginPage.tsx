import { zodResolver } from '@hookform/resolvers/zod';
import { ROLE_HOME, loginSchema, type LoginInput } from '@ziwani/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import type { z } from 'zod';
import { Button, TextField } from '../components';
import { AuthShell } from '../features/auth/AuthShell';
import { useAuth } from '../features/auth/AuthContext';
import { ApiError } from '../lib/api';

export function LoginPage() {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof loginSchema>, unknown, LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = async (values: LoginInput) => {
    setFormError(null);
    try {
      const user = await signIn(values);
      navigate(ROLE_HOME[user.role], { replace: true });
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
    }
  };

  return (
    <AuthShell title="Sign in">
      <form noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-lg">
        <TextField
          label="Email"
          type="email"
          autoComplete="username"
          inputMode="email"
          error={errors.email?.message}
          {...register('email')}
        />
        <TextField
          label="Password"
          type="password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...register('password')}
        />
        {formError ? (
          <p role="alert" className="rounded-control border border-brick bg-brick-tint px-md py-sm text-body-md text-brick-text">
            {formError}
          </p>
        ) : null}
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Signing in' : 'Sign in'}
        </Button>
        <p className="text-body-md text-ink-muted">
          New customer?{' '}
          <Link to="/register" className="rounded-control text-pine underline">
            Create a customer account
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}
