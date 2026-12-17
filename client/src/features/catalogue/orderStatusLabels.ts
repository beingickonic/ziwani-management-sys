import type { FulfilmentMethod, OrderStatus, PaymentStatus } from '@ziwani/shared';
import type { StatusTone } from '../../components';

export interface StatusDisplay {
  label: string;
  tone: StatusTone;
  hollow?: boolean;
  helperText?: string;
}

export const ORDER_STATUS_DISPLAY: Record<OrderStatus, StatusDisplay> = {
  PENDING_PAYMENT: { label: 'Requested', tone: 'amber' },
  CONFIRMED: { label: 'Confirmed', tone: 'green' },
  PREPARING: { label: 'Confirmed', tone: 'green' },
  READY_FOR_DISPATCH: { label: 'Confirmed', tone: 'green' },
  DISPATCHED: { label: 'Dispatched', tone: 'amber' },
  DELIVERED: { label: 'Delivered', tone: 'green' },
  COMPLETED: { label: 'Delivered', tone: 'green' },
  EXPIRED: { label: 'Expired', tone: 'grey', helperText: 'This order was not paid in time' },
  CANCELLED: { label: 'Cancelled', tone: 'grey' },
  REFUNDED: { label: 'Refunded', tone: 'grey' },
};

export function getCustomerOrderStatusDisplay(
  status: OrderStatus,
  fulfilmentMethod?: FulfilmentMethod,
): StatusDisplay {
  if (fulfilmentMethod === 'FARM_COLLECTION') {
    if (status === 'READY_FOR_DISPATCH' || status === 'DISPATCHED') {
      return { label: 'Ready for collection', tone: 'amber' };
    }
    if (status === 'DELIVERED' || status === 'COMPLETED') {
      return { label: 'Collected', tone: 'green' };
    }
  }
  return ORDER_STATUS_DISPLAY[status];
}

export type CustomerPaymentLabel = 'Unpaid' | 'Pending verification' | 'Part paid' | 'Paid' | 'Refunded';

export function getCustomerPaymentStatusDisplay(
  paymentStatus: PaymentStatus,
  hasReportedPayment: boolean,
): { label: CustomerPaymentLabel; tone: StatusTone; hollow?: boolean } {
  if (paymentStatus === 'PAID') return { label: 'Paid', tone: 'green' };
  if (paymentStatus === 'PARTIALLY_PAID') return { label: 'Part paid', tone: 'amber', hollow: true };
  if (paymentStatus === 'PARTIALLY_REFUNDED' || paymentStatus === 'REFUNDED') {
    return { label: 'Refunded', tone: 'grey' };
  }
  if (hasReportedPayment) return { label: 'Pending verification', tone: 'amber' };
  return { label: 'Unpaid', tone: 'grey' };
}
