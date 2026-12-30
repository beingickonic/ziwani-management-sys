import { Link } from 'react-router-dom';
import { siteConfig } from '../../../lib/siteConfig';

function firstNameOf(fullName: string): string {
  const trimmed = fullName.trim();
  return trimmed.split(/\s+/)[0] || trimmed;
}

interface GreetingSectionProps {
  fullName: string;
  hasOrders: boolean;
}

export function GreetingSection({ fullName, hasOrders }: GreetingSectionProps) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-md">
      <div>
        <h1 className="text-page-title font-bold text-pine">Hello, {firstNameOf(fullName)}</h1>
        <p className="mt-xs text-body-md text-ink-muted">
          {siteConfig.farmName}, {siteConfig.location}
        </p>
      </div>
      {hasOrders ? (
        <Link
          to="/home/orders"
          className="inline-flex min-h-[44px] items-center justify-center rounded-control border border-border bg-white px-4 py-2 text-label-md font-semibold text-ink transition-colors hover:bg-surface-subtle"
        >
          View orders
        </Link>
      ) : null}
    </div>
  );
}
