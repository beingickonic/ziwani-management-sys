import { formatKsh, type DeliveryZoneItem } from '@ziwani/shared';
import { ChevronDown } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Panel } from '../../../components';
import { siteConfig } from '../../../lib/siteConfig';

function deliveryModeLabel(mode: string | undefined): string | null {
  if (mode === 'PARCEL') return 'Parcel to a stage';
  if (mode === 'BODA') return 'Boda to your door';
  return null;
}

interface DeliveryAreasSectionProps {
  open: boolean;
  onToggle: () => void;
  isLoading: boolean;
  zones: DeliveryZoneItem[];
}

export function DeliveryAreasSection({
  open,
  onToggle,
  isLoading,
  zones,
}: DeliveryAreasSectionProps) {
  return (
    <Panel flush>
      <button
        type="button"
        aria-expanded={open}
        aria-controls="where-we-deliver-panel"
        onClick={onToggle}
        className="flex min-h-[48px] w-full items-center justify-between gap-md px-md py-sm text-left text-body-medium font-semibold text-ink hover:bg-surface-subtle"
      >
        <span>Where we deliver</span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-ink-muted transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>
      {open ? (
        <div id="where-we-deliver-panel" className="border-t border-border p-md">
          <div className="mb-md flex flex-wrap items-center justify-between gap-sm">
            <p className="text-body-sm text-ink-muted">
              Farm pickup is available at {siteConfig.farmName}, {siteConfig.location}.
            </p>
            <Link
              to="/home/support"
              className="inline-flex min-h-[44px] items-center text-label-md text-pine underline"
            >
              Delivery and pickup FAQs
            </Link>
          </div>
          {isLoading ? (
            <p className="text-body-sm text-ink-muted">Loading delivery zones...</p>
          ) : zones.length === 0 ? (
            <p className="text-body-sm text-ink-muted">
              No delivery zones with fees are currently available.
            </p>
          ) : (
            <ul className="grid grid-cols-1 gap-sm sm:grid-cols-2 lg:grid-cols-3">
              {zones.map((zone) => (
                <li key={zone.id} className="rounded-control border border-border bg-paper p-md">
                  <div className="flex items-start justify-between gap-sm">
                    <p className="text-body-medium text-ink">{zone.name}</p>
                    <span className="shrink-0 text-body-md font-semibold tabular-nums text-pine">
                      {formatKsh(zone.feeMinor!)}
                    </span>
                  </div>
                  {deliveryModeLabel(zone.deliveryMode) ? (
                    <p className="mt-xs text-label-sm text-ink-muted">
                      {deliveryModeLabel(zone.deliveryMode)}
                    </p>
                  ) : null}
                  {zone.description ? (
                    <p className="mt-xs text-body-sm text-ink-muted">{zone.description}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </Panel>
  );
}
