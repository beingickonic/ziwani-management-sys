import type { ComponentProps } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '../lib/cn';

interface IconButtonProps extends Omit<ComponentProps<'button'>, 'children'> {
  icon: LucideIcon;
  /** Required: icon-only buttons need an accessible name. */
  label: string;
  bordered?: boolean;
}

export function IconButton({ icon: Icon, label, bordered = true, className, type = 'button', ...rest }: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        'relative inline-flex h-10 w-10 items-center justify-center rounded-control text-ink transition-colors duration-state-change hover:bg-paper-hover',
        bordered && 'border border-border bg-white hover:bg-surface-subtle',
        className,
      )}
      {...rest}
    >
      <Icon size={18} aria-hidden="true" />
    </button>
  );
}
