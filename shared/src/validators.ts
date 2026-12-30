import { z } from 'zod';
import {
  DELIVERY_FAILURE_REASONS,
  DELIVERY_MODES,
  DELIVERY_STATUSES,
  FEED_MOVEMENT_TYPES,
  FINANCE_ENTRY_TYPES,
  FINANCE_SOURCE_TYPES,
  FLOCK_CLOSED_STATUSES,
  FLOCK_POPULATION_EVENT_TYPES,
  FLOCK_PURPOSES,
  FLOCK_STATUSES,
  FOLLOW_UP_STATUSES,
  FULFILMENT_METHODS,
  HEALTH_INCIDENT_STATUSES,
  HEALTH_SEVERITIES,
  HOUSE_STATUSES,
  HOUSE_TYPES,
  MEDICATION_BASE_UNITS,
  MEDICATION_FORMULATIONS,
  MEDICATION_MOVEMENT_TYPES,
  MEDICATION_PRODUCT_TYPES,
  ORDER_STATUSES,
  PASSWORD_MIN_LENGTH,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  POULTRY_TYPES,
  PRODUCT_BASE_UNIT_TYPES,
  PRODUCT_CATEGORIES,
  REPORT_MAX_RANGE_DAYS,
  REPORT_SLUGS,
  ROLES,
  SUPPLIER_CATEGORIES,
  SUPPLIER_PAYMENT_METHODS,
  TREATMENT_EVENT_TYPES,
  TREATMENT_STATUSES,
  USER_STATUSES,
  VACCINATION_SCHEDULE_STATUSES,
  VACCINE_ADMIN_METHODS,
  VACCINE_TARGET_TYPES,
  WITHDRAWAL_RESTRICTION_TYPES,
  WITHDRAWAL_STATUSES,
} from './constants.js';
import { hasAtMostThreeDecimals } from './feedUnits.js';
import { isValidHttpsImageUrl, MAX_SAFE_PRODUCT_UNITS } from './productUnits.js';

export const emailSchema = z
  .string({ required_error: 'Enter your email' })
  .trim()
  .min(1, 'Enter your email')
  .max(254)
  .email('Enter a valid email address')
  .transform((v) => v.toLowerCase());

export const passwordSchema = z
  .string({ required_error: 'Enter a password' })
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(128, 'Use 128 characters or fewer');

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string({ required_error: 'Enter your password' }).min(1, 'Enter your password').max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const phoneSchema = z
  .string({ required_error: 'Enter a phone number' })
  .trim()
  .regex(/^\+?[0-9][0-9 ()-]{6,19}$/, 'Enter a valid phone number');

export const registerSchema = z.object({
  fullName: z.string({ required_error: 'Enter your full name' }).trim().min(2, 'Enter your full name').max(100),
  email: emailSchema,
  phone: phoneSchema,
  password: passwordSchema,
  address: z
    .string()
    .trim()
    .max(300)
    .optional()
    .transform((v) => (v ? v : undefined)),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const resetPasswordSchema = z.object({ newPassword: passwordSchema });
export const rejectCustomerSchema = z.object({ reason: z.string().trim().max(300).optional() });

export const updateProfileSchema = z.object({
  fullName: z.string({ required_error: 'Enter your full name' }).trim().min(2, 'Enter your full name').max(100),
  phone: phoneSchema.optional().or(z.literal('')).transform((v) => (v ? v : null)),
  address: z
    .string()
    .trim()
    .max(300)
    .optional()
    .or(z.literal(''))
    .transform((v) => (v ? v : null)),
});
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string({ required_error: 'Enter your current password' }).min(1, 'Enter your current password').max(128),
  newPassword: passwordSchema,
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const STAFF_CREATE_ROLES = ['ADMIN', 'MANAGER', 'WORKER', 'DISPATCHER', 'DRIVER'] as const;

export const createStaffSchema = z.object({
  fullName: z.string({ required_error: 'Enter full name' }).trim().min(2, 'Enter full name').max(100),
  email: emailSchema,
  phone: phoneSchema.optional().or(z.literal('')).transform((v) => (v ? v : undefined)),
  password: passwordSchema,
  role: z.enum(STAFF_CREATE_ROLES, { required_error: 'Choose a role' }),
});
export type CreateStaffInput = z.infer<typeof createStaffSchema>;

export const updateUserSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Enter a full name').max(100).optional(),
    phone: z
      .union([phoneSchema, z.literal('')])
      .nullable()
      .optional()
      .transform((v) => (v === '' ? null : v)),
    role: z.enum(ROLES).optional(),
    status: z.enum(['ACTIVE', 'DISABLED']).optional(),
    unlock: z.boolean().optional(),
  })
  .refine(
    (v) =>
      v.fullName !== undefined ||
      v.phone !== undefined ||
      v.role !== undefined ||
      v.status !== undefined ||
      v.unlock === true,
    {
      message: 'Provide at least one field to update.',
    },
  );
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

export const userListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  role: z.enum(ROLES).optional(),
  status: z.enum(USER_STATUSES).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type UserListQuery = z.infer<typeof userListQuerySchema>;

export const auditLogQuerySchema = z.object({
  action: z.string().trim().max(64).optional(),
  entity: z.string().trim().max(64).optional(),
  userId: z.coerce.number().int().positive().optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type AuditLogQuery = z.infer<typeof auditLogQuerySchema>;

// ---- Phase 2A: House, Flock & FlockEvent schemas ----

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

export const isoDateStringSchema = z
  .string({ required_error: 'Enter a date' })
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format')
  .refine((v) => {
    const [y, m, d] = v.split('-').map(Number);
    if (!y || !m || !d) return false;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }, 'Enter a valid calendar date');

export const houseCodeSchema = z
  .string({ required_error: 'Enter a house code' })
  .trim()
  .min(2, 'House code must be at least 2 characters')
  .max(24, 'House code must be 24 characters or fewer')
  .regex(/^[A-Za-z0-9-]+$/, 'Use letters, numbers and hyphens only')
  .transform((v) => v.toUpperCase());

export const createHouseSchema = z.object({
  code: houseCodeSchema,
  name: z.string({ required_error: 'Enter a house name' }).trim().min(2, 'Enter a house name').max(100),
  description: optionalText(500),
  section: optionalText(100),
  houseType: z.enum(HOUSE_TYPES, { required_error: 'Choose a house type' }),
  capacity: z.coerce
    .number({ required_error: 'Enter house capacity', invalid_type_error: 'Enter a whole number' })
    .int('Capacity must be a whole number')
    .min(1, 'Capacity must be at least 1')
    .max(1_000_000, 'Capacity is too large'),
});
export type CreateHouseInput = z.infer<typeof createHouseSchema>;

export const updateHouseSchema = z
  .object({
    code: houseCodeSchema.optional(),
    name: z.string().trim().min(2, 'Enter a house name').max(100).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    section: z.string().trim().max(100).nullable().optional(),
    houseType: z.enum(HOUSE_TYPES).optional(),
    capacity: z.coerce
      .number({ invalid_type_error: 'Enter a whole number' })
      .int('Capacity must be a whole number')
      .min(1, 'Capacity must be at least 1')
      .max(1_000_000, 'Capacity is too large')
      .optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Provide at least one field to update.',
  });
export type UpdateHouseInput = z.infer<typeof updateHouseSchema>;

export const houseStatusSchema = z.object({
  status: z.enum(HOUSE_STATUSES, { required_error: 'Choose a house status' }),
});
export type HouseStatusInput = z.infer<typeof houseStatusSchema>;

export const houseListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  status: z.enum(HOUSE_STATUSES).optional(),
  houseType: z.enum(HOUSE_TYPES).optional(),
  sortBy: z.enum(['code', 'name', 'capacity', 'createdAt']).default('code'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type HouseListQuery = z.infer<typeof houseListQuerySchema>;

export const flockReferenceSchema = z
  .string({ required_error: 'Enter a flock reference' })
  .trim()
  .min(2, 'Flock reference must be at least 2 characters')
  .max(32, 'Flock reference must be 32 characters or fewer')
  .regex(/^[A-Za-z0-9-]+$/, 'Use letters, numbers and hyphens only')
  .transform((v) => v.toUpperCase());

export const createFlockSchema = z.object({
  reference: flockReferenceSchema,
  name: z.string({ required_error: 'Enter a flock name' }).trim().min(2, 'Enter a flock name').max(100),
  poultryType: z.enum(POULTRY_TYPES, { required_error: 'Choose a poultry type' }),
  breed: optionalText(100),
  purpose: z.enum(FLOCK_PURPOSES).optional(),
  initialPopulation: z.coerce
    .number({ required_error: 'Enter initial bird count', invalid_type_error: 'Enter a whole number' })
    .int('Bird count must be a whole number')
    .min(1, 'Initial population must be at least 1')
    .max(1_000_000, 'Bird count is too large'),
  arrivalDate: isoDateStringSchema,
  sourceName: optionalText(150),
  houseId: z.coerce
    .number({ required_error: 'Choose an active house', invalid_type_error: 'Choose an active house' })
    .int()
    .positive('Choose an active house'),
  notes: optionalText(500),
});
export type CreateFlockInput = z.infer<typeof createFlockSchema>;

export const updateFlockSchema = z
  .object({
    name: z.string().trim().min(2, 'Enter a flock name').max(100).optional(),
    breed: z.string().trim().max(100).nullable().optional(),
    purpose: z.enum(FLOCK_PURPOSES).nullable().optional(),
    sourceName: z.string().trim().max(150).nullable().optional(),
    notes: z.string().trim().max(500).nullable().optional(),
  })
  .strict('Cannot modify lifecycle or population fields directly.')
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Provide at least one field to update.',
  });
export type UpdateFlockInput = z.infer<typeof updateFlockSchema>;

export const assignFlockHouseSchema = z.object({
  houseId: z.coerce.number().int().positive('Choose a target house'),
  eventDate: isoDateStringSchema,
  reason: optionalText(200),
  notes: optionalText(500),
});
export type AssignFlockHouseInput = z.infer<typeof assignFlockHouseSchema>;
export const transferFlockSchema = assignFlockHouseSchema;
export type TransferFlockInput = AssignFlockHouseInput;

export const flockPopulationEventSchema = z.object({
  eventType: z.enum(FLOCK_POPULATION_EVENT_TYPES, { required_error: 'Choose an event type' }),
  quantity: z.coerce
    .number({ required_error: 'Enter bird count', invalid_type_error: 'Enter a whole number' })
    .int('Quantity must be a whole number')
    .min(1, 'Quantity must be at least 1')
    .max(1_000_000, 'Quantity is too large'),
  eventDate: isoDateStringSchema,
  reason: optionalText(200),
  notes: optionalText(500),
});
export type FlockPopulationEventInput = z.infer<typeof flockPopulationEventSchema>;

export const recordMortalitySchema = z.object({
  quantity: z.coerce
    .number({ required_error: 'Enter mortality count', invalid_type_error: 'Enter a whole number' })
    .int('Quantity must be a whole number')
    .min(1, 'Mortality count must be at least 1')
    .max(1_000_000, 'Quantity is too large'),
  eventDate: isoDateStringSchema,
  reason: z
    .string({ required_error: 'Enter a reason for mortality' })
    .trim()
    .min(3, 'Enter a reason for mortality')
    .max(200),
  notes: optionalText(500),
});
export type RecordMortalityInput = z.infer<typeof recordMortalitySchema>;

export const recordAdditionSchema = z.object({
  quantity: z.coerce
    .number({ required_error: 'Enter addition count', invalid_type_error: 'Enter a whole number' })
    .int('Quantity must be a whole number')
    .min(1, 'Addition count must be at least 1')
    .max(1_000_000, 'Quantity is too large'),
  eventDate: isoDateStringSchema,
  reason: z
    .string({ required_error: 'Enter a reason for addition' })
    .trim()
    .min(3, 'Enter a reason for addition')
    .max(200),
  notes: optionalText(500),
});
export type RecordAdditionInput = z.infer<typeof recordAdditionSchema>;

export const recordAdjustmentSchema = z.object({
  quantityDelta: z.coerce
    .number({ required_error: 'Enter adjustment quantity', invalid_type_error: 'Enter a whole number' })
    .int('Adjustment must be a whole number')
    .refine((v) => v !== 0, 'Adjustment cannot be zero')
    .refine((v) => Math.abs(v) <= 1_000_000, 'Adjustment is too large'),
  eventDate: isoDateStringSchema,
  reason: z
    .string({ required_error: 'Enter a reason for adjustment' })
    .trim()
    .min(3, 'Enter a reason for adjustment')
    .max(200),
  notes: optionalText(500),
});
export type RecordAdjustmentInput = z.infer<typeof recordAdjustmentSchema>;

export const closeFlockSchema = z.object({
  status: z.enum(FLOCK_CLOSED_STATUSES, { required_error: 'Choose a closing status' }),
  eventDate: isoDateStringSchema,
  reason: z
    .string({ required_error: 'Enter a reason for closing the flock' })
    .trim()
    .min(3, 'Enter a reason for closing the flock')
    .max(200),
  notes: optionalText(500),
});
export type CloseFlockInput = z.infer<typeof closeFlockSchema>;

export const flockListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  status: z.enum(FLOCK_STATUSES).optional(),
  poultryType: z.enum(POULTRY_TYPES).optional(),
  purpose: z.enum(FLOCK_PURPOSES).optional(),
  houseId: z.coerce.number().int().positive().optional(),
  sortBy: z.enum(['reference', 'name', 'arrivalDate', 'currentPopulation', 'createdAt']).default('arrivalDate'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type FlockListQuery = z.infer<typeof flockListQuerySchema>;

export const farmOverviewQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30),
  nearCapacityPct: z.coerce.number().int().min(50).max(99).default(85),
});
export type FarmOverviewQuery = z.infer<typeof farmOverviewQuerySchema>;

