import { describe, expect, it } from 'vitest';
import { createFinanceEntrySchema, kshInputToMinor } from './index';

describe('Phase 5A Finance shared helpers & validation', () => {
  it('converts KSh decimal inputs to integer minor units with exact half-up rounding', () => {
    expect(kshInputToMinor('500')).toBe(50000);
    expect(kshInputToMinor('123.45')).toBe(12345);
    expect(kshInputToMinor('19.995')).toBe(2000);
    expect(kshInputToMinor('1.005')).toBe(101);
    expect(kshInputToMinor('0.01')).toBe(1);
    expect(() => kshInputToMinor('abc')).toThrow();
  });

  it('rejects zero and negative amountMinor in createFinanceEntrySchema', () => {
    expect(
      createFinanceEntrySchema.safeParse({
        entryDate: '2026-12-15',
        type: 'EXPENSE',
        categoryId: 1,
        amountMinor: 0,
        description: 'Zero amount',
      }).success,
    ).toBe(false);

    expect(
      createFinanceEntrySchema.safeParse({
        entryDate: '2026-12-15',
        type: 'EXPENSE',
        categoryId: 1,
        amountMinor: -100,
        description: 'Negative amount',
      }).success,
    ).toBe(false);
  });
});
