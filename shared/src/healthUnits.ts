import type { MedicationBaseUnit } from './constants.js';

const MILLI_FACTOR = 1000;
export const MAX_MEDICATION_BASE_UNITS = 10_000_000;
export const MAX_SAFE_STOCK_BALANCE_UNITS = 2_147_483_647;

function hasAtMostThreeDecimals(val: number): boolean {
  return Number.isFinite(val) && Math.abs(val * MILLI_FACTOR - Math.round(val * MILLI_FACTOR)) < 1e-6;
}

/**
 * Converts a positive display quantity into canonical integer base units.
 * Only same-dimension metric scale-downs are permitted:
 * - L -> ML (1 L = 1,000 ML)
 * - KG -> G (1 kg = 1,000 G)
 * - G -> MG (1 g = 1,000 MG)
 * Cross-dimension conversions (e.g. MG <-> ML, TABLET <-> CAPSULE, VIAL <-> ML) are rejected.
 * Direct base units must already be positive integers.
 * Post-conversion quantities are capped at MAX_MEDICATION_BASE_UNITS (10,000,000) to remain
 * safely within 32-bit signed PostgreSQL INTEGER bounds.
 */
export function toMedicationBaseUnits(
  quantity: number,
  inputUnit: MedicationBaseUnit,
  targetBaseUnit: MedicationBaseUnit,
): number {
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new Error('Medication quantity must be greater than zero.');
  }
  let baseUnits: number;
  if (inputUnit === 'L' && targetBaseUnit === 'ML') {
    if (!hasAtMostThreeDecimals(quantity)) throw new Error('Litre quantity may have at most 3 decimal places.');
    baseUnits = Math.round(quantity * MILLI_FACTOR);
  } else if (inputUnit === 'KG' && targetBaseUnit === 'G') {
    if (!hasAtMostThreeDecimals(quantity)) throw new Error('Kilogram quantity may have at most 3 decimal places.');
    baseUnits = Math.round(quantity * MILLI_FACTOR);
  } else if (inputUnit === 'G' && targetBaseUnit === 'MG') {
    if (!hasAtMostThreeDecimals(quantity)) throw new Error('Gram quantity may have at most 3 decimal places.');
    baseUnits = Math.round(quantity * MILLI_FACTOR);
  } else if (inputUnit !== targetBaseUnit) {
    throw new Error(`Input unit ${inputUnit} is not compatible with medication base unit ${targetBaseUnit}.`);
  } else {
    if (!Number.isInteger(quantity)) {
      throw new Error(`Quantity in ${targetBaseUnit} must be a whole integer.`);
    }
    baseUnits = quantity;
  }

  if (!Number.isSafeInteger(baseUnits) || baseUnits > MAX_MEDICATION_BASE_UNITS) {
    throw new Error(`Converted quantity (${baseUnits} ${targetBaseUnit}) exceeds maximum limit of ${MAX_MEDICATION_BASE_UNITS}.`);
  }
  return baseUnits;
}

/**
 * Withdrawal calculation semantics:
 * - `endDate` is INCLUSIVE: `endDate = addDays(lastAdministrationDate, withdrawalDays)`.
 * - A flock is restricted on any UTC calendar date D where `D <= endDate`.
 * - A flock becomes eligible on the day AFTER `endDate` (`D > endDate`).
 * - When `withdrawalDays === 0`, returns `null` (no restriction).
 */
export function calculateWithdrawalEndDate(
  lastAdministrationDate: string,
  withdrawalDays: number,
): string | null {
  if (!Number.isInteger(withdrawalDays) || withdrawalDays < 0) {
    throw new Error('Withdrawal days must be a non-negative integer.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(lastAdministrationDate)) {
    throw new Error('Date must be in YYYY-MM-DD format.');
  }
  if (withdrawalDays === 0) return null;

  const dt = new Date(`${lastAdministrationDate}T00:00:00.000Z`);
  if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== lastAdministrationDate) {
    throw new Error('Invalid calendar date.');
  }
  dt.setUTCDate(dt.getUTCDate() + withdrawalDays);
  return dt.toISOString().slice(0, 10);
}

/**
 * Evaluates whether a UTC YYYY-MM-DD checkDate falls within an inclusive withdrawal end date.
 */
export function isDateWithdrawalRestricted(
  checkDate: string,
  inclusiveEndDate: string | null | undefined,
): boolean {
  if (!inclusiveEndDate) return false;
  return checkDate <= inclusiveEndDate;
}