export const eggPackagingCodeSchema = z
  .string({ required_error: 'Enter a packaging code' })
  .trim()
  .min(2, 'Code must be at least 2 characters')
  .max(24, 'Code must be 24 characters or fewer')
  .regex(/^[A-Za-z0-9_-]+$/, 'Use letters, numbers, hyphens and underscores only')
  .transform((v) => v.toUpperCase());

export const createEggPackagingSchema = z.object({
  code: eggPackagingCodeSchema,
  name: z.string({ required_error: 'Enter a packaging name' }).trim().min(2, 'Enter a packaging name').max(60),
  eggsPerUnit: z.coerce
    .number({ required_error: 'Enter eggs per unit', invalid_type_error: 'Enter a whole number' })
    .int('Eggs per unit must be a whole number')
    .min(1, 'Eggs per unit must be at least 1')
    .max(10_000, 'Eggs per unit is too large'),
  isDefault: z.boolean().optional().default(false),
});
export type CreateEggPackagingInput = z.infer<typeof createEggPackagingSchema>;

export const updateEggPackagingSchema = z
  .object({
    name: z.string().trim().min(2, 'Enter a packaging name').max(60).optional(),
    eggsPerUnit: z.coerce
      .number({ invalid_type_error: 'Enter a whole number' })
      .int('Eggs per unit must be a whole number')
      .min(1, 'Eggs per unit must be at least 1')
      .max(10_000, 'Eggs per unit is too large')
      .optional(),
    isDefault: z.boolean().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Provide at least one field to update.',
  });
export type UpdateEggPackagingInput = z.infer<typeof updateEggPackagingSchema>;

const eggCountSchema = z.coerce
  .number({ required_error: 'Enter egg count', invalid_type_error: 'Enter a whole number' })
  .int('Egg count must be a whole number')
  .min(0, 'Egg count cannot be negative')
  .max(1_000_000, 'Egg count is too large');

export const createEggCollectionSchema = z
  .object({
    collectionDate: isoDateStringSchema,
    flockId: z.coerce
      .number({ required_error: 'Choose an active flock', invalid_type_error: 'Choose an active flock' })
      .int()
      .positive('Choose an active flock'),
    houseId: z.coerce.number().int().positive().optional(),
    normalEggs: eggCountSchema,
    smallEggs: eggCountSchema.default(0),
    crackedEggs: eggCountSchema.default(0),
    damagedEggs: eggCountSchema.default(0),
    notes: optionalText(500),
  })
  .refine((v) => v.normalEggs + v.smallEggs + v.crackedEggs + v.damagedEggs >= 1, {
    message: 'Enter at least 1 collected egg across grades.',
    path: ['normalEggs'],
  });
export type CreateEggCollectionInput = z.infer<typeof createEggCollectionSchema>;

export const updateEggCollectionSchema = z
  .object({
    normalEggs: eggCountSchema.optional(),
    smallEggs: eggCountSchema.optional(),
    crackedEggs: eggCountSchema.optional(),
    damagedEggs: eggCountSchema.optional(),
    notes: z.string().trim().max(500).nullable().optional(),
  })
  .strict('Cannot modify flock, house, or collection date.')
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Provide at least one field to update.',
  });
export type UpdateEggCollectionInput = z.infer<typeof updateEggCollectionSchema>;

export const eggCollectionListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  flockId: z.coerce.number().int().positive().optional(),
  houseId: z.coerce.number().int().positive().optional(),
  from: isoDateStringSchema.optional(),
  to: isoDateStringSchema.optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type EggCollectionListQuery = z.infer<typeof eggCollectionListQuerySchema>;

export const eggSummaryQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(14),
  flockId: z.coerce.number().int().positive().optional(),
  houseId: z.coerce.number().int().positive().optional(),
});
export type EggSummaryQuery = z.infer<typeof eggSummaryQuerySchema>;

export const feedTypeCodeSchema = z
  .string({ required_error: 'Enter a feed code' })
  .trim()
  .min(2, 'Code must be at least 2 characters')
  .max(24, 'Code must be 24 characters or fewer')
  .regex(/^[A-Za-z0-9_-]+$/, 'Use letters, numbers, hyphens and underscores only')
  .transform((v) => v.toUpperCase());

const positiveKgSchema = z.coerce
  .number({ required_error: 'Enter quantity in kg', invalid_type_error: 'Enter a valid number' })
  .finite('Enter a valid number')
  .positive('Quantity must be greater than 0 kg')
  .max(100_000, 'Quantity is too large')
  .refine(hasAtMostThreeDecimals, 'Use at most 3 decimal places (grams)');

const nonZeroKgDeltaSchema = z.coerce
  .number({ required_error: 'Enter adjustment in kg', invalid_type_error: 'Enter a valid number' })
  .finite('Enter a valid number')
  .refine((v) => v !== 0, 'Adjustment cannot be zero')
  .refine((v) => Math.abs(v) <= 100_000, 'Adjustment is too large')
  .refine(hasAtMostThreeDecimals, 'Use at most 3 decimal places (grams)');

const idempotencyKeySchema = z
  .string({ required_error: 'Idempotency key is required' })
  .trim()
  .min(8, 'Idempotency key must be at least 8 characters')
  .max(100, 'Idempotency key is too long');

export const createFeedTypeSchema = z.object({
  code: feedTypeCodeSchema,
  name: z.string({ required_error: 'Enter feed type name' }).trim().min(2, 'Enter feed type name').max(100),
  description: optionalText(300),
  poultryCategory: z.enum(HOUSE_TYPES).optional(),
  lowStockThresholdKg: z.coerce
    .number({ invalid_type_error: 'Enter a valid threshold in kg' })
    .finite('Enter a valid number')
    .min(0, 'Threshold cannot be negative')
    .max(100_000, 'Threshold is too large')
    .refine(hasAtMostThreeDecimals, 'Use at most 3 decimal places (grams)')
    .optional(),
});
export type CreateFeedTypeInput = z.infer<typeof createFeedTypeSchema>;

