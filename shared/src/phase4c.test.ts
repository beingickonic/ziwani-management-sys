import { describe, expect, it } from 'vitest';
import {
  cartUpsertItemSchema,
  computeReservationExpiresAt,
  computeUnreservedSellableUnits,
  createDeliveryZoneSchema,
  createOrderSchema,
  createRefundSchema,
  DELIVERY_STATUSES,
  deriveOrderPaymentStatus,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  recordDeliveryProofSchema,
  recordPaymentAttemptSchema,
  REFUND_STATUSES,
  STOCK_RESERVATION_STATUSES,
} from './index';

describe('Phase 4C.1 shared ordering, payment & reservation validation', () => {
  it('exposes approved order, payment, reservation, refund, and delivery enums', () => {
    expect(ORDER_STATUSES).toEqual([
      'PENDING_PAYMENT',
      'CONFIRMED',
      'PREPARING',
      'READY_FOR_DISPATCH',
      'DISPATCHED',
      'DELIVERED',
      'COMPLETED',
      'EXPIRED',
      'CANCELLED',
      'REFUNDED',
    ]);
    expect(PAYMENT_STATUSES).toEqual(['UNPAID', 'PARTIALLY_PAID', 'PAID', 'PARTIALLY_REFUNDED', 'REFUNDED']);
    expect(STOCK_RESERVATION_STATUSES).toEqual(['ACTIVE', 'RELEASED', 'FULFILLED', 'EXPIRED']);
    expect(REFUND_STATUSES).toEqual(['REQUESTED', 'APPROVED', 'PROCESSED', 'FAILED']);
    expect(DELIVERY_STATUSES).toEqual([
      'PENDING',
      'ASSIGNED',
      'ON_ROUTE',
      'DELIVERED',
      'FAILED',
      'HANDED_TO_CARRIER',
      'COLLECTED',
      'PROBLEM',
      'CANCELLED',
    ]);
  });

  it('computes payment-method-specific reservation TTLs accurately', () => {
    const base = new Date('2026-12-14T10:00:00.000Z');
    expect(computeReservationExpiresAt('MPESA_STK', 'FARM_DELIVERY', base)?.toISOString()).toBe(
      '2026-12-14T10:45:00.000Z',
    );
    expect(computeReservationExpiresAt('MPESA_MANUAL', 'FARM_DELIVERY', base)?.toISOString()).toBe(
      '2026-12-15T10:00:00.000Z',
    );
    expect(computeReservationExpiresAt('BANK_TRANSFER', 'FARM_COLLECTION', base)?.toISOString()).toBe(
      '2026-12-15T10:00:00.000Z',
    );
    expect(computeReservationExpiresAt('CASH', 'FARM_COLLECTION', base)?.toISOString()).toBe(
      '2026-12-15T10:00:00.000Z',
    );
    expect(computeReservationExpiresAt('CASH', 'FARM_DELIVERY', base)).toBeNull();
  });

  it('derives Order.paymentStatus strictly from verified payments and processed refunds', () => {
    expect(deriveOrderPaymentStatus(10000, 0, 0)).toBe('UNPAID');
    expect(deriveOrderPaymentStatus(10000, 4000, 0)).toBe('PARTIALLY_PAID');
    expect(deriveOrderPaymentStatus(10000, 10000, 0)).toBe('PAID');
    expect(deriveOrderPaymentStatus(10000, 10000, 3000)).toBe('PARTIALLY_REFUNDED');
    expect(deriveOrderPaymentStatus(10000, 10000, 10000)).toBe('REFUNDED');
    expect(() => deriveOrderPaymentStatus(10000, 5000, 6000)).toThrow();
  });

  it('enforces reservation quantity invariants', () => {
    expect(computeUnreservedSellableUnits(50, 12)).toBe(38);
    expect(computeUnreservedSellableUnits(10, 10)).toBe(0);
    expect(() => computeUnreservedSellableUnits(10, 11)).toThrow();
    expect(() => computeUnreservedSellableUnits(-1, 0)).toThrow();
  });

  it('validates cart, delivery zone, order, payment, refund, and delivery proof inputs and rejects tampered fields', () => {
    expect(cartUpsertItemSchema.safeParse({ productId: 1, quantityUnits: 3 }).success).toBe(true);
    expect(cartUpsertItemSchema.safeParse({ productId: 1, quantityUnits: 1.5 }).success).toBe(false);
    expect(cartUpsertItemSchema.safeParse({ productId: 1, quantityUnits: 0 }).success).toBe(false);

    expect(createDeliveryZoneSchema.safeParse({ name: 'Meru Town', feeMinor: 20000 }).success).toBe(true);
    expect(createDeliveryZoneSchema.safeParse({ name: 'Meru Town', feeMinor: 200.5 }).success).toBe(false);

    expect(
      createOrderSchema.safeParse({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_STK',
        idempotencyKey: 'order-idem-1',
      }).success,
    ).toBe(true);

    // Farm delivery requires zone, address, phone
    expect(
      createOrderSchema.safeParse({
        fulfilmentMethod: 'FARM_DELIVERY',
        paymentMethod: 'MPESA_STK',
        idempotencyKey: 'order-idem-2',
      }).success,
    ).toBe(false);

    // Rejects malicious client-supplied trusted fields
    expect(
      createOrderSchema.safeParse({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_STK',
        idempotencyKey: 'order-idem-3',
        status: 'CONFIRMED',
        paymentStatus: 'PAID',
        totalMinor: 1,
      }).success,
    ).toBe(false);

    expect(
      recordPaymentAttemptSchema.safeParse({
        method: 'MPESA_MANUAL',
        amountMinor: 45000,
        idempotencyKey: 'pay-idem-1',
        status: 'VERIFIED',
      }).success,
    ).toBe(false);

    expect(
      createRefundSchema.safeParse({
        paymentTransactionId: 5,
        amountMinor: 10000,
        reason: 'Damaged tray',
        idempotencyKey: 'ref-idem-1',
      }).success,
    ).toBe(true);

    expect(
      recordDeliveryProofSchema.safeParse({
        recipientName: 'Jane Wanjiku',
        deliveredAt: '2026-12-14',
        proofNotes: 'Left at gate',
      }).success,
    ).toBe(true);
  });
});
