import { describe, expect, it } from 'vitest';
import { formatKsh, shillingsToMinor } from './money';

describe('formatKsh', () => {
  it('formats whole shillings', () => {
    expect(formatKsh(123400)).toBe('KSh 1,234');
  });
  it('shows cents when present', () => {
    expect(formatKsh(123450)).toBe('KSh 1,234.50');
    expect(formatKsh(5)).toBe('KSh 0.05');
  });
  it('handles zero and negatives', () => {
    expect(formatKsh(0)).toBe('KSh 0');
    expect(formatKsh(-250000)).toBe('-KSh 2,500');
  });
  it('rejects non-integers', () => {
    expect(() => formatKsh(10.5)).toThrow(RangeError);
  });
  it('converts shillings to minor units', () => {
    expect(shillingsToMinor(12)).toBe(1200);
  });
});