export const updateFeedTypeSchema = z
  .object({
    name: z.string().trim().min(2, 'Enter feed type name').max(100).optional(),
    description: z.string().trim().max(300).nullable().optional(),
    poultryCategory: z.enum(HOUSE_TYPES).nullable().optional(),
    lowStockThresholdKg: z.coerce
      .number({ invalid_type_error: 'Enter a valid threshold in kg' })
      .finite('Enter a valid number')
      .min(0, 'Threshold cannot be negative')
      .max(100_000, 'Threshold is too large')
      .refine(hasAtMostThreeDecimals, 'Use at most 3 decimal places (grams)')
      .nullable()
      .optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Provide at least one field to update.',
  });
export type UpdateFeedTypeInput = z.infer<typeof updateFeedTypeSchema>;

export const recordFeedReceiptSchema = z.object({
  feedTypeId: z.coerce.number().int().positive('Choose a feed type'),
  quantityKg: positiveKgSchema,
  movementDate: isoDateStringSchema,
  referenceNo: optionalText(80),
  sourceRef: optionalText(150),
  notes: optionalText(500),
  idempotencyKey: idempotencyKeySchema,
});
export type RecordFeedReceiptInput = z.infer<typeof recordFeedReceiptSchema>;

export const recordFeedIssueSchema = z.object({
  feedTypeId: z.coerce.number().int().positive('Choose a feed type'),
  flockId: z.coerce.number().int().positive('Choose an active flock'),
  quantityKg: positiveKgSchema,
  movementDate: isoDateStringSchema,
  referenceNo: optionalText(80),
  notes: optionalText(500),
  idempotencyKey: idempotencyKeySchema,
});
export type RecordFeedIssueInput = z.infer<typeof recordFeedIssueSchema>;

export const recordFeedAdjustmentSchema = z.object({
  feedTypeId: z.coerce.number().int().positive('Choose a feed type'),
  quantityDeltaKg: nonZeroKgDeltaSchema,
  movementDate: isoDateStringSchema,
  reason: z.string({ required_error: 'Enter a reason' }).trim().min(3, 'Enter a reason').max(200),
  notes: optionalText(500),
  idempotencyKey: idempotencyKeySchema,
});
export type RecordFeedAdjustmentInput = z.infer<typeof recordFeedAdjustmentSchema>;

export const reverseFeedMovementSchema = z.object({
  reason: z.string({ required_error: 'Enter a reason for reversal' }).trim().min(3, 'Enter a reason for reversal').max(200),
  notes: optionalText(500),
  idempotencyKey: idempotencyKeySchema,
});
export type ReverseFeedMovementInput = z.infer<typeof reverseFeedMovementSchema>;

export const feedMovementListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  feedTypeId: z.coerce.number().int().positive().optional(),
  movementType: z.enum(FEED_MOVEMENT_TYPES).optional(),
  flockId: z.coerce.number().int().positive().optional(),
  houseId: z.coerce.number().int().positive().optional(),
  from: isoDateStringSchema.optional(),
  to: isoDateStringSchema.optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type FeedMovementListQuery = z.infer<typeof feedMovementListQuerySchema>;

export const feedSummaryQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(14),
});
export type FeedSummaryQuery = z.infer<typeof feedSummaryQuerySchema>;

// ─── Phase 3C: Poultry Health, Vaccination, Medication & Withdrawal ───

const positiveUnitsSchema = z.coerce
  .number({ required_error: 'Enter a quantity', invalid_type_error: 'Enter a whole number' })
  .int('Quantity must be a whole number in base units')
  .positive('Quantity must be greater than zero')
  .max(10_000_000, 'Quantity exceeds maximum limit');

const nonZeroUnitsDeltaSchema = z.coerce
  .number({ required_error: 'Enter an adjustment', invalid_type_error: 'Enter a whole number' })
  .int('Adjustment must be a whole number in base units')
  .refine((v) => v !== 0, 'Adjustment cannot be zero')
  .refine((v) => Math.abs(v) <= 10_000_000, 'Adjustment exceeds maximum limit');

export const createHealthIncidentSchema = z.object({
  flockId: z.coerce.number().int().positive('Choose an active flock'),
  incidentDate: isoDateStringSchema,
  title: z.string({ required_error: 'Enter a short title' }).trim().min(3, 'Title too short').max(140),
  observedSymptoms: z
    .string({ required_error: 'Describe observed symptoms' })
    .trim()
    .min(3, 'Describe observed symptoms')
    .max(1000),
  suspectedCondition: optionalText(200),
  severity: z.enum(HEALTH_SEVERITIES),
  affectedCount: z.coerce.number().int().min(0, 'Cannot be negative').max(1_000_000).optional(),
  followUpDate: isoDateStringSchema.optional(),
  followUpStatus: z.enum(FOLLOW_UP_STATUSES).default('PENDING'),
  notes: optionalText(1000),
});
export type CreateHealthIncidentInput = z.infer<typeof createHealthIncidentSchema>;

export const healthIncidentListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  flockId: z.coerce.number().int().positive().optional(),
  houseId: z.coerce.number().int().positive().optional(),
  severity: z.enum(HEALTH_SEVERITIES).optional(),
  status: z.enum(HEALTH_INCIDENT_STATUSES).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type HealthIncidentListQuery = z.infer<typeof healthIncidentListQuerySchema>;

export const healthObservationListQuerySchema = z.object({
  incidentId: z.coerce.number().int().positive().optional(),
  flockId: z.coerce.number().int().positive().optional(),
  severity: z.enum(HEALTH_SEVERITIES).optional(),
  from: isoDateStringSchema.optional(),
  to: isoDateStringSchema.optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type HealthObservationListQuery = z.infer<typeof healthObservationListQuerySchema>;

export const updateHealthObservationSchema = z
  .object({
    observedSymptoms: z.string().trim().min(3).max(1000).optional(),
    flockCondition: z.string().trim().min(2).max(200).optional(),
    severity: z.enum(HEALTH_SEVERITIES).optional(),
    affectedCount: z.coerce.number().int().min(0).max(1_000_000).nullable().optional(),
    notes: optionalText(1000),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Provide at least one field to update.',
  });
export type UpdateHealthObservationInput = z.infer<typeof updateHealthObservationSchema>;

export const veterinaryConsultationListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  flockId: z.coerce.number().int().positive().optional(),
  incidentId: z.coerce.number().int().positive().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type VeterinaryConsultationListQuery = z.infer<typeof veterinaryConsultationListQuerySchema>;

export const updateVeterinaryConsultationSchema = z
  .object({
    diagnosis: optionalText(300),
    recommendations: z.string().trim().min(3).max(1500).optional(),
    followUpDate: isoDateStringSchema.nullable().optional(),
    notes: optionalText(1000),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Provide at least one field to update.',
  });
export type UpdateVeterinaryConsultationInput = z.infer<typeof updateVeterinaryConsultationSchema>;

export const poultryHealthSummaryQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(14),
});
export type PoultryHealthSummaryQuery = z.infer<typeof poultryHealthSummaryQuerySchema>;

export const updateHealthIncidentSchema = z
  .object({
    severity: z.enum(HEALTH_SEVERITIES).optional(),
    status: z.enum(HEALTH_INCIDENT_STATUSES).optional(),
    suspectedCondition: optionalText(200),
    confirmedDiagnosis: optionalText(300),
    affectedCount: z.coerce.number().int().min(0).max(1_000_000).nullable().optional(),
    followUpDate: isoDateStringSchema.nullable().optional(),
    followUpStatus: z.enum(FOLLOW_UP_STATUSES).optional(),
    resolutionNotes: optionalText(1000),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Provide at least one field to update.',
  });
export type UpdateHealthIncidentInput = z.infer<typeof updateHealthIncidentSchema>;

export const createHealthObservationSchema = z
  .object({
    observationDate: isoDateStringSchema,
    observedSymptoms: z
      .string({ required_error: 'Describe observed symptoms' })
      .trim()
      .min(3, 'Describe observed symptoms')
      .max(1000),
    flockCondition: z
      .string({ required_error: 'Describe general flock condition' })
      .trim()
      .min(2, 'Describe general flock condition')
      .max(200),
    severity: z.enum(HEALTH_SEVERITIES),
    affectedCount: z.coerce.number().int().min(0).max(1_000_000).optional(),
    deceasedCount: z.coerce.number().int().min(0).max(1_000_000).default(0),
    existingMortalityEventId: z.coerce.number().int().positive().optional(),
    mortalityReason: optionalText(200),
    notes: optionalText(1000),
  })
  .superRefine((v, ctx) => {
    if (v.deceasedCount > 0 && !v.existingMortalityEventId && !v.mortalityReason) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['mortalityReason'],
        message: 'Provide a mortality reason or link an existing mortality event.',
      });
    }
  });
export type CreateHealthObservationInput = z.infer<typeof createHealthObservationSchema>;

export const createVeterinaryConsultationSchema = z.object({
  flockId: z.coerce.number().int().positive('Choose a flock'),
  incidentId: z.coerce.number().int().positive().optional(),
  consultationDate: isoDateStringSchema,
  vetName: z.string({ required_error: 'Enter veterinary officer name' }).trim().min(2).max(120),
  vetLicenseOrClinic: optionalText(150),
  vetContact: optionalText(60),
  diagnosis: optionalText(300),
  recommendations: z
    .string({ required_error: 'Enter veterinary recommendations' })
    .trim()
    .min(3, 'Enter veterinary recommendations')
    .max(1500),
  followUpDate: isoDateStringSchema.optional(),
  notes: optionalText(1000),
});
export type CreateVeterinaryConsultationInput = z.infer<typeof createVeterinaryConsultationSchema>;

