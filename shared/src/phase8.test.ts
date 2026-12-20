import { describe, expect, it } from 'vitest';
import { REPORT_SLUGS } from './constants';
import { REPORT_DEFINITIONS } from './reportDefinitions';
import { reportQuerySchema } from './validators';

describe('Phase 8 shared report definitions and validation', () => {
  it('REPORT_SLUGS contains all seven approved report slugs', () => {
    expect([...REPORT_SLUGS]).toEqual([
      'egg-production',
      'mortality',
      'flock-performance',
      'sales',
      'finance-pnl',
      'suppliers',
      'feed-use',
    ]);
  });

  it('REPORT_DEFINITIONS provides metadata, formulas, limitations, and cannotTellYou for every report', () => {
    for (const slug of REPORT_SLUGS) {
      const def = REPORT_DEFINITIONS[slug];
      expect(def.slug).toBe(slug);
      expect(def.title.length).toBeGreaterThan(2);
      expect(def.summary.length).toBeGreaterThan(10);
      expect(def.metrics.length).toBeGreaterThanOrEqual(3);
      expect(def.limitations.length).toBeGreaterThanOrEqual(1);
      expect(def.cannotTellYou.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('reportQuerySchema parses dates, flockId, and compare flags', () => {
    const parsed = reportQuerySchema.parse({
      from: '2026-12-01',
      to: '2026-12-20',
      flockId: '4',
      compare: 'true',
    });
    expect(parsed).toEqual({
      from: '2026-12-01',
      to: '2026-12-20',
      flockId: 4,
      compare: true,
    });
  });
});
