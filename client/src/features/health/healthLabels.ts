import type {
  FollowUpStatus,
  HealthIncidentStatus,
  HealthSeverity,
  MedicationBatchStatus,
  MedicationFormulation,
  MedicationMovementType,
  MedicationProductType,
  TreatmentStatus,
  VaccinationScheduleStatus,
  VaccineAdminMethod,
  VaccineTargetType,
  WithdrawalRestrictionType,
  WithdrawalStatus,
} from '@ziwani/shared';
import type { StatusTone } from '../../components';

export const MEDICATION_PRODUCT_LABEL: Record<MedicationProductType, string> = {
  ANTIBIOTIC: 'Antibiotic',
  ANTICOCCIDIAL: 'Anticoccidial',
  VITAMIN_SUPPLEMENT: 'Vitamin / Supplement',
  DEWORMER: 'Dewormer',
  DISINFECTANT: 'Disinfectant',
  ANALGESIC: 'Analgesic',
  OTHER: 'Other',
};

export const MEDICATION_FORMULATION_LABEL: Record<MedicationFormulation, string> = {
  LIQUID: 'Liquid',
  POWDER: 'Powder',
  TABLET: 'Tablet',
  INJECTABLE: 'Injectable',
  TOPICAL: 'Topical',
  OTHER: 'Other',
};

export const MEDICATION_MOVEMENT_LABEL: Record<MedicationMovementType, string> = {
  STOCK_RECEIVED: 'Stock receipt',
  STOCK_ISSUED: 'Stock issue',
  POSITIVE_ADJUSTMENT: 'Positive adjustment',
  NEGATIVE_ADJUSTMENT: 'Negative adjustment',
  STOCK_REVERSAL: 'Reversal',
  TREATMENT_ISSUED: 'Treatment issue',
  STOCK_ADJUSTMENT: 'Adjustment',
  STOCK_EXPIRED_WRITE_OFF: 'Expired write-off',
};

export const MEDICATION_MOVEMENT_TONE: Record<MedicationMovementType, StatusTone> = {
  STOCK_RECEIVED: 'green',
  STOCK_ISSUED: 'amber',
  POSITIVE_ADJUSTMENT: 'green',
  NEGATIVE_ADJUSTMENT: 'brick',
  STOCK_REVERSAL: 'grey',
  TREATMENT_ISSUED: 'amber',
  STOCK_ADJUSTMENT: 'amber',
  STOCK_EXPIRED_WRITE_OFF: 'brick',
};

export const BATCH_STATUS_LABEL: Record<MedicationBatchStatus, string> = {
  AVAILABLE: 'Available',
  NEAR_EXPIRY: 'Near expiry',
  EXPIRED: 'Expired',
  DEPLETED: 'Depleted',
};

export const BATCH_STATUS_TONE: Record<MedicationBatchStatus, StatusTone> = {
  AVAILABLE: 'green',
  NEAR_EXPIRY: 'amber',
  EXPIRED: 'brick',
  DEPLETED: 'grey',
};

export const VACCINE_METHOD_LABEL: Record<VaccineAdminMethod, string> = {
  DRINKING_WATER: 'Drinking water',
  EYE_DROP: 'Eye drop',
  SPRAY: 'Spray',
  INJECTION_SC: 'Injection (SC)',
  INJECTION_IM: 'Injection (IM)',
  WING_WEB: 'Wing web',
  OTHER: 'Other',
};

export const VACCINE_TARGET_LABEL: Record<VaccineTargetType, string> = {
  LAYER: 'Layers',
  BROILER: 'Broilers',
  KIENYEJI: 'Kienyeji',
  OTHER: 'Other',
  ALL: 'All poultry',
};

export const VACCINATION_STATUS_LABEL: Record<VaccinationScheduleStatus, string> = {
  SCHEDULED: 'Scheduled',
  COMPLETED: 'Completed',
  MISSED: 'Missed',
  POSTPONED: 'Postponed',
  CANCELLED: 'Cancelled',
};

export const VACCINATION_STATUS_TONE: Record<VaccinationScheduleStatus, StatusTone> = {
  SCHEDULED: 'amber',
  COMPLETED: 'green',
  MISSED: 'brick',
  POSTPONED: 'amber',
  CANCELLED: 'grey',
};

export const SEVERITY_LABEL: Record<HealthSeverity, string> = {
  LOW: 'Low',
  MODERATE: 'Moderate',
  HIGH: 'High',
  CRITICAL: 'Critical',
};

export const SEVERITY_TONE: Record<HealthSeverity, StatusTone> = {
  LOW: 'grey',
  MODERATE: 'amber',
  HIGH: 'brick',
  CRITICAL: 'brick',
};

export const INCIDENT_STATUS_LABEL: Record<HealthIncidentStatus, string> = {
  OPEN: 'Open',
  MONITORING: 'Monitoring',
  RESOLVED: 'Resolved',
  CLOSED: 'Closed',
};

export const INCIDENT_STATUS_TONE: Record<HealthIncidentStatus, StatusTone> = {
  OPEN: 'brick',
  MONITORING: 'amber',
  RESOLVED: 'green',
  CLOSED: 'grey',
};

export const FOLLOW_UP_LABEL: Record<FollowUpStatus, string> = {
  PENDING: 'Pending',
  SCHEDULED: 'Scheduled',
  COMPLETED: 'Completed',
  NOT_REQUIRED: 'Not required',
};

export const TREATMENT_STATUS_LABEL: Record<TreatmentStatus, string> = {
  PLANNED: 'Planned',
  ACTIVE: 'In progress',
  COMPLETED: 'Completed',
  DISCONTINUED: 'Cancelled',
};

export const TREATMENT_STATUS_TONE: Record<TreatmentStatus, StatusTone> = {
  PLANNED: 'grey',
  ACTIVE: 'amber',
  COMPLETED: 'green',
  DISCONTINUED: 'brick',
};

export const TREATMENT_LIFECYCLE_LABEL: Record<string, string> = {
  TREATMENT_CREATED: 'Plan created',
  TREATMENT_UPDATED: 'Plan updated',
  TREATMENT_STARTED: 'Started (In progress)',
  TREATMENT_COMPLETED: 'Completed',
  TREATMENT_DISCONTINUED: 'Cancelled',
};

export const WITHDRAWAL_TYPE_LABEL: Record<WithdrawalRestrictionType, string> = {
  EGG: 'Egg withdrawal',
  MEAT: 'Meat withdrawal',
};

export const WITHDRAWAL_STATUS_LABEL: Record<WithdrawalStatus, string> = {
  ACTIVE: 'Active',
  CLEARED: 'Cleared',
  SUPERSEDED: 'Superseded',
};

export const WITHDRAWAL_STATUS_TONE: Record<WithdrawalStatus, StatusTone> = {
  ACTIVE: 'amber',
  CLEARED: 'green',
  SUPERSEDED: 'grey',
};