export const createVaccineSchema = z.object({
  code: z
    .string({ required_error: 'Enter vaccine code' })
    .trim()
    .min(2)
    .max(30)
    .transform((s) => s.toUpperCase()),
  name: z.string({ required_error: 'Enter vaccine name' }).trim().min(2).max(120),
  description: optionalText(500),
  targetPoultryType: z.enum(VACCINE_TARGET_TYPES),
  diseasePrevented: z.string({ required_error: 'Enter disease prevented' }).trim().min(2).max(150),
  administrationMethod: z.enum(VACCINE_ADMIN_METHODS),
  manufacturer: optionalText(120),
  formulation: optionalText(120),
  storageInstructions: optionalText(300),
  referenceDoc: optionalText(200),
});
export type CreateVaccineInput = z.infer<typeof createVaccineSchema>;

export const updateVaccineSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    description: optionalText(500),
    targetPoultryType: z.enum(VACCINE_TARGET_TYPES).optional(),
    diseasePrevented: z.string().trim().min(2).max(150).optional(),
    administrationMethod: z.enum(VACCINE_ADMIN_METHODS).optional(),
    manufacturer: optionalText(120),
    formulation: optionalText(120),
    storageInstructions: optionalText(300),
    referenceDoc: optionalText(200),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Provide at least one field to update.',
  });
export type UpdateVaccineInput = z.infer<typeof updateVaccineSchema>;

export const vaccineListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  targetPoultryType: z.enum(VACCINE_TARGET_TYPES).optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
export type VaccineListQuery = z.infer<typeof vaccineListQuerySchema>;

export const createVaccinationScheduleSchema = z.object({
  scheduleName: optionalText(140),
  flockId: z.coerce.number().int().positive('Choose an active flock'),
  vaccineId: z.coerce.number().int().positive('Choose a vaccine'),
  scheduledDate: isoDateStringSchema,
  recommendedAgeDays: z.coerce.number().int().min(0).max(2000).optional(),
  recommendedStage: optionalText(120),
  veterinaryGuidanceSource: z
    .string({ required_error: 'Enter farm-approved veterinary guidance source' })
    .trim()
    .min(3, 'Specify veterinary guidance source')
    .max(200),
  vetInstructions: optionalText(500),
  assignedToId: z.coerce.number().int().positive().optional(),
  notes: optionalText(500),
});
export type CreateVaccinationScheduleInput = z.infer<typeof createVaccinationScheduleSchema>;

export const updateVaccinationScheduleSchema = z
  .object({
    scheduleName: optionalText(140),
    scheduledDate: isoDateStringSchema.optional(),
    recommendedAgeDays: z.coerce.number().int().min(0).max(2000).nullable().optional(),
    recommendedStage: optionalText(120),
    veterinaryGuidanceSource: z.string().trim().min(3).max(200).optional(),
    vetInstructions: optionalText(500),
    assignedToId: z.coerce.number().int().positive().nullable().optional(),
    notes: optionalText(500),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Provide at least one field to update.',
  });
export type UpdateVaccinationScheduleInput = z.infer<typeof updateVaccinationScheduleSchema>;

export const updateVaccinationScheduleStatusSchema = z
  .object({
    status: z.enum(['SCHEDULED', 'POSTPONED', 'MISSED', 'CANCELLED']),
    postponedToDate: isoDateStringSchema.optional(),
    statusReason: optionalText(300),
  })
  .superRefine((v, ctx) => {
    if (v.status === 'POSTPONED' && !v.postponedToDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['postponedToDate'],
        message: 'Provide a new date when postponing a vaccination schedule.',
      });
    }
    if ((v.status === 'MISSED' || v.status === 'CANCELLED' || v.status === 'POSTPONED') && !v.statusReason) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['statusReason'],
        message: 'Provide a reason for this schedule status change.',
      });
    }
  });
export type UpdateVaccinationScheduleStatusInput = z.infer<typeof updateVaccinationScheduleStatusSchema>;

export const vaccinationScheduleListQuerySchema = z.object({
  flockId: z.coerce.number().int().positive().optional(),
  vaccineId: z.coerce.number().int().positive().optional(),
  status: z.enum(VACCINATION_SCHEDULE_STATUSES).optional(),
  overdueOnly: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type VaccinationScheduleListQuery = z.infer<typeof vaccinationScheduleListQuerySchema>;

export const recordVaccinationSchema = z
  .object({
    scheduleId: z.coerce.number().int().positive().optional(),
    flockId: z.coerce.number().int().positive('Choose an active flock'),
    vaccineId: z.coerce.number().int().positive('Choose a vaccine'),
    administeredDate: isoDateStringSchema,
    birdsCovered: z.coerce.number().int().positive('Birds covered must be greater than zero').max(1_000_000),
    birdsMissed: z.coerce.number().int().min(0, 'Cannot be negative').max(1_000_000).default(0),
    administrationMethod: z.enum(VACCINE_ADMIN_METHODS),
    batchNumber: z.string({ required_error: 'Enter vaccine batch/lot number' }).trim().min(1).max(80),
    expiryDate: isoDateStringSchema,
    veterinaryProfessional: optionalText(150),
    dosageInstructions: optionalText(300),
    idempotencyKey: idempotencyKeySchema.optional(),
    notes: optionalText(500),
  })
  .superRefine((v, ctx) => {
    if (v.expiryDate < v.administeredDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['expiryDate'],
        message: 'Cannot administer an expired vaccine batch.',
      });
    }
  });
export type RecordVaccinationInput = z.infer<typeof recordVaccinationSchema>;

export const vaccinationRecordListQuerySchema = z.object({
  flockId: z.coerce.number().int().positive().optional(),
  vaccineId: z.coerce.number().int().positive().optional(),
  from: isoDateStringSchema.optional(),
  to: isoDateStringSchema.optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type VaccinationRecordListQuery = z.infer<typeof vaccinationRecordListQuerySchema>;

export const createMedicationSchema = z.object({
  code: z
    .string({ required_error: 'Enter medication code' })
    .trim()
    .min(2)
    .max(30)
    .transform((s) => s.toUpperCase()),
  name: z.string({ required_error: 'Enter medication name' }).trim().min(2).max(120),
  activeIngredient: z.string({ required_error: 'Enter active ingredient' }).trim().min(2).max(150),
  productType: z.enum(MEDICATION_PRODUCT_TYPES),
  manufacturer: optionalText(120),
  formulation: z.enum(MEDICATION_FORMULATIONS),
  baseUnit: z.enum(MEDICATION_BASE_UNITS),
  lowStockThresholdUnits: z.coerce.number().int().min(0).max(10_000_000).optional(),
  storageInstructions: optionalText(300),
  supplierRef: optionalText(150),
  description: optionalText(500),
});
export type CreateMedicationInput = z.infer<typeof createMedicationSchema>;

export const updateMedicationSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    activeIngredient: z.string().trim().min(2).max(150).optional(),
    productType: z.enum(MEDICATION_PRODUCT_TYPES).optional(),
    manufacturer: optionalText(120),
    formulation: z.enum(MEDICATION_FORMULATIONS).optional(),
    lowStockThresholdUnits: z.coerce.number().int().min(0).max(10_000_000).nullable().optional(),
    storageInstructions: optionalText(300),
    supplierRef: optionalText(150),
    description: optionalText(500),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Provide at least one field to update.',
  });
export type UpdateMedicationInput = z.infer<typeof updateMedicationSchema>;

export const medicationListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  productType: z.enum(MEDICATION_PRODUCT_TYPES).optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  nearExpiryDays: z.coerce.number().int().min(1).max(365).default(30),
});
export type MedicationListQuery = z.infer<typeof medicationListQuerySchema>;

const positiveMedQuantitySchema = z.coerce
  .number({ required_error: 'Enter a quantity', invalid_type_error: 'Enter a valid number' })
  .finite('Quantity must be finite')
  .positive('Quantity must be greater than zero')
  .max(10_000_000, 'Quantity exceeds maximum limit');

export const receiveMedicationStockSchema = z
  .object({
    medicationId: z.coerce.number().int().positive('Choose a medication'),
    batchNumber: z.string({ required_error: 'Enter batch number' }).trim().min(1).max(80),
    expiryDate: isoDateStringSchema,
    quantity: positiveMedQuantitySchema,
    unit: z.enum(MEDICATION_BASE_UNITS).optional(),
    movementDate: isoDateStringSchema,
    supplierRef: optionalText(150),
    referenceNo: optionalText(80),
    notes: optionalText(500),
    idempotencyKey: idempotencyKeySchema,
  })
  .superRefine((v, ctx) => {
    if (v.expiryDate < v.movementDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['expiryDate'],
        message: 'Cannot receive an already-expired medication batch.',
      });
    }
  });
export type ReceiveMedicationStockInput = z.infer<typeof receiveMedicationStockSchema>;

export const issueMedicationStockSchema = z.object({
  medicationId: z.coerce.number().int().positive('Choose a medication'),
  batchId: z.coerce.number().int().positive('Choose a medication batch'),
  quantity: positiveMedQuantitySchema,
  unit: z.enum(MEDICATION_BASE_UNITS).optional(),
  movementDate: isoDateStringSchema,
  referenceNo: optionalText(80),
  reason: z.string({ required_error: 'Enter an issue reason' }).trim().min(3, 'Enter a reason').max(200),
  notes: optionalText(500),
  idempotencyKey: idempotencyKeySchema,
});
export type IssueMedicationStockInput = z.infer<typeof issueMedicationStockSchema>;

export const adjustMedicationStockSchema = z.object({
  medicationId: z.coerce.number().int().positive('Choose a medication'),
  batchId: z.coerce.number().int().positive('Choose a medication batch'),
  direction: z.enum(['POSITIVE', 'NEGATIVE']),
  quantity: positiveMedQuantitySchema,
  unit: z.enum(MEDICATION_BASE_UNITS).optional(),
  movementDate: isoDateStringSchema,
  reason: z.string({ required_error: 'Enter a reason' }).trim().min(3, 'Enter a reason').max(200),
  notes: optionalText(500),
  idempotencyKey: idempotencyKeySchema,
});
export type AdjustMedicationStockInput = z.infer<typeof adjustMedicationStockSchema>;

