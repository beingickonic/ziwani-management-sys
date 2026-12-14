import type { ReactNode } from 'react';

interface PageHeaderProps {
  title?: string;
  description?: ReactNode;
  actions?: ReactNode;
}

export function PageHeader({ title, description, actions }: PageHeaderProps) {
  return (
    <div className="mb-xl flex flex-col gap-md sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {title ? <h1 className="text-page-title-mobile text-ink sm:text-page-title">{title}</h1> : null}
        {description ? (
          <p className={title ? 'mt-xs text-body-md text-ink-muted' : 'text-body-md text-ink-muted'}>
            {description}
          </p>
        ) : null}
      </div>
      {actions ? <div className="flex min-w-0 flex-wrap items-center gap-sm">{actions}</div> : null}
    </div>
  );
}
