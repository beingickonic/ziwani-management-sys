import { zodResolver } from '@hookform/resolvers/zod';
import { ROLE_HOME, loginSchema, type LoginInput } from '@ziwani/shared';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import type { z } from 'zod';
import { AuthAlert } from '../features/auth/AuthAlert';
import { AuthShell } from '../features/auth/AuthShell';
import { useAuth } from '../features/auth/AuthContext';
import { ApiError } from '../lib/api';
import { siteConfig } from '../lib/siteConfig';

interface MappedAuthError {
  kind: 'unauthorized' | 'locked' | 'pending' | 'disabled' | 'network' | 'server' | 'other';
  title: string;
  message: string;
  subtext?: string;
}

function formatLocalTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(d);
}

function mapLoginError(err: unknown): MappedAuthError {
  if (!(err instanceof ApiError)) {
    return {
      kind: 'network',
      title: 'Connection problem',
      message: 'Cannot reach the server. Check your connection and try again.',
      ...(import.meta.env.DEV ? { subtext: 'Is the API server running on port 4000?' } : {}),
    };
  }

  if (err.status === 0) {
    return {
      kind: 'network',
      title: 'Connection problem',
      message: 'Cannot reach the server. Check your connection and try again.',
      ...(import.meta.env.DEV ? { subtext: 'Is the API server running on port 4000?' } : {}),
    };
  }

  if (err.status === 401) {
    return {
      kind: 'unauthorized',
      title: 'Sign in failed',
      message: 'Wrong email or password.',
    };
  }

  if (err.status === 423) {
    const timeText = err.lockedUntil
      ? formatLocalTime(err.lockedUntil)
      : err.message.match(/\d{2}:\d{2}/)?.[0] ?? 'later';
    return {
      kind: 'locked',
      title: 'Account locked',
      message: `Too many attempts. Try again at ${timeText}.`,
    };
  }

  if (err.status === 403) {
    if (/approval|pending/i.test(err.message)) {
      return {
        kind: 'pending',
        title: 'Account pending approval',
        message: 'Your account is waiting for approval by the farm office.',
      };
    }
    return {
      kind: 'disabled',
      title: 'Account disabled',
      message: 'This account is disabled. Please contact the farm office.',
    };
  }

  if (err.status >= 500) {
    return {
      kind: 'server',
      title: 'Server error',
      message: 'Something went wrong on our side. Try again in a moment.',
    };
  }

  return {
    kind: 'other',
    title: 'Could not sign in',
    message: err.message || 'Something went wrong on our side. Try again in a moment.',
  };
}

