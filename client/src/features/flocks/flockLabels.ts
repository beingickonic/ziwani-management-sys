import type { FlockClosedStatus, FlockPurpose, FlockStatus, PoultryType } from '@ziwani/shared';
import type { StatusTone } from '../../components';

export const POULTRY_TYPE_LABEL: Record<PoultryType, string> = {
  LAYER: 'Layers',
  BROILER: 'Broilers',
  KIENYEJI: 'Kienyeji',
  OTHER: 'Other',
};

export const FLOCK_PURPOSE_LABEL: Record<FlockPurpose, string> = {
  EGG_PRODUCTION: 'Egg production',
  MEAT: 'Meat',
  DUAL_PURPOSE: 'Dual purpose',
  BREEDING: 'Breeding',
  OTHER: 'Other',
};

export const FLOCK_STATUS_LABEL: Record<FlockStatus, string> = {
  ACTIVE: 'Active',
  COMPLETED: 'Completed',
  CULLED: 'Culled',
  ARCHIVED: 'Archived',
};

export const FLOCK_STATUS_TONE: Record<FlockStatus, StatusTone> = {
  ACTIVE: 'green',
  COMPLETED: 'grey',
  CULLED: 'brick',
  ARCHIVED: 'grey',
};

export const FLOCK_CLOSED_STATUS_LABEL: Record<FlockClosedStatus, string> = {
  COMPLETED: 'Completed',
  CULLED: 'Culled',
  ARCHIVED: 'Archived',
};
