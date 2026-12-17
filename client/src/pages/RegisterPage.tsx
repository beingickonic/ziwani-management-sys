import { zodResolver } from '@hookform/resolvers/zod';
import { normalizeKenyanMobilePhone, registerSchema, type RegisterInput } from '@ziwani/shared';
import { useEffect, useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import { buttonClasses } from '../components';
import { AuthAlert } from '../features/auth/AuthAlert';
import { AuthShell } from '../features/auth/AuthShell';
import { ApiError } from '../lib/api';
import { authService } from '../services/auth';

const clientRegisterSchema = registerSchema.extend({
  phone: z
    .string({ required_error: 'Enter your phone number' })
    .trim()
    .transform((val, ctx) => {
      const normalized = normalizeKenyanMobilePhone(val);
      if (!normalized) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Enter a valid Kenyan mobile number (07XX XXX XXX, 01XX XXX XXX, or +254...).',
        });
        return z.NEVER;
      }
      return normalized;
    }),
});

export function RegisterPage() {
  const fullNameId = useId();
  const fullNameErrId = useId();
  const emailId = useId();
  const emailErrId = useId();
  const phoneId = useId();
  const phoneErrId = useId();
  const phoneHintId = useId();
  const passwordId = useId();
  const passwordErrId = useId();
  const passwordHintId = useId();
  const addressId = useId();
  const addressErrId = useId();

  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const {
    register,
    handleSubmit,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof clientRegisterSchema>, unknown, RegisterInput>({
    resolver: zodResolver(clientRegisterSchema),
    defaultValues: { fullName: '', email: '', phone: '', password: '', address: '' },
  });

  useEffect(() => {
    document.title = 'Create account, Ziwani Management';
  }, []);

  const onSubmit = async (values: RegisterInput) => {
    setFormError(null);
    try {
      await authService.register(values);
      setDone(true);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
    }
  };

  const onInvalid = (fieldErrors: typeof errors) => {
    if (fieldErrors.fullName) setFocus('fullName');
    else if (fieldErrors.email) setFocus('email');
    else if (fieldErrors.phone) setFocus('phone');
    else if (fieldErrors.password) setFocus('password');
  };

  if (done) {
    return (
      <AuthShell
        title="Create customer account"
        belowCard={
          <p>
            <Link to="/" className="inline-flex items-center gap-1 rounded-control font-medium text-pine underline">
              <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10 12L6 8l4-4" />
              </svg>
              Back to home
            </Link>
          </p>
        }
      >
        <div className="flex flex-col gap-lg">
          <p
            role="status"
            className="rounded-[6px] border border-field bg-field-tint px-md py-md text-body-md text-field-text"
          >
            Registered. The farm office will approve your account shortly.
          </p>
          <Link to="/login" className={`${buttonClasses('primary')} min-h-[48px]`}>
            Back to sign in
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Create customer account"
      subtitle="Register to order eggs and chicken from the farm."
      belowCard={
        <>
          <p>
            Already registered?{' '}
            <Link to="/login" className="rounded-control font-semibold text-pine underline">
              Sign in
            </Link>
          </p>
          <p className="pt-xs">
            <Link to="/" className="inline-flex items-center gap-1 rounded-control font-medium text-pine underline">
              <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10 12L6 8l4-4" />
              </svg>
              Back to home
            </Link>
          </p>
        </>
      }
    >
      <form noValidate onSubmit={handleSubmit(onSubmit, onInvalid)} className="flex flex-col gap-md">
        <div className="flex flex-col gap-xs">
          <label htmlFor={fullNameId} className="text-label-md text-ink">
            Full name
          </label>
          <input
            id={fullNameId}
            autoComplete="name"
            readOnly={isSubmitting}
            aria-invalid={errors.fullName ? 'true' : undefined}
            aria-describedby={errors.fullName ? fullNameErrId : undefined}
            className={`min-h-[48px] w-full rounded-[6px] border bg-white px-3 py-2 text-body-md text-ink ${
              errors.fullName ? 'border-brick' : 'border-border-strong'
            }`}
            {...register('fullName')}
          />
          {errors.fullName?.message ? (
            <p id={fullNameErrId} className="text-body-sm text-brick-text">
              {errors.fullName.message}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-xs">
          <label htmlFor={emailId} className="text-label-md text-ink">
            Email
          </label>
          <input
            id={emailId}
            type="email"
            autoComplete="username"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            readOnly={isSubmitting}
            aria-invalid={errors.email ? 'true' : undefined}
            aria-describedby={errors.email ? emailErrId : undefined}
            className={`min-h-[48px] w-full rounded-[6px] border bg-white px-3 py-2 text-body-md text-ink ${
              errors.email ? 'border-brick' : 'border-border-strong'
            }`}
            {...register('email')}
          />
          {errors.email?.message ? (
            <p id={emailErrId} className="text-body-sm text-brick-text">
              {errors.email.message}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-xs">
          <label htmlFor={phoneId} className="text-label-md text-ink">
            Phone
          </label>
          <input
            id={phoneId}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="07XX XXX XXX"
            readOnly={isSubmitting}
            aria-invalid={errors.phone ? 'true' : undefined}
            aria-describedby={errors.phone ? `${phoneHintId} ${phoneErrId}` : phoneHintId}
            className={`min-h-[48px] w-full rounded-[6px] border bg-white px-3 py-2 text-body-md text-ink ${
              errors.phone ? 'border-brick' : 'border-border-strong'
            }`}
            {...register('phone')}
          />
          <p id={phoneHintId} className="text-label-sm text-ink-muted">
            Accepted formats: 07XX XXX XXX, 01XX XXX XXX, or +254...
          </p>
          {errors.phone?.message ? (
            <p id={phoneErrId} className="text-body-sm text-brick-text">
              {errors.phone.message}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-xs">
          <label htmlFor={passwordId} className="text-label-md text-ink">
            Password
          </label>
          <div className="relative">
            <input
              id={passwordId}
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              readOnly={isSubmitting}
              aria-invalid={errors.password ? 'true' : undefined}
              aria-describedby={errors.password ? `${passwordHintId} ${passwordErrId}` : passwordHintId}
              className={`min-h-[48px] w-full rounded-[6px] border bg-white py-2 pl-3 pr-16 text-body-md text-ink ${
                errors.password ? 'border-brick' : 'border-border-strong'
              }`}
              {...register('password')}
            />
            <button
              type="button"
              aria-pressed={showPassword}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              onClick={() => setShowPassword((prev) => !prev)}
              className="absolute right-1 top-1/2 flex h-[44px] w-[44px] -translate-y-1/2 items-center justify-center rounded-[4px] text-pine hover:bg-surface-subtle"
            >
              {showPassword ? (
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a21.77 21.77 0 0 1 5.06-6.94" />
                  <path d="M9.9 4.24A10.94 10.94 0 0 1 12 4c7 0 11 8 11 8a21.8 21.8 0 0 1-3.17 4.53" />
                  <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
                  <line x1="1" y1="1" x2="23" y2="23" />
                </svg>
              ) : (
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              )}
            </button>
          </div>
          <p id={passwordHintId} className="text-label-sm text-ink-muted">
            At least 8 characters
          </p>
          {errors.password?.message ? (
            <p id={passwordErrId} className="text-body-sm text-brick-text">
              {errors.password.message}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-xs">
          <label htmlFor={addressId} className="text-label-md text-ink">
            Address (optional)
          </label>
          <input
            id={addressId}
            autoComplete="street-address"
            readOnly={isSubmitting}
            aria-invalid={errors.address ? 'true' : undefined}
            aria-describedby={errors.address ? addressErrId : undefined}
            className={`min-h-[48px] w-full rounded-[6px] border bg-white px-3 py-2 text-body-md text-ink ${
              errors.address ? 'border-brick' : 'border-border-strong'
            }`}
            {...register('address')}
          />
          {errors.address?.message ? (
            <p id={addressErrId} className="text-body-sm text-brick-text">
              {errors.address.message}
            </p>
          ) : null}
        </div>

        {formError ? <AuthAlert title="Registration failed" message={formError} /> : null}

        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex min-h-[48px] w-full items-center justify-center rounded-[6px] bg-pine px-4 py-2 text-label-md font-semibold text-white transition-colors hover:bg-pine-hover disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting ? 'Registering' : 'Register'}
        </button>
      </form>
    </AuthShell>
  );
}
