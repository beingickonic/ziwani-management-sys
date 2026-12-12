import { useId, type ComponentProps } from 'react';
import { cn } from '../lib/cn';

interface TextFieldProps extends ComponentProps<'input'> {
  label: string;
  error?: string | undefined;
  hint?: string;
  hideLabel?: boolean;
}

export const fieldControlClasses =
  'block w-full rounded-control border bg-white px-3 py-2 text-body-md text-ink placeholder:text-ink-subtle min-h-[40px]';

export function TextField({ label, error, hint, hideLabel, id, className, ...rest }: TextFieldProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const messageId = `${inputId}-msg`;
  return (
    <div className="flex flex-col gap-xs">
      <label htmlFor={inputId} className={cn('text-label-md text-ink', hideLabel && 'sr-only')}>
        {label}
      </label>
      <input
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? messageId : undefined}
        className={cn(fieldControlClasses, error ? 'border-brick' : 'border-border-strong', className)}
        {...rest}
      />
      {error ? (
        <p id={messageId} className="text-label-sm text-brick-text">
          {error}
        </p>
      ) : hint ? (
        <p id={messageId} className="text-label-sm text-ink-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
