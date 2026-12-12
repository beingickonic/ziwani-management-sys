import type { ComponentProps } from 'react';
import { cn } from '../lib/cn';

export type ButtonVariant = 'primary' | 'secondary' | 'accent';

const base =
  'inline-flex items-center justify-center gap-sm whitespace-nowrap rounded-control px-4 py-2 text-label-md font-label transition-colors duration-state-change disabled:cursor-not-allowed disabled:opacity-60 min-h-[40px]';

const variants: Record<ButtonVariant, string> = {
  primary: 'bg-pine text-on-primary hover:bg-pine-hover',
  secondary: 'bg-white text-ink border border-border hover:bg-surface-subtle',
  accent: 'bg-grain-amber text-on-warning hover:bg-[#d29512]',
};

/** Class string so links can look like buttons. */
export function buttonClasses(variant: ButtonVariant = 'primary', className?: string): string {
  return cn(base, variants[variant], className);
}

interface ButtonProps extends ComponentProps<'button'> {
  variant?: ButtonVariant;
}

export function Button({ variant = 'primary', className, type = 'button', ...rest }: ButtonProps) {
  return <button type={type} className={buttonClasses(variant, className)} {...rest} />;
}
