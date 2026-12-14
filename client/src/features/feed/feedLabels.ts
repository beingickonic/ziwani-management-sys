import type { FeedMovementType } from '@ziwani/shared';
import type { StatusTone } from '../../components';

export const FEED_MOVEMENT_LABEL: Record<FeedMovementType, string> = {
  STOCK_RECEIVED: 'Stock received',
  FEED_ISSUED: 'Feed issued',
  STOCK_ADJUSTMENT: 'Stock adjustment',
  STOCK_REVERSAL: 'Stock reversal',
};

export const FEED_MOVEMENT_TONE: Record<FeedMovementType, StatusTone> = {
  STOCK_RECEIVED: 'green',
  FEED_ISSUED: 'amber',
  STOCK_ADJUSTMENT: 'grey',
  STOCK_REVERSAL: 'brick',
};
