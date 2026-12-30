import { ChevronDown } from 'lucide-react';
import { Panel } from '../../../components';
import { siteConfig } from '../../../lib/siteConfig';

interface HowOrderingWorksSectionProps {
  open: boolean;
  onToggle: () => void;
}

export function HowOrderingWorksSection({ open, onToggle }: HowOrderingWorksSectionProps) {
  return (
    <Panel flush>
      <button
        type="button"
        aria-expanded={open}
        aria-controls="how-ordering-works-panel"
        onClick={onToggle}
        className="flex min-h-[48px] w-full items-center justify-between gap-md px-md py-sm text-left text-body-medium font-semibold text-ink hover:bg-surface-subtle"
      >
        <span>How ordering works</span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-ink-muted transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>
      {open ? (
        <ol
          id="how-ordering-works-panel"
          className="grid grid-cols-1 gap-md border-t border-border p-md text-body-md text-ink-muted sm:grid-cols-2 lg:grid-cols-4"
        >
          <li>
            <p className="font-semibold text-ink">1. Browse and add to cart</p>
            <p className="mt-xs text-body-sm">Pick eggs or poultry products and choose your quantities.</p>
          </li>
          <li>
            <p className="font-semibold text-ink">2. Place your order</p>
            <p className="mt-xs text-body-sm">Choose farm pickup or a delivery zone and submit your order.</p>
          </li>
          <li>
            <p className="font-semibold text-ink">3. Pay via {siteConfig.paymentMethodLabel}</p>
            <p className="mt-xs text-body-sm">Send payment and enter your M-Pesa code on your order page.</p>
          </li>
          <li>
            <p className="font-semibold text-ink">4. Confirm and receive</p>
            <p className="mt-xs text-body-sm">The farm verifies payment, prepares your order, and dispatches or readies pickup.</p>
          </li>
        </ol>
      ) : null}
    </Panel>
  );
}
