import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../lib/cn';

interface PanelProps extends Omit<ComponentProps<'section'>, 'title'> {
  title?: ReactNode;
  action?: ReactNode;
  /** Remove inner padding, e.g. for full-width tables. */
  flush?: boolean;
}

/** Flat bordered white panel. No shadow. */
export function Panel({ title, action, flush, className, children, ...rest }: PanelProps) {
  return (
    <section className={cn('rounded-panel border border-border bg-white', className)} {...rest}>
      {title || action ? (
        <header className="flex items-center justify-between gap-md border-b border-border px-lg py-md">
          {title ? <h2 className="text-section-title text-ink">{title}</h2> : <span />}
          {action}
        </header>
      ) : null}
      <div className={cn(!flush && 'p-lg')}>{children}</div>
    </section>
  );
}
