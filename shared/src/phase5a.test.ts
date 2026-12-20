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

  it('caps amountMinor at PostgreSQL INT4 max (2,147,483,647) in createFinanceEntrySchema', () => {
    expect(
      createFinanceEntrySchema.safeParse({
        entryDate: '2026-12-15',
        type: 'INCOME',
        categoryId: 1,
        amountMinor: 150_000,
        description: 'Typical sale',
      }).success,
    ).toBe(true);

    expect(
      createFinanceEntrySchema.safeParse({
        entryDate: '2026-12-15',
        type: 'INCOME',
        categoryId: 1,
        amountMinor: 2_147_483_647,
        description: 'Max INT4 value',
      }).success,
    ).toBe(true);

    const overMax = createFinanceEntrySchema.safeParse({
      entryDate: '2026-12-15',
      type: 'INCOME',
      categoryId: 1,
      amountMinor: 2_147_483_648,
      description: 'Above INT4 max',
    });
    expect(overMax.success).toBe(false);
    if (!overMax.success) {
      expect(overMax.error.issues[0]?.message).toBe('Amount exceeds maximum limit');
    }
  });
});
