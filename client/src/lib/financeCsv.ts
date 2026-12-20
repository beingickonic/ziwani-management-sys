import type { FinanceEntryRecord } from '@ziwani/shared';

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeCsvCell(rawValue: string | number | boolean | null | undefined): string {
  const str = rawValue === null || rawValue === undefined ? '' : String(rawValue);
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  const escaped = safe.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function formatMinorAsKshPlain(minorUnits: number): string {
  const negative = minorUnits < 0;
  const abs = Math.abs(minorUnits);
  const shillings = Math.trunc(abs / 100);
  const cents = abs % 100;
  const base = cents === 0 ? String(shillings) : `${shillings}.${String(cents).padStart(2, '0')}`;
  return `${negative ? '-' : ''}${base}`;
}

export function buildFinanceCsv(entries: readonly FinanceEntryRecord[]): string {
  const header = ['date', 'type', 'category', 'description', 'amount (KSh)', 'source', 'status', 'voided']
    .map(escapeCsvCell)
    .join(',');

  const lines = entries.map((e) => {
    const sourceLabel =
      e.sourceType === 'ORDER_PAYMENT'
        ? 'Order payment'
        : e.sourceType === 'SUPPLIER_PAYMENT'
          ? 'Supplier payment'
          : 'Manual';
    const statusLabel = e.voidedAt ? 'Voided' : 'Active';
    const voidedInfo = e.voidedAt ? `${e.voidedAt}${e.voidReason ? ` (${e.voidReason})` : ''}` : 'No';
    return [
      e.nairobiDate,
      e.type,
      e.categoryName,
      e.description,
      formatMinorAsKshPlain(e.amountMinor),
      sourceLabel,
      statusLabel,
      voidedInfo,
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return [header, ...lines].join('\r\n');
}

export function downloadFinanceCsv(entries: readonly FinanceEntryRecord[], filename: string): void {
  const csv = buildFinanceCsv(entries);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
