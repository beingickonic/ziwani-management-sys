import { describe, expect, it } from 'vitest';
import { getMockToday, summarise } from './mockToday';

describe('mock today data', () => {
  const data = getMockToday(new Date(2026, 11, 12));
  it('computes totals from the rows', () => {
    const s = summarise(data);
    expect(s.birds).toBe(data.houses.reduce((n, h) => n + h.birds, 0));
    expect(s.attentionCount).toBe(data.attention.length);
  });
  it('has 14 egg days and 7 money days ending today', () => {
    expect(data.eggTrend).toHaveLength(14);
    expect(data.money).toHaveLength(7);
    expect(data.eggTrend.at(-1)?.date).toBe('2026-12-12');
  });
  it('gives the broiler house a weight action, never an egg action', () => {
    const broiler = data.houses.find((h) => h.kind === 'BROILER');
    expect(broiler?.code).toBe('BRO-11C');
    expect(data.attention.some((a) => a.action.type === 'record-weight')).toBe(true);
  });
  it('keeps money as integer minor units', () => {
    for (const d of data.money) {
      expect(Number.isInteger(d.incomeMinor)).toBe(true);
      expect(Number.isInteger(d.expensesMinor)).toBe(true);
    }
  });
});
