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

export const PRODUCT_CATEGORIES = ['EGGS', 'POULTRY', 'MANURE', 'BY_PRODUCT', 'OTHER'] as const;
export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];

export const PRODUCT_BASE_UNIT_TYPES = ['EGG_PIECES', 'BIRDS', 'GRAMS', 'UNITS'] as const;
export type ProductBaseUnitType = (typeof PRODUCT_BASE_UNIT_TYPES)[number];

export const PRODUCT_MOVEMENT_TYPES = ['ALLOCATE_IN', 'DEALLOCATE_OUT', 'ADJUSTMENT', 'REVERSAL'] as const;
export type ProductMovementType = (typeof PRODUCT_MOVEMENT_TYPES)[number];

export const PRODUCT_AVAILABILITY_STATUSES = ['IN_STOCK', 'LOW_STOCK', 'OUT_OF_STOCK'] as const;
export type ProductAvailabilityStatus = (typeof PRODUCT_AVAILABILITY_STATUSES)[number];

export const ORDER_STATUSES = [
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
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = [
  'UNPAID',
  'PARTIALLY_PAID',
  'PAID',
  'PARTIALLY_REFUNDED',
  'REFUNDED',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const FULFILMENT_METHODS = ['FARM_COLLECTION', 'FARM_DELIVERY'] as const;
export type FulfilmentMethod = (typeof FULFILMENT_METHODS)[number];

export const PAYMENT_METHODS = ['MPESA_STK', 'MPESA_MANUAL', 'BANK_TRANSFER', 'CASH'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_TRANSACTION_STATUSES = ['PENDING', 'VERIFIED', 'FAILED', 'REVERSED'] as const;
export type PaymentTransactionStatus = (typeof PAYMENT_TRANSACTION_STATUSES)[number];

export const REFUND_STATUSES = ['REQUESTED', 'APPROVED', 'PROCESSED', 'FAILED'] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];

export const STOCK_RESERVATION_STATUSES = ['ACTIVE', 'RELEASED', 'FULFILLED', 'EXPIRED'] as const;
export type StockReservationStatus = (typeof STOCK_RESERVATION_STATUSES)[number];

export const DELIVERY_MODES = ['BODA', 'PARCEL'] as const;
export type DeliveryMode = (typeof DELIVERY_MODES)[number];

export const DELIVERY_STATUSES = [
  'PENDING',
  'ASSIGNED',
  'ON_ROUTE',
  'DELIVERED',
  'FAILED',
  'HANDED_TO_CARRIER',
  'COLLECTED',
  'PROBLEM',
  'CANCELLED',
] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export const DELIVERY_FAILURE_REASONS = [
  'CUSTOMER_UNREACHABLE',
  'WRONG_ADDRESS',
  'REFUSED',
  'OTHER',
] as const;
export type DeliveryFailureReason = (typeof DELIVERY_FAILURE_REASONS)[number];

export const FINANCE_ENTRY_TYPES = ['INCOME', 'EXPENSE'] as const;
export type FinanceEntryType = (typeof FINANCE_ENTRY_TYPES)[number];

/** Code-level registry of allowed FinanceEntry.sourceType values (null = manual entry). */
export const FINANCE_SOURCE_TYPES = ['ORDER_PAYMENT', 'SUPPLIER_PAYMENT'] as const;
export type FinanceSourceType = (typeof FINANCE_SOURCE_TYPES)[number];

export const DEFAULT_FINANCE_CATEGORIES: readonly { name: string; type: FinanceEntryType }[] = [
  { name: 'Product sales', type: 'INCOME' },
  { name: 'Other income', type: 'INCOME' },
  { name: 'Feed purchases', type: 'EXPENSE' },
  { name: 'Medication and vaccines', type: 'EXPENSE' },
  { name: 'Labour', type: 'EXPENSE' },
  { name: 'Utilities', type: 'EXPENSE' },
  { name: 'Transport and fuel', type: 'EXPENSE' },
  { name: 'Equipment and repairs', type: 'EXPENSE' },
  { name: 'Other expenses', type: 'EXPENSE' },
];

// ─── Phase 5B: Suppliers ─────────────────────────────────────────────────────

export const SUPPLIER_CATEGORIES = ['FEED', 'MEDICATION', 'EQUIPMENT', 'CHICKS', 'OTHER'] as const;
export type SupplierCategory = (typeof SUPPLIER_CATEGORIES)[number];

export const SUPPLIER_PAYMENT_METHODS = ['CASH', 'MPESA', 'BANK'] as const;
export type SupplierPaymentMethod = (typeof SUPPLIER_PAYMENT_METHODS)[number];

export const SUPPLIER_DEFAULT_FINANCE_CATEGORY: Record<SupplierCategory, string> = {
  FEED: 'Feed purchases',
  MEDICATION: 'Medication and vaccines',
  EQUIPMENT: 'Equipment and repairs',
  CHICKS: 'Other expenses',
  OTHER: 'Other expenses',
};

// ─── Phase 8: Reporting ──────────────────────────────────────────────────────

export const REPORT_SLUGS = [
  'egg-production',
  'mortality',
  'flock-performance',
  'sales',
  'finance-pnl',
  'suppliers',
  'feed-use',
] as const;
export type ReportSlug = (typeof REPORT_SLUGS)[number];

export const REPORT_MAX_RANGE_DAYS = 366;
export const REPORT_DAILY_GRANULARITY_MAX_DAYS = 62;
export const REPORT_CSV_MAX_ROWS = 5000;
