import { CURRENCY_LABEL, MINOR_UNITS_PER_SHILLING } from './constants.js';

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

/**
 * Convert a KSh decimal string or number (e.g. "123.45", "19.995") to integer minor units,
 * using exact decimal parsing and half-up rounding to avoid IEEE-754 drift.
 */
export function kshInputToMinor(input: string | number): number {
  const raw = typeof input === 'number' ? String(input) : input.trim().replace(/,/g, '');
  if (!/^-?\d+(?:\.\d+)?$/.test(raw)) {
    throw new RangeError('Enter a valid KSh amount');
  }
  const negative = raw.startsWith('-');
  const unsigned = negative ? raw.slice(1) : raw;
  const [wholePart = '0', fracPart = ''] = unsigned.split('.');
  const padded = `${fracPart}000`;
  const centsTwo = Number(padded.slice(0, 2));
  const thirdDigit = Number(padded[2] ?? '0');
  const roundedCents = thirdDigit >= 5 ? centsTwo + 1 : centsTwo;
  const minor = Number(wholePart) * MINOR_UNITS_PER_SHILLING + roundedCents;
  const signed = negative ? -minor : minor;
  if (!Number.isSafeInteger(signed)) {
    throw new RangeError('Amount is too large');
  }
  return signed;
}
