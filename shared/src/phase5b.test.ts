import { describe, expect, it } from 'vitest';
import {
  FINANCE_SOURCE_TYPES,
  SUPPLIER_DEFAULT_FINANCE_CATEGORY,
} from './constants';
import {
  createSupplierDeliverySchema,
  createSupplierPaymentSchema,
  createSupplierSchema,
  normalizeSupplierName,
  normalizeSupplierPhone,
  supplierStatementQuerySchema,
} from './validators';

describe('Phase 5B shared suppliers helpers and validation', () => {
  it('includes SUPPLIER_PAYMENT in FINANCE_SOURCE_TYPES', () => {
    expect(FINANCE_SOURCE_TYPES).toContain('ORDER_PAYMENT');
    expect(FINANCE_SOURCE_TYPES).toContain('SUPPLIER_PAYMENT');
  });

  it('maps each supplier category to the approved default expense finance category', () => {
    expect(SUPPLIER_DEFAULT_FINANCE_CATEGORY).toEqual({
      FEED: 'Feed purchases',
      MEDICATION: 'Medication and vaccines',
      EQUIPMENT: 'Equipment and repairs',
      CHICKS: 'Other expenses',
      OTHER: 'Other expenses',
    });
  });

  it('normalizeSupplierName trims, collapses repeated spaces, and lowercases', () => {
    expect(normalizeSupplierName('  Meru   Feeds   LTD  ')).toBe('meru feeds ltd');
  });

  it('normalizeSupplierPhone normalises Kenyan mobile numbers and preserves valid plain 7-15 digit numbers', () => {
    expect(normalizeSupplierPhone('0712 345 678')).toBe('254712345678');
    expect(normalizeSupplierPhone('+254712345678')).toBe('254712345678');
    expect(normalizeSupplierPhone('0112345678')).toBe('254112345678');
    expect(normalizeSupplierPhone('06431234')).toBe('06431234');
    expect(normalizeSupplierPhone('+441234567890')).toBe('+441234567890');
    expect(normalizeSupplierPhone('12345')).toBeNull();
    expect(normalizeSupplierPhone('abc1234567')).toBeNull();
  });

  it('validates supplier phone and email on createSupplierSchema', () => {
    const ok = createSupplierSchema.safeParse({
      name: 'Highland Feeds',
      category: 'FEED',
      phone: '0722 111 222',
      email: 'Sales@Highland.co.ke',
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.phone).toBe('254722111222');
      expect(ok.data.email).toBe('sales@highland.co.ke');
    }

    const bad = createSupplierSchema.safeParse({
      name: 'Highland Feeds',
      category: 'FEED',
      phone: 'bad-phone',
    });
    expect(bad.success).toBe(false);
  });

  it('validates delivery rating bounds (1..5) and positive amountMinor', () => {
    expect(
      createSupplierDeliverySchema.safeParse({
        deliveryDate: '2026-12-10',
        description: '50 bags layers mash',
        amountMinor: 1000,
        rating: 5,
      }).success,
    ).toBe(true);

    expect(
      createSupplierDeliverySchema.safeParse({
        deliveryDate: '2026-12-10',
        description: '50 bags layers mash',
        amountMinor: 1000,
        rating: 0,
      }).success,
    ).toBe(false);

    expect(
      createSupplierDeliverySchema.safeParse({
        deliveryDate: '2026-12-10',
        description: '50 bags layers mash',
        amountMinor: 1000,
        rating: 6,
      }).success,
    ).toBe(false);

    expect(
      createSupplierDeliverySchema.safeParse({
        deliveryDate: '2026-12-10',
        description: '50 bags layers mash',
        amountMinor: 0,
      }).success,
    ).toBe(false);
  });

  it('validates payment methods, positive amountMinor, and statement date ordering', () => {
    expect(
      createSupplierPaymentSchema.safeParse({
        paymentDate: '2026-12-10',
        amountMinor: 5000,
        method: 'MPESA',
      }).success,
    ).toBe(true);

    expect(
      createSupplierPaymentSchema.safeParse({
        paymentDate: '2026-12-10',
        amountMinor: -100,
        method: 'CASH',
      }).success,
    ).toBe(false);

    expect(
      supplierStatementQuerySchema.safeParse({ from: '2026-12-20', to: '2026-12-10' }).success,
    ).toBe(false);
  });
});