export const medicationMovementListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  medicationId: z.coerce.number().int().positive().optional(),
  batchId: z.coerce.number().int().positive().optional(),
  movementType: z.enum(MEDICATION_MOVEMENT_TYPES).optional(),
  from: isoDateStringSchema.optional(),
  to: isoDateStringSchema.optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type MedicationMovementListQuery = z.infer<typeof medicationMovementListQuerySchema>;

export const medicationSummaryQuerySchema = z.object({
  nearExpiryDays: z.coerce.number().int().min(1).max(365).default(30),
});
export type MedicationSummaryQuery = z.infer<typeof medicationSummaryQuerySchema>;

export const reverseMedicationMovementSchema = z.object({
  reason: z.string({ required_error: 'Enter a reversal reason' }).trim().min(3).max(200),
  notes: optionalText(500),
  idempotencyKey: idempotencyKeySchema,
});
export type ReverseMedicationMovementInput = z.infer<typeof reverseMedicationMovementSchema>;

export const createTreatmentSchema = z
  .object({
    reference: z
      .string()
      .trim()
      .max(40)
      .transform((s) => (s === '' ? undefined : s.toUpperCase()))
      .refine((s) => s === undefined || s.length >= 2, 'Reference must be at least 2 characters')
      .optional(),
    flockId: z.coerce.number().int().positive('Choose an active flock'),
    incidentId: z.coerce.number().int().positive().optional(),
    consultationId: z.coerce.number().int().positive().optional(),
    medicationId: z.coerce.number().int().positive('Choose a medication'),
    reason: z.string({ required_error: 'Enter reason for treatment' }).trim().min(3).max(300),
    vetInstructionSource: z
      .string({ required_error: 'Enter veterinary instruction source' })
      .trim()
      .min(3, 'Specify veterinary prescription or approved product instruction source')
      .max(250),
    prescribingVet: optionalText(150),
    startDate: isoDateStringSchema,
    endDate: isoDateStringSchema.optional(),
    dosageInstructions: z.string({ required_error: 'Enter dosage instructions' }).trim().min(2).max(300),
    administrationMethod: z.string({ required_error: 'Enter administration method' }).trim().min(2).max(120),
    frequency: z.string({ required_error: 'Enter frequency' }).trim().min(2).max(120),
    responsibleUserId: z.coerce.number().int().positive().optional(),
    status: z.enum(['PLANNED', 'ACTIVE']).default('PLANNED'),
    notes: optionalText(1000),
  })
  .superRefine((v, ctx) => {
    if (v.endDate && v.endDate < v.startDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endDate'],
        message: 'Treatment end date cannot be earlier than start date.',
      });
    }
  });
export type CreateTreatmentInput = z.infer<typeof createTreatmentSchema>;

export const updateTreatmentSchema = z
  .object({
    reason: z.string().trim().min(3).max(300).optional(),
    vetInstructionSource: z.string().trim().min(3).max(250).optional(),
    prescribingVet: optionalText(150).nullable(),
    startDate: isoDateStringSchema.optional(),
    endDate: isoDateStringSchema.nullable().optional(),
    dosageInstructions: z.string().trim().min(2).max(300).optional(),
    administrationMethod: z.string().trim().min(2).max(120).optional(),
    frequency: z.string().trim().min(2).max(120).optional(),
    responsibleUserId: z.coerce.number().int().positive().optional(),
    notes: optionalText(1000).nullable(),
  })
  .superRefine((v, ctx) => {
    if (v.startDate && v.endDate && v.endDate < v.startDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endDate'],
        message: 'Treatment end date cannot be earlier than start date.',
      });
    }
  });
export type UpdateTreatmentInput = z.infer<typeof updateTreatmentSchema>;

export const recordTreatmentAdministrationSchema = z.object({
  eventDate: isoDateStringSchema,
  batchId: z.coerce.number().int().positive('Choose a medication batch'),
  quantity: positiveMedQuantitySchema,
  unit: z.enum(MEDICATION_BASE_UNITS, { errorMap: () => ({ message: 'Choose a valid medication unit' }) }),
  birdsAdministered: z.coerce
    .number({ invalid_type_error: 'Enter birds administered' })
    .int('Birds administered must be a whole number')
    .positive('Birds administered must be at least 1')
    .max(1_000_000, 'Birds administered exceeds limit'),
  administrationMethod: optionalText(120),
  administeredById: z.coerce.number().int().positive().optional(),
  detail: optionalText(300),
  notes: optionalText(500),
  idempotencyKey: idempotencyKeySchema,
});
export type RecordTreatmentAdministrationInput = z.infer<typeof recordTreatmentAdministrationSchema>;

export const updateTreatmentStatusSchema = z
  .object({
    status: z.enum(TREATMENT_STATUSES),
    statusReason: optionalText(300),
    endDate: isoDateStringSchema.optional(),
  })
  .superRefine((v, ctx) => {
    if (v.status === 'DISCONTINUED' && (!v.statusReason || v.statusReason.trim().length < 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['statusReason'],
        message: 'Cancellation/discontinuation reason is required (at least 3 characters).',
      });
    }
  });
export type UpdateTreatmentStatusInput = z.infer<typeof updateTreatmentStatusSchema>;

export const treatmentListQuerySchema = z.object({
  search: optionalText(80),
  flockId: z.coerce.number().int().positive().optional(),
  medicationId: z.coerce.number().int().positive().optional(),
  incidentId: z.coerce.number().int().positive().optional(),
  status: z.enum(TREATMENT_STATUSES).optional(),
  from: isoDateStringSchema.optional(),
  to: isoDateStringSchema.optional(),
  sortBy: z.enum(['startDate', 'createdAt', 'reference', 'status']).default('startDate'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const createWithdrawalRestrictionSchema = z
  .object({
    flockId: z.coerce.number().int().positive('Choose a flock'),
    treatmentId: z.coerce.number().int().positive('Choose a treatment'),
    administrationId: z.coerce.number().int().positive('Choose a medication administration record'),
    medicationId: z.coerce.number().int().positive('Choose a medication'),
    restrictionType: z.enum(WITHDRAWAL_RESTRICTION_TYPES).optional(),
    withdrawalDays: z.coerce.number().int('Withdrawal days must be a whole number').min(0).max(365).optional(),
    eggWithdrawalDays: z.coerce.number().int('Withdrawal days must be a whole number').min(0).max(365).optional(),
    meatWithdrawalDays: z.coerce.number().int('Withdrawal days must be a whole number').min(0).max(365).optional(),
    instructionSource: z
      .string({ required_error: 'Enter veterinary or product label source' })
      .trim()
      .min(3, 'Specify veterinary or product instruction source')
      .max(250),
    prescribingVet: optionalText(150),
    vetInstructions: z
      .string({ required_error: 'Veterinary or label withdrawal instructions are required.' })
      .trim()
      .min(3, 'Veterinary or label withdrawal instructions are required.')
      .max(1000),
    notes: optionalText(500),
  })
  .superRefine((v, ctx) => {
    if (v.restrictionType !== undefined) {
      if (v.withdrawalDays === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['withdrawalDays'],
          message: 'Specify withdrawalDays for the selected restrictionType.',
        });
      }
    } else if (v.eggWithdrawalDays === undefined && v.meatWithdrawalDays === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['restrictionType'],
        message: 'Specify restrictionType (EGG or MEAT) or explicit eggWithdrawalDays/meatWithdrawalDays.',
      });
    }
  });
export type CreateWithdrawalRestrictionInput = z.infer<typeof createWithdrawalRestrictionSchema>;

export const amendWithdrawalRestrictionSchema = z.object({
  withdrawalDays: z.coerce
    .number({ invalid_type_error: 'Enter withdrawal days' })
    .int('Withdrawal days must be a whole number')
    .min(1, 'Amended withdrawal duration must be at least 1 day')
    .max(365, 'Withdrawal days cannot exceed 365'),
  instructionSource: z
    .string({ required_error: 'Enter veterinary or product label source' })
    .trim()
    .min(3, 'Specify veterinary or product instruction source')
    .max(250),
  prescribingVet: optionalText(150),
  vetInstructions: z
    .string({ required_error: 'Enter veterinary withdrawal instructions' })
    .trim()
    .min(3, 'Veterinary or label withdrawal instructions are required.')
    .max(1000),
  amendmentReason: z
    .string({ required_error: 'Enter amendment reason' })
    .trim()
    .min(3, 'Amendment reason is required (at least 3 characters).')
    .max(300),
  notes: optionalText(500),
});
export type AmendWithdrawalRestrictionInput = z.infer<typeof amendWithdrawalRestrictionSchema>;

export const clearWithdrawalRestrictionSchema = z.object({
  clearanceReason: z
    .string({ required_error: 'Enter clearance reason' })
    .trim()
    .min(3, 'Clearance reason is required (at least 3 characters).')
    .max(300),
  clearanceEvidenceSource: z
    .string({ required_error: 'Enter veterinary clearance evidence' })
    .trim()
    .min(3, 'Veterinary clearance evidence source is required.')
    .max(250),
});
export type ClearWithdrawalRestrictionInput = z.infer<typeof clearWithdrawalRestrictionSchema>;

export const withdrawalListQuerySchema = z.object({
  flockId: z.coerce.number().int().positive().optional(),
  treatmentId: z.coerce.number().int().positive().optional(),
  administrationId: z.coerce.number().int().positive().optional(),
  medicationId: z.coerce.number().int().positive().optional(),
  restrictionType: z.enum(WITHDRAWAL_RESTRICTION_TYPES).optional(),
  status: z.enum(WITHDRAWAL_STATUSES).optional(),
  activeOnDate: isoDateStringSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const withdrawalEligibilityQuerySchema = z.object({
  flockId: z.coerce.number().int().positive('Choose a flock'),
  restrictionType: z.enum(WITHDRAWAL_RESTRICTION_TYPES, {
    errorMap: () => ({ message: 'Restriction type must be EGG or MEAT' }),
  }),
  checkDate: isoDateStringSchema,
});

export const treatmentSummaryQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30),
});
export type TreatmentSummaryQuery = z.infer<typeof treatmentSummaryQuerySchema>;

