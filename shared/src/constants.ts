export const ROLES = ['ADMIN', 'MANAGER', 'WORKER', 'DISPATCHER', 'DRIVER', 'CUSTOMER'] as const;
export type Role = (typeof ROLES)[number];

export const STAFF_ROLES = ['ADMIN', 'MANAGER', 'WORKER'] as const satisfies readonly Role[];

/** Account status. REJECTED is a terminal customer-approval outcome. */
export const USER_STATUSES = ['PENDING', 'ACTIVE', 'DISABLED', 'REJECTED'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

/** Where each role lands after signing in. */
export const ROLE_HOME: Record<Role, string> = {
  ADMIN: '/today',
  MANAGER: '/today',
  WORKER: '/today',
  DISPATCHER: '/orders',
  DRIVER: '/driver',
  CUSTOMER: '/home',
};

export const CURRENCY_CODE = 'KES';
export const CURRENCY_LABEL = 'KSh';
export const TIMEZONE = 'Africa/Nairobi';

/** Money is stored as integer minor units (cents of a shilling). */
export const MINOR_UNITS_PER_SHILLING = 100;

/** Eggs are always stored as individual pieces. Packaging is a display conversion. */
export const EGG_BASE_UNIT = 'piece';

export const PASSWORD_MIN_LENGTH = 8;
export const MAX_FAILED_LOGINS = 5;

export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

export function isStaffRole(role: Role): boolean {
  return (STAFF_ROLES as readonly string[]).includes(role);
}

export const HOUSE_TYPES = ['LAYER', 'BROILER', 'KIENYEJI', 'GROWER', 'GENERAL'] as const;
export type HouseType = (typeof HOUSE_TYPES)[number];

export const HOUSE_STATUSES = ['ACTIVE', 'INACTIVE', 'MAINTENANCE'] as const;
export type HouseStatus = (typeof HOUSE_STATUSES)[number];

export const POULTRY_TYPES = ['LAYER', 'BROILER', 'KIENYEJI', 'OTHER'] as const;
export type PoultryType = (typeof POULTRY_TYPES)[number];

export const FLOCK_PURPOSES = ['EGG_PRODUCTION', 'MEAT', 'DUAL_PURPOSE', 'BREEDING', 'OTHER'] as const;
export type FlockPurpose = (typeof FLOCK_PURPOSES)[number];

export const FLOCK_STATUSES = ['ACTIVE', 'COMPLETED', 'CULLED', 'ARCHIVED'] as const;
export type FlockStatus = (typeof FLOCK_STATUSES)[number];

export const FLOCK_CLOSED_STATUSES = ['COMPLETED', 'CULLED', 'ARCHIVED'] as const;
export type FlockClosedStatus = (typeof FLOCK_CLOSED_STATUSES)[number];

export const FLOCK_EVENT_TYPES = ['PLACEMENT', 'HOUSE_TRANSFER', 'ADDITION', 'MORTALITY', 'ADJUSTMENT', 'CLOSURE'] as const;
export type FlockEventType = (typeof FLOCK_EVENT_TYPES)[number];

export const FLOCK_POPULATION_EVENT_TYPES = ['ADDITION', 'MORTALITY', 'ADJUSTMENT'] as const;
export type FlockPopulationEventType = (typeof FLOCK_POPULATION_EVENT_TYPES)[number];

export const EGG_GRADES = ['normal', 'small', 'cracked', 'damaged'] as const;
export type EggGrade = (typeof EGG_GRADES)[number];

export const LAYING_ELIGIBLE_POULTRY_TYPES = ['LAYER', 'KIENYEJI'] as const;
export const LAYING_ELIGIBLE_PURPOSES = ['EGG_PRODUCTION', 'DUAL_PURPOSE'] as const;

export const FEED_MOVEMENT_TYPES = ['STOCK_RECEIVED', 'FEED_ISSUED', 'STOCK_ADJUSTMENT', 'STOCK_REVERSAL'] as const;
export type FeedMovementType = (typeof FEED_MOVEMENT_TYPES)[number];

export const HEALTH_SEVERITIES = ['LOW', 'MODERATE', 'HIGH', 'CRITICAL'] as const;
export type HealthSeverity = (typeof HEALTH_SEVERITIES)[number];

export const HEALTH_INCIDENT_STATUSES = ['OPEN', 'MONITORING', 'RESOLVED', 'CLOSED'] as const;
export type HealthIncidentStatus = (typeof HEALTH_INCIDENT_STATUSES)[number];

export const FOLLOW_UP_STATUSES = ['PENDING', 'SCHEDULED', 'COMPLETED', 'NOT_REQUIRED'] as const;
export type FollowUpStatus = (typeof FOLLOW_UP_STATUSES)[number];

export const VACCINE_TARGET_TYPES = ['LAYER', 'BROILER', 'KIENYEJI', 'OTHER', 'ALL'] as const;
export type VaccineTargetType = (typeof VACCINE_TARGET_TYPES)[number];

export const VACCINE_ADMIN_METHODS = [
  'DRINKING_WATER',
  'EYE_DROP',
  'SPRAY',
  'INJECTION_SC',
  'INJECTION_IM',
  'WING_WEB',
  'OTHER',
] as const;
export type VaccineAdminMethod = (typeof VACCINE_ADMIN_METHODS)[number];

export const VACCINATION_SCHEDULE_STATUSES = [
  'SCHEDULED',
  'COMPLETED',
  'MISSED',
  'POSTPONED',
  'CANCELLED',
] as const;
export type VaccinationScheduleStatus = (typeof VACCINATION_SCHEDULE_STATUSES)[number];

export const MEDICATION_PRODUCT_TYPES = [
  'ANTIBIOTIC',
  'ANTICOCCIDIAL',
  'VITAMIN_SUPPLEMENT',
  'DEWORMER',
  'DISINFECTANT',
  'ANALGESIC',
  'OTHER',
] as const;
export type MedicationProductType = (typeof MEDICATION_PRODUCT_TYPES)[number];

export const MEDICATION_FORMULATIONS = [
  'LIQUID',
  'POWDER',
  'TABLET',
  'INJECTABLE',
  'TOPICAL',
  'OTHER',
] as const;
export type MedicationFormulation = (typeof MEDICATION_FORMULATIONS)[number];

export const MEDICATION_BASE_UNITS = [
  'ML',
  'L',
  'MG',
  'G',
  'KG',
  'TABLET',
  'CAPSULE',
  'DOSE',
  'VIAL',
  'BOTTLE',
  'PACK',
] as const;
export type MedicationBaseUnit = (typeof MEDICATION_BASE_UNITS)[number];

export const MEDICATION_MOVEMENT_TYPES = [
  'STOCK_RECEIVED',
  'STOCK_ISSUED',
  'POSITIVE_ADJUSTMENT',
  'NEGATIVE_ADJUSTMENT',
  'STOCK_REVERSAL',
  'TREATMENT_ISSUED',
  'STOCK_ADJUSTMENT',
  'STOCK_EXPIRED_WRITE_OFF',
] as const;
export type MedicationMovementType = (typeof MEDICATION_MOVEMENT_TYPES)[number];

export const TREATMENT_STATUSES = ['PLANNED', 'ACTIVE', 'COMPLETED', 'DISCONTINUED'] as const;
export type TreatmentStatus = (typeof TREATMENT_STATUSES)[number];

export const TREATMENT_EVENT_TYPES = [
  'STARTED',
  'ADMINISTERED',
  'MODIFIED',
  'COMPLETED',
  'DISCONTINUED',
] as const;
export type TreatmentEventType = (typeof TREATMENT_EVENT_TYPES)[number];

export const WITHDRAWAL_STATUSES = ['ACTIVE', 'CLEARED', 'SUPERSEDED'] as const;
export type WithdrawalStatus = (typeof WITHDRAWAL_STATUSES)[number];

export const WITHDRAWAL_RESTRICTION_TYPES = ['EGG', 'MEAT'] as const;
export type WithdrawalRestrictionType = (typeof WITHDRAWAL_RESTRICTION_TYPES)[number];
