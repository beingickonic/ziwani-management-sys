import type {
  CreateFeedTypeInput,
  FeedMovementListQuery,
  FeedStockMovementItem,
  FeedSummary,
  FeedTypeItem,
  PaginatedResult,
  RecordFeedAdjustmentInput,
  RecordFeedIssueInput,
  RecordFeedReceiptInput,
  ReverseFeedMovementInput,
  UpdateFeedTypeInput,
} from '@ziwani/shared';
import { api } from '../lib/api';

function toMovementQuery(q: Partial<FeedMovementListQuery>): string {
  const params = new URLSearchParams();
  if (q.search) params.set('search', q.search);
  if (q.feedTypeId) params.set('feedTypeId', String(q.feedTypeId));
  if (q.movementType) params.set('movementType', q.movementType);
  if (q.flockId) params.set('flockId', String(q.flockId));
  if (q.houseId) params.set('houseId', String(q.houseId));
  if (q.from) params.set('from', q.from);
  if (q.to) params.set('to', q.to);
  if (q.page) params.set('page', String(q.page));
  if (q.pageSize) params.set('pageSize', String(q.pageSize));
  const s = params.toString();
  return s ? `?${s}` : '';
}

export const feedService = {
  listTypes: () => api<{ feedTypes: FeedTypeItem[] }>('/api/feed/types').then((r) => r.feedTypes),
  createType: (input: CreateFeedTypeInput) =>
    api<{ feedType: FeedTypeItem }>('/api/feed/types', { method: 'POST', body: input }).then((r) => r.feedType),
  updateType: (id: number, input: UpdateFeedTypeInput) =>
    api<{ feedType: FeedTypeItem }>(`/api/feed/types/${id}`, { method: 'PATCH', body: input }).then((r) => r.feedType),
  recordReceipt: (input: RecordFeedReceiptInput) =>
    api<{ movement: FeedStockMovementItem; deduplicated: boolean }>('/api/feed/receipts', {
      method: 'POST',
      body: input,
    }),
  recordIssue: (input: RecordFeedIssueInput) =>
    api<{ movement: FeedStockMovementItem; deduplicated: boolean }>('/api/feed/issues', {
      method: 'POST',
      body: input,
    }),
  recordAdjustment: (input: RecordFeedAdjustmentInput) =>
    api<{ movement: FeedStockMovementItem; deduplicated: boolean }>('/api/feed/adjustments', {
      method: 'POST',
      body: input,
    }),
  reverseMovement: (id: number, input: ReverseFeedMovementInput) =>
    api<{ movement: FeedStockMovementItem; deduplicated: boolean }>(`/api/feed/movements/${id}/reverse`, {
      method: 'POST',
      body: input,
    }),
  listMovements: (query: Partial<FeedMovementListQuery> = {}) =>
    api<PaginatedResult<FeedStockMovementItem>>(`/api/feed/movements${toMovementQuery(query)}`),
  summary: (days = 14) => api<FeedSummary>(`/api/feed/summary?days=${days}`),
};
