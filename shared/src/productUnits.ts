import type { ProductAvailabilityStatus } from './constants.js';

export const MAX_SAFE_PRODUCT_UNITS = 10_000_000;

const HTTPS_URL_PATTERN = /^https:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?(?:\/[^\s]*)?$/;

export function isValidHttpsImageUrl(raw: string): boolean {
  if (!raw || raw.length > 500 || /\s/.test(raw)) return false;
  if (!HTTPS_URL_PATTERN.test(raw)) return false;
  const hostPort = raw.slice('https://'.length).split('/')[0] ?? '';
  const host = hostPort.split(':')[0] ?? '';
  return host.length > 0 && !host.startsWith('.') && !host.endsWith('.') && host.includes('.');
}

export function computeProductAvailabilityStatus(
  availableUnits: number,
  lowStockThresholdUnits: number | null,
): ProductAvailabilityStatus {
  if (!Number.isInteger(availableUnits) || availableUnits <= 0) return 'OUT_OF_STOCK';
  if (lowStockThresholdUnits !== null && availableUnits <= lowStockThresholdUnits) return 'LOW_STOCK';
  return 'IN_STOCK';
}

export function computeBaseUnitsForSaleUnits(saleUnits: number, baseUnitsPerSaleUnit: number): number {
  if (!Number.isInteger(saleUnits) || saleUnits <= 0) {
    throw new Error('Sale units must be a positive integer.');
  }
  if (!Number.isInteger(baseUnitsPerSaleUnit) || baseUnitsPerSaleUnit <= 0) {
    throw new Error('Base units per sale unit must be a positive integer.');
  }
  const total = saleUnits * baseUnitsPerSaleUnit;
  if (!Number.isSafeInteger(total) || total > MAX_SAFE_PRODUCT_UNITS) {
    throw new Error(`Total converted base units (${total}) exceeds maximum safe limit (${MAX_SAFE_PRODUCT_UNITS}).`);
  }
  return total;
}
