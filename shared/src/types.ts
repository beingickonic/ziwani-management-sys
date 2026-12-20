import type {
  DeliveryMode,
  EggGrade,
  FeedMovementType,
  FlockEventType,
  FlockPurpose,
  FlockStatus,
  FollowUpStatus,
  HealthIncidentStatus,
  HealthSeverity,
  HouseStatus,
  HouseType,
  MedicationBaseUnit,
  MedicationFormulation,
  MedicationMovementType,
  MedicationProductType,
  PoultryType,
  ProductAvailabilityStatus,
  ProductBaseUnitType,
  ProductCategory,
  ProductMovementType,
  Role,
  TreatmentEventType,
  TreatmentStatus,
  UserStatus,
  VaccinationScheduleStatus,
  VaccineAdminMethod,
  VaccineTargetType,
  WithdrawalRestrictionType,
  WithdrawalStatus,
} from './constants.js';

export interface AuthUser {
  id: number;
  email: string;
  fullName: string;
  phone: string | null;
  address: string | null;
  role: Role;
  status: UserStatus;
  createdAt: string;
}

export interface AuthResponse {
  user: AuthUser;
  /** Anti-CSRF token. Send as X-CSRF-Token on state-changing requests. */
  csrfToken: string;
}

export interface PendingCustomer {
  id: number;
  email: string;
  fullName: string;
  phone: string | null;
  address: string | null;
  createdAt: string;
}

