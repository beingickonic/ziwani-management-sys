import type {
  ProductAvailabilityStatus,
  ProductBaseUnitType,
  ProductCategory,
  ProductMovementType,
} from '@ziwani/shared';
import type { StatusTone } from '../../components';

export const PRODUCT_CATEGORY_LABEL: Record<ProductCategory, string> = {
  EGGS: 'Eggs',
  POULTRY: 'Poultry',
  MANURE: 'Manure',
  BY_PRODUCT: 'By-product',
  OTHER: 'Other',
};

export const PRODUCT_BASE_UNIT_LABEL: Record<ProductBaseUnitType, string> = {
  EGG_PIECES: 'Egg pieces',
  BIRDS: 'Birds',
  GRAMS: 'Grams',
  UNITS: 'Units',
};

export const PRODUCT_AVAILABILITY_LABEL: Record<ProductAvailabilityStatus, string> = {
  IN_STOCK: 'In stock',
  LOW_STOCK: 'Low stock',
  OUT_OF_STOCK: 'Out of stock',
};

export const PRODUCT_AVAILABILITY_TONE: Record<ProductAvailabilityStatus, StatusTone> = {
  IN_STOCK: 'green',
  LOW_STOCK: 'amber',
  OUT_OF_STOCK: 'grey',
};

export const PRODUCT_MOVEMENT_LABEL: Record<ProductMovementType, string> = {
  ALLOCATE_IN: 'Allocate in',
  DEALLOCATE_OUT: 'Deallocate out',
  ADJUSTMENT: 'Adjustment',
  REVERSAL: 'Reversal',
};

export const PRODUCT_MOVEMENT_TONE: Record<ProductMovementType, StatusTone> = {
  ALLOCATE_IN: 'green',
  DEALLOCATE_OUT: 'amber',
  ADJUSTMENT: 'grey',
  REVERSAL: 'brick',
};

/**
 * Parse a decimal KSh string (e.g. "450", "450.50") into integer minor units (cents)
 * without floating-point multiplication rounding errors. Returns null if invalid.
 */
export function parseKshToMinor(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) return null;
  const [wholeStr, fracStr = ''] = trimmed.split('.');
  const whole = Number(wholeStr);
  const cents = Number(fracStr.padEnd(2, '0'));
  if (!Number.isSafeInteger(whole) || !Number.isSafeInteger(cents)) return null;
  const minor = whole * 100 + cents;
  return Number.isSafeInteger(minor) ? minor : null;
}

/** Convert integer minor units to editable KSh string (e.g. 45000 -> "450", 45050 -> "450.50"). */
export function minorToKshInput(minor: number): string {
  const shillings = Math.trunc(minor / 100);
  const cents = minor % 100;
  return cents === 0 ? String(shillings) : `${shillings}.${String(cents).padStart(2, '0')}`;
}

export function normalizeAllCapsProductName(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return trimmed;
  const hasLetters = /[a-zA-Z]/.test(trimmed);
  if (hasLetters && trimmed === trimmed.toUpperCase() && trimmed !== trimmed.toLowerCase()) {
    return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
  }
  return trimmed;
}

export function createClientIdempotencyKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
