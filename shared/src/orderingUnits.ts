import type { FulfilmentMethod, PaymentMethod, PaymentStatus } from './constants.js';

export const MPESA_STK_TTL_MINUTES = 45;
export const MANUAL_VERIFICATION_TTL_MINUTES = 24 * 60;

/**
 * Compute reservation expiry timestamp according to approved Phase 4C payment & fulfilment policy:
 * - MPESA_STK: 45 minutes
 * - MPESA_MANUAL / BANK_TRANSFER: 24 hours
 * - FARM_COLLECTION + CASH (pay-on-pickup): 24 hours
 * - FARM_DELIVERY + CASH (approved COD): null (held until dispatch handover or cancellation)
 */
export function computeReservationExpiresAt(
  paymentMethod: PaymentMethod,
  fulfilmentMethod: FulfilmentMethod,
  fromDate: Date = new Date(),
): Date | null {
  if (paymentMethod === 'MPESA_STK') {
    return new Date(fromDate.getTime() + MPESA_STK_TTL_MINUTES * 60_000);
  }
  if (paymentMethod === 'CASH' && fulfilmentMethod === 'FARM_DELIVERY') {
    return null;
  }
  return new Date(fromDate.getTime() + MANUAL_VERIFICATION_TTL_MINUTES * 60_000);
}

/**
 * Derive Order.paymentStatus strictly from verified payment transactions and processed refunds.
 */
export function deriveOrderPaymentStatus(
  totalMinor: number,
  verifiedPaidMinor: number,
  processedRefundMinor: number,
): PaymentStatus {
  if (!Number.isSafeInteger(totalMinor) || totalMinor <= 0) {
    throw new RangeError('Order totalMinor must be a positive integer.');
  }
  if (!Number.isSafeInteger(verifiedPaidMinor) || verifiedPaidMinor < 0) {
    throw new RangeError('verifiedPaidMinor must be a non-negative integer.');
  }
  if (!Number.isSafeInteger(processedRefundMinor) || processedRefundMinor < 0) {
    throw new RangeError('processedRefundMinor must be a non-negative integer.');
  }
  if (processedRefundMinor > verifiedPaidMinor) {
    throw new RangeError('processedRefundMinor cannot exceed verifiedPaidMinor.');
  }

  if (verifiedPaidMinor === 0) return 'UNPAID';
  if (processedRefundMinor > 0) {
    return processedRefundMinor >= verifiedPaidMinor ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
  }
  return verifiedPaidMinor >= totalMinor ? 'PAID' : 'PARTIALLY_PAID';
}

export function computeUnreservedSellableUnits(availableUnits: number, reservedUnits: number): number {
  if (!Number.isInteger(availableUnits) || availableUnits < 0) {
    throw new RangeError('availableUnits must be a non-negative integer.');
  }
  if (!Number.isInteger(reservedUnits) || reservedUnits < 0) {
    throw new RangeError('reservedUnits must be a non-negative integer.');
  }
  if (reservedUnits > availableUnits) {
    throw new RangeError('reservedUnits cannot exceed availableUnits.');
  }
  return availableUnits - reservedUnits;
}