export const withdrawalSummaryQuerySchema = z.object({
  expiringSoonDays: z.coerce.number().int().min(1).max(30).default(3),
});
export type WithdrawalSummaryQuery = z.infer<typeof withdrawalSummaryQuerySchema>;

export const healthOperationsDashboardQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30),
  nearExpiryDays: z.coerce.number().int().min(1).max(180).default(30),
  expiringSoonDays: z.coerce.number().int().min(1).max(30).default(3),
});
export type HealthOperationsDashboardQuery = z.infer<typeof healthOperationsDashboardQuerySchema>;

// ─── Phase 4B: Product Catalogue & Saleable Stock Allocation ─────────────────

export const productSkuSchema = z
  .string({ required_error: 'Enter a product SKU' })
  .trim()
  .min(2, 'SKU must be at least 2 characters')
  .max(32, 'SKU must be 32 characters or fewer')
  .regex(/^[A-Za-z0-9_-]+$/, 'SKU may use letters, numbers, hyphens, and underscores only')
  .transform((v) => v.toUpperCase());

export const productImageUrlSchema = z
  .string()
  .trim()
  .max(500, 'Image URL must be 500 characters or fewer')
  .optional()
  .nullable()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || isValidHttpsImageUrl(v), {
    message: 'Image URL must be a valid https:// URL',
  });

export const productIdempotencyKeySchema = z
  .string({ required_error: 'Missing idempotency key' })
  .trim()
  .min(8, 'Idempotency key must be at least 8 characters')
  .max(120, 'Idempotency key must be 120 characters or fewer')
  .regex(/^[A-Za-z0-9_.:-]+$/, 'Invalid idempotency key format');

export const createProductSchema = z
  .object({
    sku: productSkuSchema,
    name: z.string({ required_error: 'Enter product name' }).trim().min(2, 'Enter product name').max(120),
    category: z.enum(PRODUCT_CATEGORIES, { required_error: 'Choose a category' }),
    description: z.string().trim().max(1000).optional().nullable().transform((v) => (v ? v : null)),
    imageUrl: productImageUrlSchema,
    saleUnitLabel: z.string({ required_error: 'Enter sale unit label' }).trim().min(1).max(60),
    eggPackagingUnitId: z.coerce.number().int().positive().optional().nullable(),
    baseUnitType: z.enum(PRODUCT_BASE_UNIT_TYPES, { required_error: 'Choose a base unit type' }),
    baseUnitsPerSaleUnit: z.coerce.number().int().min(1).max(MAX_SAFE_PRODUCT_UNITS).default(1),
    unitPriceMinor: z.coerce.number().int().min(1, 'Selling price must be greater than zero').max(100_000_000),
    lowStockThresholdUnits: z.coerce.number().int().min(0).max(MAX_SAFE_PRODUCT_UNITS).optional().nullable(),
    isActive: z.boolean().default(true),
    isCustomerVisible: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    if (v.category === 'EGGS' && v.baseUnitType !== 'EGG_PIECES') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['baseUnitType'],
        message: 'Egg products must use EGG_PIECES as the base unit type.',
      });
    }
    if (v.category === 'POULTRY' && v.baseUnitType === 'EGG_PIECES') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['baseUnitType'],
        message: 'Live poultry products cannot use EGG_PIECES.',
      });
    }
    if (v.eggPackagingUnitId && v.category !== 'EGGS') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['eggPackagingUnitId'],
        message: 'Egg packaging configuration may only be linked to EGGS products.',
      });
    }
  });
export type CreateProductInput = z.infer<typeof createProductSchema>;

export const updateProductSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().max(1000).optional().nullable(),
    imageUrl: productImageUrlSchema,
    saleUnitLabel: z.string().trim().min(1).max(60).optional(),
    eggPackagingUnitId: z.coerce.number().int().positive().optional(),
    unitPriceMinor: z.coerce.number().int().min(1, 'Selling price must be greater than zero').max(100_000_000).optional(),
    lowStockThresholdUnits: z.coerce.number().int().min(0).max(MAX_SAFE_PRODUCT_UNITS).optional().nullable(),
    isActive: z.boolean().optional(),
    isCustomerVisible: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((val) => val !== undefined), {
    message: 'Provide at least one product field to update.',
  });
export type UpdateProductInput = z.infer<typeof updateProductSchema>;

export const allocateProductStockSchema = z.object({
  movementType: z.enum(['ALLOCATE_IN', 'DEALLOCATE_OUT']),
  quantityUnits: z.coerce.number().int().min(1).max(MAX_SAFE_PRODUCT_UNITS),
  movementDate: isoDateStringSchema,
  sourceFlockId: z.coerce.number().int().positive().optional().nullable(),
  eggCollectionAllocations: z
    .array(
      z.object({
        eggCollectionId: z.coerce.number().int().positive(),
        allocatedEggs: z.coerce.number().int().min(1).max(MAX_SAFE_PRODUCT_UNITS),
      }),
    )
    .optional(),
  idempotencyKey: productIdempotencyKeySchema,
  reason: z.string({ required_error: 'Enter a reason' }).trim().min(2).max(300),
  notes: z.string().trim().max(500).optional().nullable(),
});
export type AllocateProductStockInput = z.infer<typeof allocateProductStockSchema>;

export const adjustProductStockSchema = z.object({
  quantityDeltaUnits: z.coerce
    .number()
    .int()
    .min(-MAX_SAFE_PRODUCT_UNITS)
    .max(MAX_SAFE_PRODUCT_UNITS)
    .refine((v) => v !== 0, 'Adjustment delta cannot be zero'),
  movementDate: isoDateStringSchema,
  idempotencyKey: productIdempotencyKeySchema,
  reason: z.string({ required_error: 'Enter adjustment reason' }).trim().min(2).max(300),
  notes: z.string().trim().max(500).optional().nullable(),
});
export type AdjustProductStockInput = z.infer<typeof adjustProductStockSchema>;

export const reverseProductMovementSchema = z.object({
  idempotencyKey: productIdempotencyKeySchema,
  reason: z.string({ required_error: 'Enter reversal reason' }).trim().min(2).max(300),
  notes: z.string().trim().max(500).optional().nullable(),
});
export type ReverseProductMovementInput = z.infer<typeof reverseProductMovementSchema>;

export const productListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  category: z.enum(PRODUCT_CATEGORIES).optional(),
  isActive: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  isCustomerVisible: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
});
export type ProductListQuery = z.infer<typeof productListQuerySchema>;

export const catalogueQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  category: z.enum(PRODUCT_CATEGORIES).optional(),
});
export type CatalogueQuery = z.infer<typeof catalogueQuerySchema>;

export const productMovementListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type ProductMovementListQuery = z.infer<typeof productMovementListQuerySchema>;

// ─── Phase 4C.1 Customer Ordering, Payments & Fulfilment ─────────────────────

export const cartUpsertItemSchema = z
  .object({
    productId: z.coerce.number().int().positive('Select a valid product.'),
    quantityUnits: z.coerce
      .number()
      .int('Quantity must be a whole number.')
      .min(1, 'Quantity must be at least 1.')
      .max(MAX_SAFE_PRODUCT_UNITS),
  })
  .strict();
export type CartUpsertItemInput = z.infer<typeof cartUpsertItemSchema>;

export const createDeliveryZoneSchema = z
  .object({
    name: z.string({ required_error: 'Enter zone name' }).trim().min(2).max(80),
    deliveryMode: z.enum(DELIVERY_MODES).default('BODA'),
    description: z.string().trim().max(300).optional().nullable(),
    feeMinor: z.coerce.number().int('Fee must be integer minor units').min(0).max(10_000_000).nullable().optional(),
    isActive: z.boolean().default(true),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.isActive && (v.feeMinor === null || v.feeMinor === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['feeMinor'],
        message: 'Set a delivery fee before activating this zone.',
      });
    }
  });
export type CreateDeliveryZoneInput = z.infer<typeof createDeliveryZoneSchema>;

export const updateDeliveryZoneSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    deliveryMode: z.enum(DELIVERY_MODES).optional(),
    description: z.string().trim().max(300).optional().nullable(),
    feeMinor: z.coerce.number().int('Fee must be integer minor units').min(0).max(10_000_000).nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.values(v).some((val) => val !== undefined), {
    message: 'Provide at least one delivery zone field to update.',
  })
  .superRefine((v, ctx) => {
    if (v.isActive === true && v.feeMinor === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['feeMinor'],
        message: 'Set a delivery fee before activating this zone.',
      });
    }
  });
export type UpdateDeliveryZoneInput = z.infer<typeof updateDeliveryZoneSchema>;

export const createOrderSchema = z
  .object({
    fulfilmentMethod: z.enum(FULFILMENT_METHODS, { required_error: 'Choose collection or delivery.' }),
    paymentMethod: z.enum(PAYMENT_METHODS, { required_error: 'Choose a payment method.' }),
    deliveryZoneId: z.coerce.number().int().positive().optional().nullable(),
    deliveryAddress: z.string().trim().max(300).optional().nullable(),
    deliveryPhone: z.string().trim().min(7).max(25).optional().nullable(),
    notes: z.string().trim().max(500).optional().nullable(),
    idempotencyKey: productIdempotencyKeySchema,
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.fulfilmentMethod === 'FARM_DELIVERY') {
      if (!v.deliveryZoneId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['deliveryZoneId'],
          message: 'Select a delivery zone for farm delivery.',
        });
      }
      if (!v.deliveryAddress || v.deliveryAddress.trim().length < 3) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['deliveryAddress'],
          message: 'Enter a delivery address.',
        });
      }
      if (!v.deliveryPhone) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['deliveryPhone'],
          message: 'Enter a contact phone number for delivery.',
        });
      }
    }
  });