export interface UserListItem {
  id: number;
  email: string;
  fullName: string;
  phone: string | null;
  address: string | null;
  role: Role;
  status: UserStatus;
  failedLogins: number;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AuditLogEntry {
  id: number;
  userId: number | null;
  userFullName: string | null;
  userEmail: string | null;
  action: string;
  entity: string | null;
  entityId: string | null;
  detail: string | null;
  ipAddress: string | null;
  createdAt: string;
}

export interface NotificationItem {
  id: number;
  userId: number;
  type: string;
  title: string;
  body: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationsResponse {
  items: NotificationItem[];
  unreadCount: number;
}

export interface AdminDashboardSummary {
  generatedAt: string;
  systemHealth: {
    status: 'ok';
    database: 'connected';
  };
  users: {
    total: number;
    active: number;
    pendingCustomers: number;
    disabled: number;
    lockedOut: number;
    byRole: Record<Role, number>;
  };
  pendingCustomers: PendingCustomer[];
  recentActivity: AuditLogEntry[];
  unreadNotifications: number;
  /** Operational & financial modules not yet built return null rather than fabricated numbers. */
  pendingModules: {
    houses: null;
    flocks: null;
    eggs: null;
    feed: null;
    health: null;
    finance: null;
    orders: null;
    deliveries: null;
  };
}

export interface ApiError {
  error: string;
  /** ISO time when a locked account unlocks. */
  lockedUntil?: string;
}

export interface HouseItem {
  id: number;
  code: string;
  name: string;
  description: string | null;
  section: string | null;
  houseType: HouseType;
  capacity: number;
  status: HouseStatus;
  currentOccupancy: number;
  availableCapacity: number;
  activeFlockCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface FlockItem {
  id: number;
  reference: string;
  name: string;
  poultryType: PoultryType;
  breed: string | null;
  purpose: FlockPurpose | null;
  initialPopulation: number;
  currentPopulation: number;
  arrivalDate: string;
  sourceName: string | null;
  houseId: number;
  houseCode: string;
  houseName: string;
  status: FlockStatus;
  closedAt: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FlockEventItem {
  id: number;
  flockId: number;
  flockReference: string;
  eventType: FlockEventType;
  quantityDelta: number;
  populationBefore: number;
  populationAfter: number;
  fromHouseId: number | null;
  fromHouseCode: string | null;
  toHouseId: number | null;
  toHouseCode: string | null;
  eventDate: string;
  reason: string | null;
  notes: string | null;
  recordedById: number;
  recordedByName: string;
  createdAt: string;
}

export interface FlockOverview {
  totalHouses: number;
  activeHouses: number;
  inactiveHouses: number;
  maintenanceHouses: number;
  activeFlocks: number;
  currentBirdPopulation: number;
  houseOccupancy: Array<{
    houseId: number;
    code: string;
    name: string;
    status: HouseStatus;
    capacity: number;
    occupancy: number;
  }>;
  flocksByType: Array<{
    poultryType: PoultryType;
    flockCount: number;
    birdCount: number;
  }>;
  recentEvents: FlockEventItem[];
}

export interface OperationalAlert {
  id: string;
  severity: 'warning' | 'info';
  category: 'CAPACITY' | 'HOUSE_STATUS' | 'POPULATION';
  title: string;
  message: string;
  entityType: 'House' | 'Flock';
  entityId: number;
}

export interface FarmOverview {
  generatedAt: string;
  periodDays: number;
  nearCapacityThresholdPct: number;
  houses: {
    total: number;
    active: number;
    inactive: number;
    maintenance: number;
    occupiedHouses: number;
    totalCapacity: number;
    occupiedCapacity: number;
    availableCapacity: number;
  };
  flocks: {
    active: number;
    completed: number;
    closed: number;
    activeInitialPopulation: number;
    currentBirdPopulation: number;
    byType: Array<{ poultryType: PoultryType; flockCount: number; birdCount: number }>;
    byHouse: Array<{ houseId: number; houseCode: string; houseName: string; flockCount: number; birdCount: number }>;
  };
  population: {
    mortality: number;
    additions: number;
    adjustmentsNet: number;
    transfers: number;
    timeline: Array<{ date: string; mortality: number; additions: number; adjustmentsNet: number }>;
  };
  houseOccupancy: Array<{
    houseId: number;
    code: string;
    name: string;
    status: HouseStatus;
    capacity: number;
    currentOccupancy: number;
    availableCapacity: number;
    occupancyPercent: number;
    activeFlockCount: number;
  }>;
  activeFlockList: Array<{
    id: number;
    reference: string;
    name: string;
    poultryType: PoultryType;
    currentPopulation: number;
    houseId: number;
    houseCode: string;
    houseName: string;
    status: FlockStatus;
  }>;
  alerts: OperationalAlert[];
  recentEvents: FlockEventItem[];
}

export interface EggPackagingUnitItem {
  id: number;
  code: string;
  name: string;
  eggsPerUnit: number;
  isDefault: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EggCollectionItem {
  id: number;
  collectionDate: string;
  flockId: number;
  flockReference: string;
  flockName: string;
  poultryType: PoultryType;
  purpose: FlockPurpose | null;
  houseId: number;
  houseCode: string;
  houseName: string;
  normalEggs: number;
  smallEggs: number;
  crackedEggs: number;
  damagedEggs: number;
  totalEggs: number;
  liveBirdsAtCollection: number;
  layingRatePct: number | null;
  notes: string | null;
  recordedById: number;
  recordedByName: string;
  updatedById: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface EggGradeTotals {
  totalEggs: number;
  normalEggs: number;
  smallEggs: number;
  crackedEggs: number;
  damagedEggs: number;
}

export interface EggSummary {
  generatedAt: string;
  periodDays: number;
  today: EggGradeTotals & { date: string; collectionsCount: number };
  weekly: EggGradeTotals;
  monthly: EggGradeTotals;
  period: EggGradeTotals & {
    collectionsCount: number;
    averageDailyEggs: number;
    layingRatePct: number | null;
  };
  byHouse: Array<{
    houseId: number;
    houseCode: string;
    houseName: string;
    totalEggs: number;
    collectionsCount: number;
  }>;
  byFlock: Array<{
    flockId: number;
    flockReference: string;
    flockName: string;
    poultryType: PoultryType;
    totalEggs: number;
    liveBirds: number;
    layingRatePct: number | null;
    collectionsCount: number;
  }>;
  trend: Array<EggGradeTotals & { date: string }>;
  recentCollections: EggCollectionItem[];
}

export interface FeedTypeItem {
  id: number;
  code: string;
  name: string;
  description: string | null;
  poultryCategory: HouseType | null;
  lowStockThresholdGrams: number | null;
  currentStockGrams: number;
  isLowStock: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FeedStockMovementItem {
  id: number;
  feedTypeId: number;
  feedTypeCode: string;
  feedTypeName: string;
  movementType: FeedMovementType;
  quantityDeltaGrams: number;
  balanceBeforeGrams: number;
  balanceAfterGrams: number;
  movementDate: string;
  flockId: number | null;
  flockReference: string | null;
  flockName: string | null;
  houseId: number | null;
  houseCode: string | null;
  houseName: string | null;
  referenceNo: string | null;
  idempotencyKey: string | null;
  sourceRef: string | null;
  reason: string | null;
  notes: string | null;
  reversedMovementId: number | null;
  isReversed: boolean;
  recordedById: number;
  recordedByName: string;
  createdAt: string;
}

export interface FeedSummary {
  generatedAt: string;
  periodDays: number;
  totalStockGrams: number;
  activeFeedTypes: number;
  lowStockAlerts: Array<{
    feedTypeId: number;
    code: string;
    name: string;
    currentStockGrams: number;
    lowStockThresholdGrams: number;
  }>;
  todayConsumedGrams: number;
  weeklyConsumedGrams: number;
  monthlyConsumedGrams: number;
  periodConsumedGrams: number;
  byFeedType: Array<{
    feedTypeId: number;
    code: string;
    name: string;
    currentStockGrams: number;
    consumedGrams: number;
    receivedGrams: number;
    isLowStock: boolean;
    isActive: boolean;
  }>;
  byFlock: Array<{
    flockId: number;
    flockReference: string;
    flockName: string;
    consumedGrams: number;
    issuesCount: number;
  }>;
  byHouse: Array<{
    houseId: number;
    houseCode: string;
    houseName: string;
    consumedGrams: number;
    issuesCount: number;
  }>;
  trend: Array<{ date: string; consumedGrams: number; receivedGrams: number }>;
  recentMovements: FeedStockMovementItem[];
}

export interface HealthIncidentItem {
  id: number;
  reference: string;
  flockId: number;
  flockReference: string;
  flockName: string;
  houseId: number;
  houseCode: string;
  houseName: string;
  incidentDate: string;
  title: string;
  observedSymptoms: string;
  suspectedCondition: string | null;
  confirmedDiagnosis: string | null;
  severity: HealthSeverity;
  status: HealthIncidentStatus;
  affectedCount: number | null;
  followUpDate: string | null;
  followUpStatus: FollowUpStatus;
  resolutionNotes: string | null;
  resolvedAt: string | null;
  recordedById: number;
  recordedByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface HealthObservationItem {
  id: number;
  incidentId: number;
  incidentReference?: string;
  incidentTitle?: string;
  flockId?: number;
  flockReference?: string;
  observationDate: string;
  observedSymptoms: string;
  flockCondition: string;
  severity: HealthSeverity;
  affectedCount: number | null;
  deceasedCount: number;
  flockEventId: number | null;
  notes: string | null;
  recordedById: number;
  recordedByName: string;
  createdAt: string;
}

export interface VeterinaryConsultationItem {
  id: number;
  flockId: number;
  flockReference?: string;
  flockName?: string;
  houseId: number | null;
  houseCode?: string | null;
  incidentId: number | null;
  incidentReference?: string | null;
  consultationDate: string;
  vetName: string;
  vetLicenseOrClinic: string | null;
  vetContact: string | null;
  diagnosis: string | null;
  recommendations: string;
  followUpDate: string | null;
  notes: string | null;
  recordedById: number;
  recordedByName: string;
  createdAt: string;
}

export interface HealthIncidentDetail {
  incident: HealthIncidentItem;
  observations: HealthObservationItem[];
  consultations: VeterinaryConsultationItem[];
}

export interface PoultryHealthSummary {
  generatedAt: string;
  periodDays: number;
  openIncidentsCount: number;
  monitoringIncidentsCount: number;
  resolvedIncidentsCount: number;
  criticalHighIncidentsCount: number;
  pendingFollowUpsCount: number;
  mortalityInPeriod: number;
  recentIncidents: HealthIncidentItem[];
  recentObservations: HealthObservationItem[];
  upcomingFollowUps: Array<{
    type: 'INCIDENT' | 'CONSULTATION';
    id: number;
    reference: string;
    flockId: number;
    flockReference: string;
    followUpDate: string;
    label: string;
  }>;
}

export interface VaccineItem {
  id: number;
  code: string;
  name: string;
  description: string | null;
  targetPoultryType: VaccineTargetType;
  diseasePrevented: string;
  administrationMethod: VaccineAdminMethod;
  manufacturer: string | null;
  formulation: string | null;
  storageInstructions: string | null;
  referenceDoc: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface VaccinationScheduleItem {
  id: number;
  scheduleName: string | null;
  flockId: number;
  flockReference?: string;
  flockName?: string;
  vaccineId: number;
  vaccineCode?: string;
  vaccineName?: string;
  scheduledDate: string;
  effectiveDate: string;
  isOverdue: boolean;
  recommendedAgeDays: number | null;
  recommendedStage: string | null;
  veterinaryGuidanceSource: string;
  vetInstructions: string | null;
  assignedToId: number | null;
  assignedToName?: string | null;
  status: VaccinationScheduleStatus;
  postponedToDate: string | null;
  statusReason: string | null;
  notes: string | null;
  createdAt: string;
}

export interface VaccinationRecordItem {
  id: number;
  scheduleId: number | null;
  flockId: number;
  flockReference?: string;
  flockName?: string;
  houseId: number;
  houseCode?: string;
  vaccineId: number;
  vaccineCode?: string;
  vaccineName?: string;
  administeredDate: string;
  birdsCovered: number;
  birdsMissed: number;
  administrationMethod: VaccineAdminMethod;
  batchNumber: string;
  expiryDate: string;
  administeredById: number;
  administeredByName?: string;
  veterinaryProfessional: string | null;
  dosageInstructions: string | null;
  idempotencyKey: string | null;
  notes: string | null;
  createdAt: string;
}

export interface VaccinationSummary {
  generatedAt: string;
  upcomingCount: number;
  overdueCount: number;
  postponedCount: number;
  completedRecentCount: number;
  upcomingSchedules: VaccinationScheduleItem[];
  overdueSchedules: VaccinationScheduleItem[];
  postponedSchedules: VaccinationScheduleItem[];
  recentRecords: VaccinationRecordItem[];
}

export interface MedicationItem {
  id: number;
  code: string;
  name: string;
  activeIngredient: string;
  productType: MedicationProductType;
  manufacturer: string | null;
  formulation: MedicationFormulation;
  baseUnit: MedicationBaseUnit;
  lowStockThresholdUnits: number | null;
  currentStockUnits: number;
  usableStockUnits: number;
  isLowStock: boolean;
  expiredBatchCount: number;
  nearExpiryBatchCount: number;
  availableBatchCount: number;
  storageInstructions: string | null;
  supplierRef: string | null;
  description: string | null;
  isActive: boolean;
  createdAt: string;
}

export type MedicationBatchStatus = 'AVAILABLE' | 'NEAR_EXPIRY' | 'EXPIRED' | 'DEPLETED';

export interface MedicationBatchItem {
  id: number;
  medicationId: number;
  medicationCode?: string;
  medicationName?: string;
  baseUnit?: MedicationBaseUnit;
  batchNumber: string;
  expiryDate: string;
  initialQuantityUnits: number;
  currentQuantityUnits: number;
  supplierRef: string | null;
  receivedDate: string;
  batchStatus: MedicationBatchStatus;
  isActive: boolean;
  createdAt: string;
}

export interface MedicationStockMovementItem {
  id: number;
  medicationId: number;
  medicationCode?: string;
  medicationName?: string;
  baseUnit?: MedicationBaseUnit;
  batchId: number | null;
  batchNumber?: string | null;
  movementType: MedicationMovementType;
  quantityDeltaUnits: number;
  balanceBeforeUnits: number;
  balanceAfterUnits: number;
  displayQuantity: string | null;
  displayUnit: string | null;
  movementDate: string;
  treatmentId: number | null;
  referenceNo: string | null;
  idempotencyKey: string | null;
  reason: string | null;
  notes: string | null;
  reversedMovementId: number | null;
  isReversed?: boolean;
  recordedById: number;
  recordedByName?: string;
  createdAt: string;
}

export interface MedicationReconciliationMismatch {
  medicationId: number;
  medicationCode: string;
  medicationName: string;
  batchId: number | null;
  batchNumber: string | null;
  storedBalanceUnits: number;
  ledgerBalanceUnits: number;
  differenceUnits: number;
  status: 'MISMATCH';
}

export interface MedicationReconciliationReport {
  checkedAt: string;
  ok: boolean;
  checkedMedications: number;
  checkedBatches: number;
  mismatches: MedicationReconciliationMismatch[];
}

export interface MedicationInventorySummary {
  generatedAt: string;
  nearExpiryDays: number;
  activeMedicationsCount: number;
  availableBatchesCount: number;
  lowStockMedicationsCount: number;
  expiredBatchesCount: number;
  nearExpiryBatchesCount: number;
  lowStockAlerts: Array<{
    medicationId: number;
    code: string;
    name: string;
    baseUnit: MedicationBaseUnit;
    usableStockUnits: number;
    lowStockThresholdUnits: number;
  }>;
  expiryAlerts: Array<{
    batchId: number;
    medicationId: number;
    medicationCode: string;
    medicationName: string;
    batchNumber: string;
    expiryDate: string;
    currentQuantityUnits: number;
    baseUnit: MedicationBaseUnit;
    status: 'EXPIRED' | 'NEAR_EXPIRY';
  }>;
  recentMovements: MedicationStockMovementItem[];
}

export interface TreatmentItem {
  id: number;
  reference: string;
  flockId: number;
  flockReference: string;
  flockName: string;
  houseId: number;
  houseCode: string;
  houseName: string;
  incidentId: number | null;
  incidentReference: string | null;
  incidentTitle: string | null;
  consultationId: number | null;
  consultationVetName: string | null;
  medicationId: number;
  medicationCode: string;
  medicationName: string;
  medicationBaseUnit: MedicationBaseUnit;
  reason: string;
  vetInstructionSource: string;
  prescribingVet: string | null;
  startDate: string;
  endDate: string | null;
  dosageInstructions: string;
  administrationMethod: string;
  frequency: string;
  responsibleUserId: number;
  responsibleUserName: string;
  status: TreatmentStatus;
  statusReason: string | null;
  notes: string | null;
  recordedById: number;
  recordedByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface TreatmentAdministrationItem {
  id: number;
  treatmentId: number;
  eventType: TreatmentEventType;
  eventDate: string;
  birdsAdministered: number | null;
  administrationMethod: string | null;
  quantityIssuedUnits: number | null;
  displayQuantity: string | null;
  displayUnit: string | null;
  batchId: number | null;
  batchNumber: string | null;
  batchExpiryDate: string | null;
  medicationCode: string;
  medicationName: string;
  medicationBaseUnit: MedicationBaseUnit;
  stockMovementId: number | null;
  idempotencyKey: string | null;
  detail: string;
  notes: string | null;
  administeredById: number | null;
  administeredByName: string | null;
  recordedById: number;
  recordedByName: string;
  createdAt: string;
}

export interface TreatmentLifecycleEventItem {
  id: number;
  action: string;
  detail: string | null;
  actorName: string;
  createdAt: string;
}

export interface TreatmentDetail {
  treatment: TreatmentItem;
  events: TreatmentLifecycleEventItem[];
  administrations: TreatmentAdministrationItem[];
}

export interface TreatmentListQuery {
  search?: string;
  flockId?: number;
  medicationId?: number;
  incidentId?: number;
  status?: TreatmentStatus;
  from?: string;
  to?: string;
  sortBy?: 'startDate' | 'createdAt' | 'reference' | 'status';
  sortDir?: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

export interface WithdrawalRestrictionItem {
  id: number;
  flockId: number;
  flockReference: string;
  flockName: string;
  treatmentId: number | null;
  treatmentReference: string | null;
  administrationId: number | null;
  administrationDate: string | null;
  medicationId: number;
  medicationCode: string;
  medicationName: string;
  restrictionType: WithdrawalRestrictionType;
  withdrawalDays: number;
  restrictionEndDate: string | null;
  instructionSource: string;
  prescribingVet: string | null;
  startDate: string;
  lastAdministrationDate: string;
  eggWithdrawalDays: number;
  meatWithdrawalDays: number;
  eggRestrictionEndDate: string | null;
  meatRestrictionEndDate: string | null;
  vetInstructions: string | null;
  responsibleUserId: number;
  responsibleUserName: string;
  status: WithdrawalStatus;
  supersedesRestrictionId: number | null;
  amendmentReason: string | null;
  clearedAt: string | null;
  clearedById: number | null;
  clearedByName: string | null;
  clearanceReason: string | null;
  clearanceEvidenceSource: string | null;
  notes: string | null;
  recordedById: number;
  recordedByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface WithdrawalEligibilityResult {
  eligible: boolean;
  flockId: number;
  flockReference: string;
  restrictionType: WithdrawalRestrictionType;
  checkDate: string;
  blockingRestrictions: WithdrawalRestrictionItem[];
  explanation: string;
}

export interface WithdrawalListQuery {
  flockId?: number;
  treatmentId?: number;
  administrationId?: number;
  medicationId?: number;
  restrictionType?: WithdrawalRestrictionType;
  status?: WithdrawalStatus;
  activeOnDate?: string;
  page: number;
  pageSize: number;
}

export interface TreatmentAdministrationSummaryItem extends TreatmentAdministrationItem {
  treatmentReference: string;
  flockId: number;
  flockReference: string;
  houseCode: string;
}

export interface TreatmentSummary {
  generatedAt: string;
  periodDays: number;
  plannedCount: number;
  activeCount: number;
  completedCount: number;
  discontinuedCount: number;
  overdueCount: number;
  administrationsInPeriodCount: number;
  upcomingTreatments: TreatmentItem[];
  overdueTreatments: TreatmentItem[];
  recentAdministrations: TreatmentAdministrationSummaryItem[];
}

export interface WithdrawalSummaryItem extends WithdrawalRestrictionItem {
  nextEligibleDate: string | null;
}

export interface WithdrawalSummary {
  generatedAt: string;
  referenceDate: string;
  expiringSoonDays: number;
  activeEggCount: number;
  activeMeatCount: number;
  expiringSoonCount: number;
  expiredStillActiveCount: number;
  clearedRecentCount: number;
  supersededRecentCount: number;
  activeEggRestrictions: WithdrawalSummaryItem[];
  activeMeatRestrictions: WithdrawalSummaryItem[];
  expiringSoonRestrictions: WithdrawalSummaryItem[];
  expiredStillActiveRestrictions: WithdrawalSummaryItem[];
}

export interface HealthOperationsDashboardSummary {
  generatedAt: string;
  periodDays: number;
  nearExpiryDays: number;
  expiringSoonDays: number;
  health: PoultryHealthSummary;
  vaccinations: VaccinationSummary;
  medications: MedicationInventorySummary;
  treatments: TreatmentSummary;
  withdrawals: WithdrawalSummary;
}

export interface ProductItem {
  id: number;
  sku: string;
  name: string;
  category: ProductCategory;
  description: string | null;
  imageUrl: string | null;
  saleUnitLabel: string;
  eggPackagingUnitId: number | null;
  eggPackagingCode: string | null;
  baseUnitType: ProductBaseUnitType;
  baseUnitsPerSaleUnit: number;
  unitPriceMinor: number;
  availableUnits: number;
  lowStockThresholdUnits: number | null;
  availabilityStatus: ProductAvailabilityStatus;
  isActive: boolean;
  isCustomerVisible: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerCatalogueItem {
  id: number;
  sku: string;
  name: string;
  category: ProductCategory;
  description: string | null;
  imageUrl: string | null;
  saleUnitLabel: string;
  unitPriceMinor: number;
  availabilityStatus: ProductAvailabilityStatus;
}

export interface EggCollectionAllocationItem {
  id: number;
  movementId: number;
  productId: number;
  eggCollectionId: number;
  collectionDate: string;
  flockReference: string;
  allocatedEggs: number;
  createdAt: string;
}

export interface ProductAllocationMovementItem {
  id: number;
  productId: number;
  productSku: string;
  productName: string;
  movementType: ProductMovementType;
  quantityDeltaUnits: number;
  balanceBeforeUnits: number;
  balanceAfterUnits: number;
  movementDate: string;
  sourceFlockId: number | null;
  sourceFlockReference: string | null;
  idempotencyKey: string | null;
  reversedMovementId: number | null;
  isReversed: boolean;
  reason: string | null;
  notes: string | null;
  recordedById: number;
  recordedByName: string;
  eggAllocations: EggCollectionAllocationItem[];
  createdAt: string;
}

export interface ProductStockSummary {
  generatedAt: string;
  totalProducts: number;
  activeProducts: number;
  customerVisibleProducts: number;
  inStockCount: number;
  lowStockCount: number;
  outOfStockCount: number;
  totalAvailableUnits: number;
  recentMovements: ProductAllocationMovementItem[];
}

export interface ProductReconciliationMismatch {
  productId: number;
  sku: string;
  name: string;
  cachedAvailableUnits: number;
  ledgerDerivedUnits: number;
  eggAllocationsMatch: boolean;
  details: string;
}

export interface ProductReconciliationReport {
  generatedAt: string;
  totalProductsChecked: number;
  totalEggCollectionsChecked: number;
  discrepanciesCount: number;
  isReconciled: boolean;
  mismatches: ProductReconciliationMismatch[];
  eggCollectionDiscrepancies: Array<{
    eggCollectionId: number;
    flockReference: string;
    collectionDate: string;
    eligibleEggs: number;
    netAllocatedEggs: number;
    issue: string;
  }>;
}

export interface CartItemDetail {
  id: number;
  productId: number;
  sku: string;
  name: string;
  saleUnitLabel: string;
  unitPriceMinor: number;
  quantityUnits: number;
  lineTotalMinor: number;
  availabilityStatus: ProductAvailabilityStatus;
  isAvailableForOrder: boolean;
}

export interface CartSummary {
  id: number;
  items: CartItemDetail[];
  itemCount: number;
  subtotalMinor: number;
  updatedAt: string;
}

export interface DeliveryZoneItem {
  id: number;
  name: string;
  deliveryMode?: DeliveryMode;
  description: string | null;
  feeMinor: number | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OrderItemDetail {
  id: number;
  orderId: number;
  productId: number;
  skuSnapshot: string;
  nameSnapshot: string;
  saleUnitLabelSnapshot: string;
  unitPriceMinorSnapshot: number;
  quantityUnits: number;
  lineTotalMinor: number;
}

export interface StockReservationItem {
  id: number;
  orderId: number;
  productId: number;
  quantityUnits: number;
  status: import('./constants.js').StockReservationStatus;
  expiresAt: string | null;
  releasedAt: string | null;
  fulfilledAt: string | null;
}

export interface OrderStatusHistoryItem {
  id: number;
  orderId: number;
  fromStatus: import('./constants.js').OrderStatus | null;
  toStatus: import('./constants.js').OrderStatus;
  actorId: number | null;
  actorName: string | null;
  reason: string | null;
  createdAt: string;
}

export interface PaymentTransactionItem {
  id: number;
  orderId: number;
  method: import('./constants.js').PaymentMethod;
  status: import('./constants.js').PaymentTransactionStatus;
  amountMinor: number;
  externalRef: string | null;
  checkoutRequestId: string | null;
  payerPhone: string | null;
  verifiedAt: string | null;
  failureReason: string | null;
  createdAt: string;
}

export interface RefundItem {
  id: number;
  orderId: number;
  paymentTransactionId: number;
  amountMinor: number;
  status: import('./constants.js').RefundStatus;
  reason: string;
  externalRef: string | null;
  processedAt: string | null;
  createdAt: string;
}

export interface DeliveryItem {
  id: number;
  orderId: number;
  deliveryMode: DeliveryMode;
  driverId: number | null;
  driverName: string | null;
  riderFirstName: string | null;
  riderName: string | null;
  riderPhone: string | null;
  carrierName: string | null;
  parcelReference: string | null;
  stageName: string | null;
  status: import('./constants.js').DeliveryStatus;
  attemptCount: number;
  scheduledDate: string | null;
  assignedAt: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  completedAt: string | null;
  customerConfirmedAt: string | null;
  recipientName: string | null;
  proofNotes: string | null;
  dispatcherNote: string | null;
  failureReason: string | null;
}

export interface DispatchDeliveryItem {
  id: number;
  orderId: number;
  orderNumber: string;
  orderStatus: import('./constants.js').OrderStatus;
  paymentStatus: import('./constants.js').PaymentStatus;
  deliveryMode: DeliveryMode;
  status: import('./constants.js').DeliveryStatus;
  zoneId: number | null;
  zoneName: string | null;
  zoneDescription: string | null;
  deliveryFeeMinor: number;
  customerName: string;
  customerPhone: string | null;
  deliveryAddress: string | null;
  driverId: number | null;
  driverName: string | null;
  riderName: string | null;
  riderPhone: string | null;
  carrierName: string | null;
  parcelReference: string | null;
  stageName: string | null;
  attemptCount: number;
  failureReason: string | null;
  dispatcherNote: string | null;
  assignedAt: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  completedAt: string | null;
  customerConfirmedAt: string | null;
  createdAt: string;
  paymentReversedAfterDispatch?: boolean;
  items: Array<{
    productId: number;
    name: string;
    saleUnitLabel: string;
    quantityUnits: number;
  }>;
}

export interface DriverDeliveryItem {
  id: number;
  orderId: number;
  orderNumber: string;
  deliveryMode: DeliveryMode;
  status: import('./constants.js').DeliveryStatus;
  zoneName: string | null;
  zoneDescription: string | null;
  deliveryFeeMinor: number;
  customerName: string;
  customerFirstName: string;
  customerPhone: string | null;
  deliveryAddress: string | null;
  dispatcherNote: string | null;
  attemptCount: number;
  failureReason: string | null;
  assignedAt: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  completedAt: string | null;
  createdAt: string;
  items: Array<{
    name: string;
    saleUnitLabel: string;
    quantityUnits: number;
  }>;
}

export interface ActiveDriverOption {
  id: number;
  fullName: string;
  phone: string | null;
}

export interface OrderSummary {
  id: number;
  orderNumber: string;
  customerId: number;
  customerName: string;
  status: import('./constants.js').OrderStatus;
  paymentStatus: import('./constants.js').PaymentStatus;
  hasReportedPayment: boolean;
  pendingPaymentCode?: string | null;
  customerPhone?: string | null;
  fulfilmentMethod: import('./constants.js').FulfilmentMethod;
  paymentMethod: import('./constants.js').PaymentMethod;
  subtotalMinor: number;
  deliveryFeeMinor: number;
  totalMinor: number;
  reservationExpiresAt: string | null;
  createdAt: string;
}

export interface OrderDetail extends OrderSummary {
  verifiedPaidMinor: number;
  overpaidMinor: number;
  customerPhone?: string | null;
  deliveryZoneId: number | null;
  deliveryZoneName: string | null;
  deliveryZoneDescription: string | null;
  deliveryAddress: string | null;
  deliveryPhone: string | null;
  notes: string | null;
  items: OrderItemDetail[];
  statusHistory: OrderStatusHistoryItem[];
  payments: PaymentTransactionItem[];
  refunds: RefundItem[];
  delivery: DeliveryItem | null;
}

export interface FinanceCategoryRecord {
  id: number;
  name: string;
  type: import('./constants.js').FinanceEntryType;
  isActive: boolean;
  entryCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface FinanceEntryRecord {
  id: number;
  entryDate: string;
  nairobiDate: string;
  type: import('./constants.js').FinanceEntryType;
  categoryId: number;
  categoryName: string;
  amountMinor: number;
  description: string;
  sourceType: import('./constants.js').FinanceSourceType | null;
  sourceId: number | null;
  createdById: number;
  createdByName: string;
  voidedAt: string | null;
  voidedById: number | null;
  voidedByName: string | null;
  voidReason: string | null;
  orderCancelledRefundArranged: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FinanceCategorySummaryItem {
  categoryId: number;
  categoryName: string;
  type: import('./constants.js').FinanceEntryType;
  totalMinor: number;
  entryCount: number;
}

export interface FinanceMonthlySummaryItem {
  month: string;
  incomeMinor: number;
  expenseMinor: number;
  netProfitMinor: number;
}

export interface FinanceSummaryResponse {
  from: string;
  to: string;
  year: number;
  totalIncomeMinor: number;
  totalExpenseMinor: number;
  netProfitMinor: number;
  byCategory: FinanceCategorySummaryItem[];
  monthlyByYear: FinanceMonthlySummaryItem[];
}

// ─── Phase 5B: Suppliers ─────────────────────────────────────────────────────

export interface SupplierSummary {
  id: number;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  category: import('./constants.js').SupplierCategory;
  address: string | null;
  notes: string | null;
  isActive: boolean;
  totalDeliveriesMinor: number;
  totalPaymentsMinor: number;
  outstandingBalanceMinor: number;
  averageRating: number | null;
  ratingCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SupplierDetail extends SupplierSummary {
  defaultFinanceCategoryId: number | null;
  defaultFinanceCategoryName: string | null;
}

export interface SupplierDeliveryRecord {
  id: number;
  supplierId: number;
  deliveryDate: string;
  nairobiDate: string;
  reference: string | null;
  description: string;
  amountMinor: number;
  notes: string | null;
  rating: number | null;
  ratingNote: string | null;
  voidedAt: string | null;
  voidedById: number | null;
  voidedByName: string | null;
  voidReason: string | null;
  createdById: number;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface SupplierPaymentRecord {
  id: number;
  supplierId: number;
  paymentDate: string;
  nairobiDate: string;
  amountMinor: number;
  method: import('./constants.js').SupplierPaymentMethod;
  reference: string | null;
  notes: string | null;
  financeCategoryId: number;
  financeCategoryName: string;
  voidedAt: string | null;
  voidedById: number | null;
  voidedByName: string | null;
  voidReason: string | null;
  createdById: number;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface SupplierStatementRow {
  id: string;
  kind: 'DELIVERY' | 'PAYMENT';
  recordId: number;
  nairobiDate: string;
  reference: string | null;
  description: string;
  status: 'Active' | 'Voided';
  debitMinor: number;
  creditMinor: number;
  runningBalanceMinor: number;
  voidReason: string | null;
}

export interface SupplierStatementResponse {
  supplierId: number;
  supplierName: string;
  from: string;
  to: string;
  openingBalanceMinor: number;
  closingBalanceMinor: number;
  totalDeliveriesMinor: number;
  totalPaymentsMinor: number;
  rows: SupplierStatementRow[];
}

// ─── Phase 8: Reporting ──────────────────────────────────────────────────────

export type ReportMetricFormat =
  | 'integer'
  | 'decimal'
  | 'percent'
  | 'currency_minor'
  | 'kg'
  | 'grams'
  | 'trays';

export type ReportMetricPolarity = 'higher_is_better' | 'lower_is_better' | 'neutral';

export interface ReportSummaryMetric {
  key: string;
  label: string;
  format: ReportMetricFormat;
  value: number | null;
  previousValue: number | null;
  change: number | null;
  changePct: number | null;
  polarity: ReportMetricPolarity;
}

export interface ReportSeriesConfig {
  granularity: 'daily' | 'monthly';
  unit: string;
  series: Array<{ key: string; label: string; color: string }>;
  points: Array<{ bucket: string; label: string; values: Record<string, number> }>;
}

export interface ReportColumnDef {
  key: string;
  label: string;
  format: 'text' | 'date' | ReportMetricFormat;
}

export interface ReportResponse<
  TRow = Record<string, string | number | boolean | null>,
> {
  slug: import('./constants.js').ReportSlug;
  title: string;
  range: { from: string; to: string; days: number; clampedToToday: boolean };
  comparisonRange: { from: string; to: string; days: number } | null;
  granularity: 'daily' | 'monthly';
  generatedAt: string;
  queryCount: number;
  summary: ReportSummaryMetric[];
  series: ReportSeriesConfig;
  columns: ReportColumnDef[];
  rows: TRow[];
  totals: Record<string, string | number | null>;
  notes: string[];
  definitions: import('./reportDefinitions.js').ReportDefinitionMeta;
}
