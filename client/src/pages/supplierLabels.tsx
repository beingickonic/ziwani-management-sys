import type { SupplierCategory, SupplierPaymentMethod } from '@ziwani/shared';
import { Star } from 'lucide-react';

export const SUPPLIER_CATEGORY_LABEL: Record<SupplierCategory, string> = {
  FEED: 'Feed',
  MEDICATION: 'Medication',
  EQUIPMENT: 'Equipment',
  CHICKS: 'Chicks',
  OTHER: 'Other',
};

export const SUPPLIER_METHOD_LABEL: Record<SupplierPaymentMethod, string> = {
  CASH: 'Cash',
  MPESA: 'M-Pesa',
  BANK: 'Bank',
};

const NAIROBI_DATE_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Nairobi',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function todayNairobiDate(): string {
  return NAIROBI_DATE_FMT.format(new Date());
}

export function currentNairobiMonthStart(): string {
  return `${todayNairobiDate().slice(0, 7)}-01`;
}

export function RatingStars({
  value,
  count,
  emptyText = 'No ratings',
}: {
  value: number | null;
  count?: number;
  emptyText?: string;
}) {
  if (value === null) {
    return <span className="text-body-sm text-ink-muted">{emptyText}</span>;
  }
  const filled = Math.round(value);
  return (
    <span className="inline-flex items-center gap-xs whitespace-nowrap" aria-label={`Rating ${value.toFixed(1)} out of 5`}>
      <span className="inline-flex items-center">
        {[1, 2, 3, 4, 5].map((n) => (
          <Star
            key={n}
            className={n <= filled ? 'h-3.5 w-3.5 fill-pine text-pine' : 'h-3.5 w-3.5 text-border-strong'}
            aria-hidden="true"
          />
        ))}
      </span>
      <span className="text-body-sm font-medium tabular-nums text-ink">{value.toFixed(1)}</span>
      {count !== undefined ? <span className="text-label-sm text-ink-muted">({count})</span> : null}
    </span>
  );
}
