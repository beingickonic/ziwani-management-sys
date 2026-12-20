import type { FlockPurpose, PoultryType } from './constants.js';

export function isLayingEligible(poultryType: PoultryType, purpose: FlockPurpose | null): boolean {
  if (purpose === 'EGG_PRODUCTION' || purpose === 'DUAL_PURPOSE') return true;
  if (purpose === 'MEAT') return false;
  return poultryType === 'LAYER' || poultryType === 'KIENYEJI';
}

export function computeLayingRatePct(
  totalEggs: number,
  liveBirds: number,
  poultryType: PoultryType,
  purpose: FlockPurpose | null,
): number | null {
  if (!isLayingEligible(poultryType, purpose) || liveBirds <= 0) return null;
  return Math.round((totalEggs / liveBirds) * 1000) / 10;
}

export function convertEggsToUnit(
  totalEggs: number,
  eggsPerUnit: number,
): { fullUnits: number; remainderEggs: number } {
  if (!Number.isInteger(eggsPerUnit) || eggsPerUnit < 1) {
    throw new Error('eggsPerUnit must be a positive integer.');
  }
  if (!Number.isInteger(totalEggs) || totalEggs < 0) {
    throw new Error('totalEggs must be a non-negative integer.');
  }
  return {
    fullUnits: Math.floor(totalEggs / eggsPerUnit),
    remainderEggs: totalEggs % eggsPerUnit,
  };
}

export function convertUnitsToEggs(units: number, eggsPerUnit: number): number {
  if (!Number.isInteger(eggsPerUnit) || eggsPerUnit < 1) {
    throw new Error('eggsPerUnit must be a positive integer.');
  }
  if (!Number.isInteger(units) || units < 0) {
    throw new Error('units must be a non-negative integer.');
  }
  return units * eggsPerUnit;
}
