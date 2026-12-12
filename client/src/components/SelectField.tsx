import { useId, type ComponentProps } from 'react';
import { cn } from '../lib/cn';
import { fieldControlClasses } from './TextField';

interface SelectFieldProps extends ComponentProps<'select'> {
  label: string;
  error?: string | undefined;
  options: { value: string; label: string }[];
}

export function SelectField({ label, error, options, id, className, ...rest }: SelectFieldProps) {
  const autoId = useId();
  const selectId = id ?? autoId;
  return (
    <div className="flex flex-col gap-xs">
      <label htmlFor={selectId} className="text-label-md text-ink">
        {label}
      </label>
      <select
        id={selectId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${selectId}-msg` : undefined}
        className={cn(fieldControlClasses, error ? 'border-brick' : 'border-border-strong', className)}
        {...rest}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {error ? (
        <p id={`${selectId}-msg`} className="text-label-sm text-brick-text">
          {error}
        </p>
      ) : null}
    </div>
  );
}