export type CreateOrderInput = z.infer<typeof createOrderSchema>;

export const orderListQuerySchema = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
  fulfilmentMethod: z.enum(FULFILMENT_METHODS).optional(),
  paymentReported: z
    .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
    .optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type OrderListQuery = z.infer<typeof orderListQuerySchema>;

export const cancelOrderSchema = z
  .object({
    reason: z.string({ required_error: 'Enter a cancellation reason' }).trim().min(3).max(300),
  })
  .strict();
export type CancelOrderInput = z.infer<typeof cancelOrderSchema>;

export const updateOrderStatusSchema = z
  .object({
    toStatus: z.enum(ORDER_STATUSES),
    reason: z.string().trim().max(300).optional().nullable(),
    deliveryNote: z.string().trim().max(300).optional().nullable(),
    refundArranged: z.boolean().optional(),
    paymentOverride: z.boolean().optional(),
    paymentOverrideReason: z.string().trim().max(300).optional().nullable(),
  })
  .strict();
export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>;

export const verifyOrderPaymentSchema = z
  .object({
    amountReceivedMinor: z.coerce
      .number()
      .int('Amount must be integer minor units')
      .min(1)
      .max(100_000_000)
      .optional(),
    notes: z.string().trim().max(300).optional().nullable(),
  })
  .strict();
export type VerifyOrderPaymentInput = z.infer<typeof verifyOrderPaymentSchema>;

export const rejectOrderPaymentSchema = z
  .object({
    reason: z
      .string({ required_error: 'Enter a rejection reason' })
      .trim()
      .min(3, 'Enter at least 3 characters')
      .max(300),
  })
  .strict();
export type RejectOrderPaymentInput = z.infer<typeof rejectOrderPaymentSchema>;

export const recordInPersonPaymentSchema = z
  .object({
    method: z.enum(['CASH', 'MPESA_MANUAL']),
    amountMinor: z.coerce
      .number()
      .int('Amount must be integer minor units')
      .min(1)
      .max(100_000_000),
    externalRef: z.string().trim().min(3).max(80).optional().nullable(),
    idempotencyKey: productIdempotencyKeySchema,
  })
  .strict();
export type RecordInPersonPaymentInput = z.infer<typeof recordInPersonPaymentSchema>;

export function normalizeKenyanMobilePhone(raw: string): string | null {
  const compact = raw.trim().replace(/[\s()-]/g, '');
  const noPlus = compact.startsWith('+') ? compact.slice(1) : compact;
  const localMatch = /^0([71]\d{8})$/.exec(noPlus);
  if (localMatch) return `254${localMatch[1]}`;
  const intlMatch = /^254([71]\d{8})$/.exec(noPlus);
  if (intlMatch) return `254${intlMatch[1]}`;
  return null;
}

export const kenyanMobilePhoneSchema = z
  .string()
  .trim()
  .transform((val, ctx) => {
    const normalized = normalizeKenyanMobilePhone(val);
    if (!normalized) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Enter a valid Kenyan mobile number (e.g. 07XX XXX XXX or 01XX XXX XXX).',
      });
      return z.NEVER;
    }
    return normalized;
  });

export const reportMpesaPaymentSchema = z
  .object({
    transactionCode: z
      .string({ required_error: 'Enter the M-Pesa transaction code' })
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{10}$/, 'Enter a valid 10-character M-Pesa code (letters and digits only)'),
    amountMinor: z.coerce.number().int('Amount must be integer minor units').min(1).max(100_000_000),
    payerPhone: z.preprocess(
      (v) => (v === null || v === undefined || (typeof v === 'string' && v.trim() === '') ? undefined : v),
      kenyanMobilePhoneSchema.optional(),
    ),
    idempotencyKey: productIdempotencyKeySchema,
  })
  .strict();
export type ReportMpesaPaymentInput = z.infer<typeof reportMpesaPaymentSchema>;

export const recordPaymentAttemptSchema = z
  .object({
    method: z.enum(PAYMENT_METHODS),
    amountMinor: z.coerce.number().int('Amount must be integer minor units').min(1).max(100_000_000),
    externalRef: z.string().trim().min(3).max(80).optional().nullable(),
    idempotencyKey: productIdempotencyKeySchema,
  })
  .strict();
export type RecordPaymentAttemptInput = z.infer<typeof recordPaymentAttemptSchema>;

export const verifyManualPaymentSchema = z
  .object({
    externalRef: z.string().trim().min(3).max(80).optional().nullable(),
    notes: z.string().trim().max(300).optional().nullable(),
  })
  .strict();
export type VerifyManualPaymentInput = z.infer<typeof verifyManualPaymentSchema>;

export const createRefundSchema = z
  .object({
    paymentTransactionId: z.coerce.number().int().positive(),
    amountMinor: z.coerce.number().int('Refund amount must be integer minor units').min(1).max(100_000_000),
    reason: z.string({ required_error: 'Enter refund reason' }).trim().min(3).max(300),
    idempotencyKey: productIdempotencyKeySchema,
  })
  .strict();
export type CreateRefundInput = z.infer<typeof createRefundSchema>;

export const recordDeliveryProofSchema = z
  .object({
    recipientName: z.string({ required_error: 'Enter recipient name' }).trim().min(2).max(120),
    deliveredAt: isoDateStringSchema,
    proofNotes: z.string().trim().max(500).optional().nullable(),
  })
  .strict();
export type RecordDeliveryProofInput = z.infer<typeof recordDeliveryProofSchema>;

// ─── Phase 5A: Finance ───────────────────────────────────────────────────────

export const financeEntryTypeSchema = z.enum(FINANCE_ENTRY_TYPES);
export const financeSourceTypeSchema = z.enum(FINANCE_SOURCE_TYPES);

export const createFinanceCategorySchema = z
  .object({
    name: z
      .string({ required_error: 'Enter a category name' })
      .trim()
      .min(2, 'Category name must be at least 2 characters')
      .max(80, 'Category name must be 80 characters or fewer'),
    type: financeEntryTypeSchema,
  })
  .strict();
export type CreateFinanceCategoryInput = z.infer<typeof createFinanceCategorySchema>;

export const updateFinanceCategorySchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    type: financeEntryTypeSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Provide at least one field to update.',
  });
export type UpdateFinanceCategoryInput = z.infer<typeof updateFinanceCategorySchema>;

const financeAmountMinorSchema = z.coerce
  .number({ required_error: 'Enter an amount' })
  .int('Amount must be integer minor units')
  .min(1, 'Amount must be greater than 0')
  .max(2_147_483_647, 'Amount exceeds maximum limit');

export const createFinanceEntrySchema = z
  .object({
    entryDate: isoDateStringSchema,
    type: financeEntryTypeSchema,
    categoryId: z.coerce.number().int().positive('Choose a category'),
    amountMinor: financeAmountMinorSchema,
    description: z
      .string({ required_error: 'Enter a description' })
      .trim()
      .min(2, 'Description must be at least 2 characters')
      .max(300, 'Description must be 300 characters or fewer'),
  })
  .strict();
export type CreateFinanceEntryInput = z.infer<typeof createFinanceEntrySchema>;

export const updateFinanceEntrySchema = z
  .object({
    entryDate: isoDateStringSchema.optional(),
    categoryId: z.coerce.number().int().positive('Choose a category').optional(),
    amountMinor: financeAmountMinorSchema.optional(),
    description: z.string().trim().min(2).max(300).optional(),
  })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Provide at least one field to update.',
  });
export type UpdateFinanceEntryInput = z.infer<typeof updateFinanceEntrySchema>;

export const voidFinanceEntrySchema = z
  .object({
    reason: z
      .string({ required_error: 'Enter a void reason' })
      .trim()
      .min(3, 'Void reason must be at least 3 characters')
      .max(300),
  })
  .strict();
export type VoidFinanceEntryInput = z.infer<typeof voidFinanceEntrySchema>;

export const financeEntryListQuerySchema = z.object({
  from: isoDateStringSchema.optional(),
  to: isoDateStringSchema.optional(),
  type: financeEntryTypeSchema.optional(),
  categoryId: z.coerce.number().int().positive().optional(),
  source: z.enum(['ALL', 'MANUAL', ...FINANCE_SOURCE_TYPES]).default('ALL'),
  includeVoided: z
    .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
    .default(true),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type FinanceEntryListQuery = z.infer<typeof financeEntryListQuerySchema>;

export const financeSummaryQuerySchema = z.object({
  from: isoDateStringSchema.optional(),
  to: isoDateStringSchema.optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});
export type FinanceSummaryQuery = z.infer<typeof financeSummaryQuerySchema>;

// ─── Phase 6A: Dispatch & Drivers ────────────────────────────────────────────

export const deliveryListQuerySchema = z.object({
  tab: z.enum(['READY', 'ON_THE_WAY', 'DONE', 'PROBLEMS']).optional(),
  status: z.enum(DELIVERY_STATUSES).optional(),
  deliveryMode: z.enum(DELIVERY_MODES).optional(),
  zoneId: z.coerce.number().int().positive().optional(),
  driverId: z.coerce.number().int().positive().optional(),
  date: isoDateStringSchema.optional(),
  stale: z
    .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type DeliveryListQuery = z.infer<typeof deliveryListQuerySchema>;

export const assignDeliverySchema = z
  .object({
    driverId: z.coerce.number().int().positive().optional(),
    riderName: z.string().trim().min(2, 'Enter rider name').max(80).optional(),
    riderPhone: z.string().trim().optional(),
    dispatcherNote: z.string().trim().max(300).optional().nullable(),
  })
  .strict()
  .superRefine((v, ctx) => {
    const hasDriver = v.driverId !== undefined;
    const hasOutside = Boolean(v.riderName) || Boolean(v.riderPhone);
    if (hasDriver && hasOutside) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Choose either a registered driver or an outside rider, not both.',
      });
      return;
    }
    if (!hasDriver && !hasOutside) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Select a driver or enter an outside rider name and phone.',
      });
      return;
    }
    if (hasOutside) {
      if (!v.riderName || v.riderName.trim().length < 2) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['riderName'], message: 'Enter outside rider name.' });
      }
      if (!v.riderPhone || !normalizeKenyanMobilePhone(v.riderPhone)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['riderPhone'],
          message: 'Enter a valid Kenyan mobile number (07XX, 01XX, or +254...).',
        });
      }
    }
  });