export function LoginPage() {
  const { signIn, consumeSessionEndedMessage } = useAuth();
  const navigate = useNavigate();
  const emailId = useId();
  const emailErrId = useId();
  const passwordId = useId();
  const passwordErrId = useId();

  const [authError, setAuthError] = useState<MappedAuthError | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [lockedUntilMs, setLockedUntilMs] = useState<number | null>(null);
  const submittingRef = useRef(false);

  const {
    register,
    handleSubmit,
    setFocus,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof loginSchema>, unknown, LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  useEffect(() => {
    document.title = 'Sign in, Ziwani Management';
    const msg = consumeSessionEndedMessage();
    if (msg) setSessionNotice(msg);
  }, [consumeSessionEndedMessage]);

  useEffect(() => {
    if (!lockedUntilMs) return;
    const delay = lockedUntilMs - Date.now();
    if (delay <= 0) {
      setLockedUntilMs(null);
      return;
    }
    const timer = window.setTimeout(() => {
      setLockedUntilMs(null);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [lockedUntilMs]);

  const isLocked = lockedUntilMs !== null && lockedUntilMs > Date.now();

  const handleCapsCheck = (e: KeyboardEvent<HTMLInputElement>) => {
    if (typeof e.getModifierState === 'function') {
      setCapsLockOn(e.getModifierState('CapsLock'));
    }
  };

  const onSubmit = async (values: LoginInput) => {
    if (submittingRef.current || isLocked) return;
    submittingRef.current = true;
    setAuthError(null);
    setSessionNotice(null);
    try {
      const user = await signIn(values);
      navigate(ROLE_HOME[user.role], { replace: true });
    } catch (err) {
      const mapped = mapLoginError(err);
      setAuthError(mapped);
      if (mapped.kind === 'unauthorized') {
        setValue('password', '');
        window.setTimeout(() => setFocus('password'), 0);
      }
      if (mapped.kind === 'locked' && err instanceof ApiError && err.lockedUntil) {
        const ms = new Date(err.lockedUntil).getTime();
        if (Number.isFinite(ms) && ms > Date.now()) {
          setLockedUntilMs(ms);
        }
      }
    } finally {
      submittingRef.current = false;
    }
  };

  const onInvalid = (fieldErrors: typeof errors) => {
    if (fieldErrors.email) {
      setFocus('email');
    } else if (fieldErrors.password) {
      setFocus('password');
    }
  };

  const emailField = register('email', {
    onChange: () => {
      if (authError) setAuthError(null);
    },
  });

  const passwordField = register('password', {
    onChange: () => {
      if (authError) setAuthError(null);
    },
  });

  return (
    <AuthShell
      title="Sign in"
      subtitle="Use the email and password the farm office gave you."
      belowCard={
        <>
          <p>
            Forgot your password? Call the farm office on{' '}
            <span className="whitespace-nowrap">
              <a
                href={`tel:${siteConfig.phone.replace(/\s+/g, '')}`}
                className="font-medium text-pine underline"
              >
                {siteConfig.phone}
              </a>
            </span>
            .
          </p>
          <p>
            New customer?{' '}
            <Link to="/register" className="rounded-control font-semibold text-pine underline">
              Create a customer account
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
            className={`min-h-[48px] w-full rounded-[6px] border bg-white px-3 py-2 text-body-md text-ink placeholder:text-ink-subtle ${
              errors.email ? 'border-brick' : 'border-border-strong'
            }`}
            {...emailField}
          />
          {errors.email?.message ? (
            <p id={emailErrId} className="text-body-sm text-brick-text">
              {errors.email.message}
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
              autoComplete="current-password"
              readOnly={isSubmitting}
              aria-invalid={errors.password ? 'true' : undefined}
              aria-describedby={errors.password ? passwordErrId : undefined}
              onKeyDown={handleCapsCheck}
              onKeyUp={handleCapsCheck}
              className={`min-h-[48px] w-full rounded-[6px] border bg-white py-2 pl-3 pr-16 text-body-md text-ink placeholder:text-ink-subtle ${
                errors.password ? 'border-brick' : 'border-border-strong'
              }`}
              {...passwordField}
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
          {capsLockOn ? (
            <p className="text-body-sm font-medium text-amber" role="status">
              Caps Lock is on
            </p>
          ) : null}
          {errors.password?.message ? (
            <p id={passwordErrId} className="text-body-sm text-brick-text">
              {errors.password.message}
            </p>
          ) : null}
        </div>

        {sessionNotice && !authError ? (
          <AuthAlert title="Session ended" message={sessionNotice} />
        ) : null}

        {authError ? (
          <AuthAlert
            title={authError.title}
            message={authError.message}
            subtext={authError.subtext}
            action={
              authError.kind === 'network' ? (
                <button
                  type="button"
                  onClick={() => void handleSubmit(onSubmit, onInvalid)()}
                  className="inline-flex min-h-[36px] items-center rounded-[6px] border border-brick bg-white px-3 py-1 text-label-sm font-semibold text-brick-text hover:bg-paper"
                >
                  Try again
                </button>
              ) : authError.kind === 'disabled' && siteConfig.phone ? (
                <a
                  href={`tel:${siteConfig.phone.replace(/\s+/g, '')}`}
                  className="inline-block text-label-sm font-semibold text-brick-text underline"
                >
                  Call {siteConfig.phone}
                </a>
              ) : undefined
            }
          />
        ) : null}

        <button
          type="submit"
          disabled={isSubmitting || isLocked}
          className="inline-flex min-h-[48px] w-full items-center justify-center gap-sm rounded-[6px] bg-pine px-4 py-2 text-label-md font-semibold text-white transition-colors hover:bg-pine-hover disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting ? (
            <>
              <svg
                aria-hidden="true"
                className="h-4 w-4 animate-spin text-white"
                viewBox="0 0 24 24"
                fill="none"
              >
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
              </svg>
              <span>Signing in</span>
            </>
          ) : (
            'Sign in'
          )}
        </button>
      </form>
    </AuthShell>
  );
}
