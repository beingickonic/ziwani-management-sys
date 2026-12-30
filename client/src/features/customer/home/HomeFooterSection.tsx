import { Link } from 'react-router-dom';
import { CustomerContactBlock } from '../CustomerContactBlock';

/** Slim one-line support footer replacing the large Questions or support panel. */
export function HomeFooterSection() {
  return (
    <footer className="flex flex-wrap items-center justify-between gap-x-lg gap-y-xs border-t border-border pt-md text-body-sm text-ink-muted">
      <CustomerContactBlock />
      <Link
        to="/home/support"
        className="inline-flex min-h-[44px] items-center text-label-md font-medium text-pine underline"
      >
        Help and support
      </Link>
    </footer>
  );
}
