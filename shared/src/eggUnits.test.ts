import { describe, expect, it } from 'vitest';
import {
  computeLayingRatePct,
  convertEggsToUnit,
  convertUnitsToEggs,
  isLayingEligible,
} from './eggUnits';

describe('eggUnits helpers', () => {
  it('computes packaging conversions accurately without hardcoded tray assumptions', () => {
    expect(convertEggsToUnit(95, 30)).toEqual({ fullUnits: 3, remainderEggs: 5 });
    expect(convertEggsToUnit(95, 24)).toEqual({ fullUnits: 3, remainderEggs: 23 });
    expect(convertEggsToUnit(45, 15)).toEqual({ fullUnits: 3, remainderEggs: 0 });
    expect(convertUnitsToEggs(4, 30)).toBe(120);
    expect(convertUnitsToEggs(4, 24)).toBe(96);
    expect(() => convertEggsToUnit(10, 0)).toThrow();
    expect(() => convertUnitsToEggs(-1, 30)).toThrow();
  });

  it('determines laying eligibility and laying rate accurately', () => {
    expect(isLayingEligible('LAYER', null)).toBe(true);
    expect(isLayingEligible('KIENYEJI', 'DUAL_PURPOSE')).toBe(true);
    expect(isLayingEligible('BROILER', 'MEAT')).toBe(false);
    expect(isLayingEligible('BROILER', null)).toBe(false);

    expect(computeLayingRatePct(450, 500, 'LAYER', 'EGG_PRODUCTION')).toBe(90);
    expect(computeLayingRatePct(100, 0, 'LAYER', 'EGG_PRODUCTION')).toBeNull();
    expect(computeLayingRatePct(50, 200, 'BROILER', 'MEAT')).toBeNull();
  });
});
