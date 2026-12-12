import type { ReactNode } from 'react';

interface EmptyStateProps {
  title: string;
  description?: string;
  action?: ReactNode;
}

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center gap-sm px-lg py-2xl text-center">
      <p className="text-section-title text-ink">{title}</p>
      {description ? <p className="max-w-prose text-body-md text-ink-muted">{description}</p> : null}
      {action ? <div className="mt-sm">{action}</div> : null}
    </div>
  );
}
