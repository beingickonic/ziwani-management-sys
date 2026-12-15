import { describe, expect, it, vi } from 'vitest';
import { validateSiteConfigForBuild } from './checkSiteConfig';

describe('validateSiteConfigForBuild', () => {
  it('prints a warning when placeholders exist and REQUIRE_REAL_CONFIG is false', () => {
    const warn = vi.fn();
    const res = validateSiteConfigForBuild(
      { mpesaAccountName: '[M-PESA REGISTERED NAME]', phone: '0728 097 596' },
      false,
      warn,
    );
    expect(res).toEqual(['mpesaAccountName: [M-PESA REGISTERED NAME]']);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain('[M-PESA REGISTERED NAME]');
  });

  it('throws an error when placeholders exist and REQUIRE_REAL_CONFIG=true', () => {
    const warn = vi.fn();
    expect(() =>
      validateSiteConfigForBuild({ email: '[FARM EMAIL PLACEHOLDER]' }, true, warn),
    ).toThrow(/REQUIRE_REAL_CONFIG=true/);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('passes silently when no placeholders exist', () => {
    const warn = vi.fn();
    const res = validateSiteConfigForBuild(
      { phone: '0728 097 596', email: 'farm@ziwani.co.ke', mpesaAccountName: 'Ziwani Poultry Farm' },
      true,
      warn,
    );
    expect(res).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });
});
