import type { CartSummary } from '@ziwani/shared';
import { ApiError, api } from '../lib/api';

export function mapCartError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 409) {
      return 'We cannot supply that quantity right now.';
    }
    if (err.status === 404) {
      return 'This product is no longer available.';
    }
    if (err.status === 410) {
      return 'Your cart has expired. Please add your items again.';
    }
    return err.message;
  }
  return 'Could not update your cart. Please try again.';
}

export const cartService = {
  get: () => api<{ cart: CartSummary }>('/api/cart').then((r) => r.cart),
  upsertItem: (productId: number, quantityUnits: number) =>
    api<{ cart: CartSummary }>('/api/cart/items', {
      method: 'PUT',
      body: { productId, quantityUnits },
    }).then((r) => r.cart),
  removeItem: (productId: number) =>
    api<{ cart: CartSummary }>(`/api/cart/items/${productId}`, { method: 'DELETE' }).then((r) => r.cart),
  clear: () => api<{ cart: CartSummary }>('/api/cart', { method: 'DELETE' }).then((r) => r.cart),
};
