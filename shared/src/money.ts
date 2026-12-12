import { CURRENCY_LABEL, MINOR_UNITS_PER_SHILLING } from './constants';

/**
 * Format an integer amount of minor units (cents) as "KSh 1,234" or "KSh 1,234.50".
 * Uses integer arithmetic only, so no floating-point rounding is involved.
 */
export function formatKsh(minorUnits: number): string {
  if (!Number.isSafeInteger(minorUnits)) {
    throw new RangeError('Money must be an integer number of minor units');
  }
  const negative = minorUnits < 0;
  const abs = Math.abs(minorUnits);
  const shillings = Math.trunc(abs / MINOR_UNITS_PER_SHILLING);
  const cents = abs % MINOR_UNITS_PER_SHILLING;
  const whole = new Intl.NumberFormat('en-KE', { maximumFractionDigits: 0 }).format(shillings);
  const fraction = cents === 0 ? '' : `.${String(cents).padStart(2, '0')}`;
  return `${negative ? '-' : ''}${CURRENCY_LABEL} ${whole}${fraction}`;
}

/** Convert whole shillings to minor units. */
export function shillingsToMinor(shillings: number): number {
  if (!Number.isSafeInteger(shillings)) throw new RangeError('Shillings must be an integer');
  return shillings * MINOR_UNITS_PER_SHILLING;
}
