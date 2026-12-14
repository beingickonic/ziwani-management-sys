import type { FlockEventType, HouseItem, HouseStatus, HouseType } from '@ziwani/shared';
import type { StatusTone } from '../../components';

export const HOUSE_TYPE_LABEL: Record<HouseType, string> = {
  LAYER: 'Layers',
  BROILER: 'Broilers',
  KIENYEJI: 'Kienyeji',
  GROWER: 'Growers',
  GENERAL: 'General',
};

export const HOUSE_STATUS_LABEL: Record<HouseStatus, string> = {
  ACTIVE: 'Active',
  INACTIVE: 'Inactive',
  MAINTENANCE: 'Maintenance',
};

export const HOUSE_STATUS_TONE: Record<HouseStatus, StatusTone> = {
  ACTIVE: 'green',
  INACTIVE: 'grey',
  MAINTENANCE: 'amber',
};

export const EVENT_TYPE_LABEL: Record<FlockEventType, string> = {
  PLACEMENT: 'Flock placement',
  HOUSE_TRANSFER: 'House transfer',
  ADDITION: 'Bird addition',
  MORTALITY: 'Mortality',
  ADJUSTMENT: 'Population adjustment',
  CLOSURE: 'Flock closure',
};

export interface OccupancyState {
  label: string;
  tone: StatusTone;
  percent: number;
}

/** Derives display state strictly from backend HouseItem fields. */
export function getOccupancyState(house: Pick<HouseItem, 'status' | 'capacity' | 'currentOccupancy'>): OccupancyState {
  const percent = house.capacity > 0 ? Math.min(100, Math.round((house.currentOccupancy / house.capacity) * 100)) : 0;
  if (house.status === 'INACTIVE') return { label: 'Inactive', tone: 'grey', percent };
  if (house.status === 'MAINTENANCE') return { label: 'Under maintenance', tone: 'amber', percent };
  if (house.currentOccupancy === 0) return { label: 'Empty', tone: 'grey', percent };
  if (house.currentOccupancy >= house.capacity) return { label: 'Full', tone: 'brick', percent };
  return { label: 'Partially occupied', tone: 'green', percent };
}
