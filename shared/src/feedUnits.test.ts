import { describe, expect, it } from 'vitest';
import { formatKg, gramsToKg, hasAtMostThreeDecimals, kgToGrams } from './feedUnits';

describe('feedUnits helpers', () => {
  it('converts kg to exact integer grams without floating-point drift', () => {
    expect(kgToGrams(50)).toBe(50000);
    expect(kgToGrams(2.5)).toBe(2500);
    expect(kgToGrams(0.125)).toBe(125);
    expect(kgToGrams(-1.25)).toBe(-1250);
    expect(gramsToKg(2500)).toBe(2.5);
    expect(formatKg(50000)).toBe('50 kg');
    expect(formatKg(2500)).toBe('2.5 kg');
    expect(hasAtMostThreeDecimals(1.234)).toBe(true);
    expect(hasAtMostThreeDecimals(1.2345)).toBe(false);
    expect(() => kgToGrams(1.2345)).toThrow();
    expect(() => gramsToKg(1.5)).toThrow();
  });
});