export type AssignDeliveryInput = z.infer<typeof assignDeliverySchema>;

export const startDeliverySchema = z
  .object({
    paymentOverride: z.boolean().optional(),
    paymentOverrideReason: z.string().trim().max(300).optional(),
    dispatcherNote: z.string().trim().max(300).optional().nullable(),
  })
  .strict();
export type StartDeliveryInput = z.infer<typeof startDeliverySchema>;

export const markDeliveredSchema = z
  .object({
    recipientName: z.string().trim().max(120).optional().nullable(),
    proofNotes: z.string().trim().max(300).optional().nullable(),
  })
  .strict();
export type MarkDeliveredInput = z.infer<typeof markDeliveredSchema>;

export const failDeliverySchema = z
  .object({
    reason: z.enum(DELIVERY_FAILURE_REASONS, { required_error: 'Choose a failure reason' }),
    note: z.string().trim().max(300).optional().nullable(),
  })
  .strict();
export type FailDeliveryInput = z.infer<typeof failDeliverySchema>;

export const handToCarrierSchema = z
  .object({
    carrierName: z.string({ required_error: 'Enter carrier name' }).trim().min(2).max(80),
    parcelReference: z.string({ required_error: 'Enter parcel reference' }).trim().min(2).max(80),
    stageName: z.string({ required_error: 'Enter stage name' }).trim().min(2).max(80),
    paymentOverride: z.boolean().optional(),
    paymentOverrideReason: z.string().trim().max(300).optional(),
    dispatcherNote: z.string().trim().max(300).optional().nullable(),
  })
  .strict();
export type HandToCarrierInput = z.infer<typeof handToCarrierSchema>;

export const markCollectedSchema = z
  .object({
    recipientName: z.string().trim().max(120).optional().nullable(),
    proofNotes: z.string().trim().max(300).optional().nullable(),
  })
  .strict();
export type MarkCollectedInput = z.infer<typeof markCollectedSchema>;

// ─── Phase 5B: Suppliers ─────────────────────────────────────────────────────

export function normalizeSupplierName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function normalizeSupplierPhone(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const kenyan = normalizeKenyanMobilePhone(trimmed);
  if (kenyan) return kenyan;
  if (/^\+?\d{7,15}$/.test(trimmed)) return trimmed;
  return null;
}

const optionalSupplierPhoneSchema = z
  .string()
  .trim()
  .transform((val, ctx) => {
    if (!val) return null;
    const normalized = normalizeSupplierPhone(val);
    if (!normalized) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Enter a valid Kenyan mobile number or a plain phone number (7 to 15 digits, optional leading +).',
      });
      return z.NEVER;
    }
    return normalized;
  })
  .nullable()
  .optional();

const optionalTrimmedString = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional();

const optionalEmailSchema = z
  .string()
  .trim()
  .max(160)
  .transform((v, ctx) => {
    if (v === '') return null;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Enter a valid email address.' });
      return z.NEVER;
    }
    return v.toLowerCase();
  })
  .nullable()
  .optional();

export const supplierCategorySchema = z.enum(SUPPLIER_CATEGORIES);
export const supplierPaymentMethodSchema = z.enum(SUPPLIER_PAYMENT_METHODS);

export const createSupplierSchema = z
  .object({
    name: z
      .string({ required_error: 'Enter the supplier name' })
      .trim()
      .min(2, 'Supplier name must be at least 2 characters')
      .max(120, 'Supplier name must be 120 characters or fewer'),
    category: supplierCategorySchema,
    contactPerson: optionalTrimmedString(120),
    phone: optionalSupplierPhoneSchema,
    email: optionalEmailSchema,
    address: optionalTrimmedString(250),
    notes: optionalTrimmedString(1000),
  })
  .strict();
export type CreateSupplierInput = z.infer<typeof createSupplierSchema>;

export const updateSupplierSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Supplier name must be at least 2 characters')
      .max(120, 'Supplier name must be 120 characters or fewer')
      .optional(),
    category: supplierCategorySchema.optional(),
    contactPerson: optionalTrimmedString(120),
    phone: optionalSupplierPhoneSchema,
    email: optionalEmailSchema,
    address: optionalTrimmedString(250),
    notes: optionalTrimmedString(1000),
  })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Provide at least one field to update.',
  });
export type UpdateSupplierInput = z.infer<typeof updateSupplierSchema>;

export const supplierListQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  category: supplierCategorySchema.optional(),
  isActive: z
    .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type SupplierListQuery = z.infer<typeof supplierListQuerySchema>;

export const createSupplierDeliverySchema = z
  .object({
    deliveryDate: isoDateStringSchema,
    reference: optionalTrimmedString(100),
    description: z
      .string({ required_error: 'Enter a description' })
      .trim()
      .min(2, 'Description must be at least 2 characters')
      .max(300, 'Description must be 300 characters or fewer'),
    amountMinor: z
      .number({ required_error: 'Enter an amount' })
      .int('Amount must be an integer in minor units')
      .positive('Amount must be greater than zero')
      .max(2_147_483_647, 'Amount exceeds maximum supported value'),
    notes: optionalTrimmedString(1000),
    rating: z
      .number()
      .int('Rating must be a whole number from 1 to 5')
      .min(1, 'Rating must be between 1 and 5')
      .max(5, 'Rating must be between 1 and 5')
      .nullable()
      .optional(),
    ratingNote: optionalTrimmedString(500),
  })
  .strict();
export type CreateSupplierDeliveryInput = z.infer<typeof createSupplierDeliverySchema>;

export const updateSupplierDeliverySchema = z
  .object({
    deliveryDate: isoDateStringSchema.optional(),
    reference: optionalTrimmedString(100),
    description: z
      .string()
      .trim()
      .min(2, 'Description must be at least 2 characters')
      .max(300, 'Description must be 300 characters or fewer')
      .optional(),
    amountMinor: z
      .number()
      .int('Amount must be an integer in minor units')
      .positive('Amount must be greater than zero')
      .max(2_147_483_647, 'Amount exceeds maximum supported value')
      .optional(),
    notes: optionalTrimmedString(1000),
    rating: z
      .number()
      .int('Rating must be a whole number from 1 to 5')
      .min(1, 'Rating must be between 1 and 5')
      .max(5, 'Rating must be between 1 and 5')
      .nullable()
      .optional(),
    ratingNote: optionalTrimmedString(500),
  })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Provide at least one field to update.',
  });
export type UpdateSupplierDeliveryInput = z.infer<typeof updateSupplierDeliverySchema>;

export const voidSupplierRecordSchema = z
  .object({
    reason: z
      .string({ required_error: 'Enter a reason' })
      .trim()
      .min(3, 'Reason must be at least 3 characters')
      .max(300, 'Reason must be 300 characters or fewer'),
  })
  .strict();
export type VoidSupplierRecordInput = z.infer<typeof voidSupplierRecordSchema>;

export const createSupplierPaymentSchema = z
  .object({
    paymentDate: isoDateStringSchema,
    amountMinor: z
      .number({ required_error: 'Enter an amount' })
      .int('Amount must be an integer in minor units')
      .positive('Amount must be greater than zero')
      .max(2_147_483_647, 'Amount exceeds maximum supported value'),
    method: supplierPaymentMethodSchema,
    reference: optionalTrimmedString(100),
    notes: optionalTrimmedString(1000),
    financeCategoryId: z.number().int().positive('Select a valid finance category').optional(),
  })
  .strict();
export type CreateSupplierPaymentInput = z.infer<typeof createSupplierPaymentSchema>;

export const supplierStatementQuerySchema = z
  .object({
    from: isoDateStringSchema.optional(),
    to: isoDateStringSchema.optional(),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, {
    message: 'Start date cannot be after end date.',
    path: ['from'],
  });
export type SupplierStatementQuery = z.infer<typeof supplierStatementQuerySchema>;

// ─── Phase 8: Reporting ──────────────────────────────────────────────────────

export const reportSlugSchema = z.enum(REPORT_SLUGS);

export const reportQuerySchema = z.object({
  from: isoDateStringSchema.optional(),
  to: isoDateStringSchema.optional(),
  flockId: z.coerce.number().int().positive().optional(),
  compare: z
    .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
    .default(false),
});
export type ReportQuery = z.infer<typeof reportQuerySchema>;

function inclusiveDaysBetweenIso(from: string, to: string): number {
  const [fy = 2026, fm = 1, fd = 1] = from.split('-').map(Number);
  const [ty = 2026, tm = 1, td = 1] = to.split('-').map(Number);
  const start = Date.UTC(fy, fm - 1, fd);
  const end = Date.UTC(ty, tm - 1, td);
  return Math.floor((end - start) / 86_400_000) + 1;
}

export const reportExportLogSchema = z
  .object({
    from: isoDateStringSchema,
    to: isoDateStringSchema,
    rowCount: z.coerce.number().int().min(0).max(100_000).optional(),
    format: z.literal('PDF').default('PDF'),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.from > v.to) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['from'],
        message: 'Start date cannot be after end date.',
      });
      return;
    }
    if (inclusiveDaysBetweenIso(v.from, v.to) > REPORT_MAX_RANGE_DAYS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['to'],
        message: `Date range cannot exceed ${REPORT_MAX_RANGE_DAYS} days.`,
      });
    }
  });
export type ReportExportLogInput = z.infer<typeof reportExportLogSchema>;
