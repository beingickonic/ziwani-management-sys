export const GRAMS_PER_KG = 1000;

export function hasAtMostThreeDecimals(val: number): boolean {
  return Number.isFinite(val) && Math.abs(val * GRAMS_PER_KG - Math.round(val * GRAMS_PER_KG)) < 1e-6;
}

export function kgToGrams(kg: number): number {
  if (!hasAtMostThreeDecimals(kg)) {
    throw new Error('Feed quantity in kg must be finite with at most 3 decimal places.');
  }
  return Math.round(kg * GRAMS_PER_KG);
}

export function gramsToKg(grams: number): number {
  if (!Number.isInteger(grams)) {
    throw new Error('Grams must be an integer.');
  }
  return grams / GRAMS_PER_KG;
}

export function formatKg(grams: number): string {
  const kg = grams / GRAMS_PER_KG;
  const formatted = new Intl.NumberFormat('en-KE', {
    minimumFractionDigits: Number.isInteger(kg) ? 0 : 1,
    maximumFractionDigits: 3,
  }).format(kg);
  return `${formatted} kg`;
}
