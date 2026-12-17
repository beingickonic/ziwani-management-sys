import type { ReactNode } from 'react';

export function AuthAlert({
  title,
  message,
  subtext,
  action,
}: {
  title: string;
  message: string;
  subtext?: string;
  action?: ReactNode;
}) {
  return (
    <div
      role="alert"
      className="animate-auth-alert flex items-start gap-sm rounded-[6px] border border-brick bg-brick-tint px-md py-md text-body-md text-brick-text"
    >
      <svg
        aria-hidden="true"
        className="mt-0.5 h-5 w-5 shrink-0 text-brick"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="12" cy="12" r="10" />
        <line x1="12" y1="8" x2="12" y2="12" />
        <line x1="12" y1="16" x2="12.01" y2="16" />
      </svg>
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-brick-text">{title}</p>
        <p className="mt-0.5 text-body-sm text-brick-text">{message}</p>
        {subtext ? <p className="mt-xs text-label-sm text-ink-muted">{subtext}</p> : null}
        {action ? <div className="mt-sm">{action}</div> : null}
      </div>
    </div>
  );
}
