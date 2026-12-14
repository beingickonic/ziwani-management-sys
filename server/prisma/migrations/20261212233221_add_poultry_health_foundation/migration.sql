-- CreateTable
CREATE TABLE "HealthIncident" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "reference" TEXT NOT NULL,
    "flockId" INTEGER NOT NULL,
    "houseId" INTEGER NOT NULL,
    "incidentDate" DATETIME NOT NULL,
    "title" TEXT NOT NULL,
    "observedSymptoms" TEXT NOT NULL,
    "suspectedCondition" TEXT,
    "confirmedDiagnosis" TEXT,
    "severity" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "affectedCount" INTEGER,
    "followUpDate" DATETIME,
    "followUpStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "resolutionNotes" TEXT,
    "resolvedAt" DATETIME,
    "recordedById" INTEGER NOT NULL,
    "updatedById" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "HealthIncident_flockId_fkey" FOREIGN KEY ("flockId") REFERENCES "Flock" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "HealthIncident_houseId_fkey" FOREIGN KEY ("houseId") REFERENCES "House" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "HealthIncident_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "HealthIncident_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "HealthObservation" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "incidentId" INTEGER NOT NULL,
    "observationDate" DATETIME NOT NULL,
    "observedSymptoms" TEXT NOT NULL,
    "flockCondition" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "affectedCount" INTEGER,
    "deceasedCount" INTEGER NOT NULL DEFAULT 0,
    "flockEventId" INTEGER,
    "notes" TEXT,
    "recordedById" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HealthObservation_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "HealthIncident" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "HealthObservation_flockEventId_fkey" FOREIGN KEY ("flockEventId") REFERENCES "FlockEvent" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "HealthObservation_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "VeterinaryConsultation" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "flockId" INTEGER NOT NULL,
    "houseId" INTEGER,
    "incidentId" INTEGER,
    "consultationDate" DATETIME NOT NULL,
    "vetName" TEXT NOT NULL,
    "vetLicenseOrClinic" TEXT,
    "vetContact" TEXT,
    "diagnosis" TEXT,
    "recommendations" TEXT NOT NULL,
    "followUpDate" DATETIME,
    "notes" TEXT,
    "recordedById" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "VeterinaryConsultation_flockId_fkey" FOREIGN KEY ("flockId") REFERENCES "Flock" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "VeterinaryConsultation_houseId_fkey" FOREIGN KEY ("houseId") REFERENCES "House" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "VeterinaryConsultation_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "HealthIncident" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "VeterinaryConsultation_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Vaccine" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "targetPoultryType" TEXT NOT NULL,
    "diseasePrevented" TEXT NOT NULL,
    "administrationMethod" TEXT NOT NULL,
    "manufacturer" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Vaccine_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "VaccinationSchedule" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "flockId" INTEGER NOT NULL,
    "vaccineId" INTEGER NOT NULL,
    "scheduledDate" DATETIME NOT NULL,
    "recommendedAgeDays" INTEGER,
    "recommendedStage" TEXT,
    "veterinaryGuidanceSource" TEXT NOT NULL,
    "assignedToId" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "postponedToDate" DATETIME,
    "statusReason" TEXT,
    "notes" TEXT,
    "createdById" INTEGER NOT NULL,
    "updatedById" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "VaccinationSchedule_flockId_fkey" FOREIGN KEY ("flockId") REFERENCES "Flock" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "VaccinationSchedule_vaccineId_fkey" FOREIGN KEY ("vaccineId") REFERENCES "Vaccine" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "VaccinationSchedule_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "VaccinationSchedule_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "VaccinationSchedule_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "VaccinationRecord" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "scheduleId" INTEGER,
    "flockId" INTEGER NOT NULL,
    "houseId" INTEGER NOT NULL,
    "vaccineId" INTEGER NOT NULL,
    "administeredDate" DATETIME NOT NULL,
    "birdsCovered" INTEGER NOT NULL,
    "birdsMissed" INTEGER NOT NULL DEFAULT 0,
    "administrationMethod" TEXT NOT NULL,
    "batchNumber" TEXT NOT NULL,
    "expiryDate" DATETIME NOT NULL,
    "administeredById" INTEGER NOT NULL,
    "veterinaryProfessional" TEXT,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VaccinationRecord_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "VaccinationSchedule" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "VaccinationRecord_flockId_fkey" FOREIGN KEY ("flockId") REFERENCES "Flock" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "VaccinationRecord_houseId_fkey" FOREIGN KEY ("houseId") REFERENCES "House" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "VaccinationRecord_vaccineId_fkey" FOREIGN KEY ("vaccineId") REFERENCES "Vaccine" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "VaccinationRecord_administeredById_fkey" FOREIGN KEY ("administeredById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Medication" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "activeIngredient" TEXT NOT NULL,
    "productType" TEXT NOT NULL,
    "manufacturer" TEXT,
    "formulation" TEXT NOT NULL,
    "baseUnit" TEXT NOT NULL,
    "lowStockThresholdUnits" INTEGER,
    "currentStockUnits" INTEGER NOT NULL DEFAULT 0,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Medication_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MedicationBatch" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "medicationId" INTEGER NOT NULL,
    "batchNumber" TEXT NOT NULL,
    "expiryDate" DATETIME NOT NULL,
    "initialQuantityUnits" INTEGER NOT NULL,
    "currentQuantityUnits" INTEGER NOT NULL,
    "supplierRef" TEXT,
    "receivedDate" DATETIME NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MedicationBatch_medicationId_fkey" FOREIGN KEY ("medicationId") REFERENCES "Medication" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MedicationBatch_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MedicationStockMovement" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "medicationId" INTEGER NOT NULL,
    "batchId" INTEGER,
    "movementType" TEXT NOT NULL,
    "quantityDeltaUnits" INTEGER NOT NULL,
    "balanceBeforeUnits" INTEGER NOT NULL,
    "balanceAfterUnits" INTEGER NOT NULL,
    "movementDate" DATETIME NOT NULL,
    "treatmentId" INTEGER,
    "referenceNo" TEXT,
    "idempotencyKey" TEXT,
    "reason" TEXT,
    "notes" TEXT,
    "reversedMovementId" INTEGER,
    "recordedById" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MedicationStockMovement_medicationId_fkey" FOREIGN KEY ("medicationId") REFERENCES "Medication" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MedicationStockMovement_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "MedicationBatch" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "MedicationStockMovement_treatmentId_fkey" FOREIGN KEY ("treatmentId") REFERENCES "Treatment" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "MedicationStockMovement_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MedicationStockMovement_reversedMovementId_fkey" FOREIGN KEY ("reversedMovementId") REFERENCES "MedicationStockMovement" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Treatment" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "reference" TEXT NOT NULL,
    "flockId" INTEGER NOT NULL,
    "houseId" INTEGER NOT NULL,
    "incidentId" INTEGER,
    "consultationId" INTEGER,
    "medicationId" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "vetInstructionSource" TEXT NOT NULL,
    "prescribingVet" TEXT,
    "startDate" DATETIME NOT NULL,
    "endDate" DATETIME,
    "dosageInstructions" TEXT NOT NULL,
    "administrationMethod" TEXT NOT NULL,
    "frequency" TEXT NOT NULL,
    "responsibleUserId" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "statusReason" TEXT,
    "notes" TEXT,
    "recordedById" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Treatment_flockId_fkey" FOREIGN KEY ("flockId") REFERENCES "Flock" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Treatment_houseId_fkey" FOREIGN KEY ("houseId") REFERENCES "House" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Treatment_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "HealthIncident" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Treatment_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "VeterinaryConsultation" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Treatment_medicationId_fkey" FOREIGN KEY ("medicationId") REFERENCES "Medication" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Treatment_responsibleUserId_fkey" FOREIGN KEY ("responsibleUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Treatment_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "TreatmentAdministration" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "treatmentId" INTEGER NOT NULL,
    "eventType" TEXT NOT NULL,
    "eventDate" DATETIME NOT NULL,
    "quantityIssuedUnits" INTEGER,
    "batchId" INTEGER,
    "stockMovementId" INTEGER,
    "detail" TEXT NOT NULL,
    "notes" TEXT,
    "recordedById" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TreatmentAdministration_treatmentId_fkey" FOREIGN KEY ("treatmentId") REFERENCES "Treatment" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "TreatmentAdministration_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "MedicationBatch" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "TreatmentAdministration_stockMovementId_fkey" FOREIGN KEY ("stockMovementId") REFERENCES "MedicationStockMovement" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "TreatmentAdministration_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "WithdrawalRestriction" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "flockId" INTEGER NOT NULL,
    "treatmentId" INTEGER,
    "medicationId" INTEGER NOT NULL,
    "instructionSource" TEXT NOT NULL,
    "prescribingVet" TEXT,
    "startDate" DATETIME NOT NULL,
    "lastAdministrationDate" DATETIME NOT NULL,
    "eggWithdrawalDays" INTEGER NOT NULL DEFAULT 0,
    "meatWithdrawalDays" INTEGER NOT NULL DEFAULT 0,
    "eggRestrictionEndDate" DATETIME,
    "meatRestrictionEndDate" DATETIME,
    "vetInstructions" TEXT,
    "responsibleUserId" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "supersedesRestrictionId" INTEGER,
    "amendmentReason" TEXT,
    "notes" TEXT,
    "recordedById" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "WithdrawalRestriction_flockId_fkey" FOREIGN KEY ("flockId") REFERENCES "Flock" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "WithdrawalRestriction_treatmentId_fkey" FOREIGN KEY ("treatmentId") REFERENCES "Treatment" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "WithdrawalRestriction_medicationId_fkey" FOREIGN KEY ("medicationId") REFERENCES "Medication" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "WithdrawalRestriction_responsibleUserId_fkey" FOREIGN KEY ("responsibleUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "WithdrawalRestriction_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "WithdrawalRestriction_supersedesRestrictionId_fkey" FOREIGN KEY ("supersedesRestrictionId") REFERENCES "WithdrawalRestriction" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "HealthIncident_reference_key" ON "HealthIncident"("reference");

-- CreateIndex
CREATE INDEX "HealthIncident_flockId_status_idx" ON "HealthIncident"("flockId", "status");

-- CreateIndex
CREATE INDEX "HealthIncident_houseId_incidentDate_idx" ON "HealthIncident"("houseId", "incidentDate");

-- CreateIndex
CREATE INDEX "HealthIncident_severity_status_idx" ON "HealthIncident"("severity", "status");

-- CreateIndex
CREATE INDEX "HealthIncident_followUpDate_idx" ON "HealthIncident"("followUpDate");

-- CreateIndex
CREATE UNIQUE INDEX "HealthObservation_flockEventId_key" ON "HealthObservation"("flockEventId");

-- CreateIndex
CREATE INDEX "HealthObservation_incidentId_observationDate_idx" ON "HealthObservation"("incidentId", "observationDate");

-- CreateIndex
CREATE INDEX "VeterinaryConsultation_flockId_consultationDate_idx" ON "VeterinaryConsultation"("flockId", "consultationDate");

-- CreateIndex
CREATE INDEX "VeterinaryConsultation_incidentId_idx" ON "VeterinaryConsultation"("incidentId");

-- CreateIndex
CREATE UNIQUE INDEX "Vaccine_code_key" ON "Vaccine"("code");

-- CreateIndex
CREATE INDEX "Vaccine_isActive_targetPoultryType_idx" ON "Vaccine"("isActive", "targetPoultryType");

-- CreateIndex
CREATE INDEX "VaccinationSchedule_flockId_scheduledDate_idx" ON "VaccinationSchedule"("flockId", "scheduledDate");

-- CreateIndex
CREATE INDEX "VaccinationSchedule_status_scheduledDate_idx" ON "VaccinationSchedule"("status", "scheduledDate");

-- CreateIndex
CREATE INDEX "VaccinationSchedule_vaccineId_idx" ON "VaccinationSchedule"("vaccineId");

-- CreateIndex
CREATE UNIQUE INDEX "VaccinationRecord_scheduleId_key" ON "VaccinationRecord"("scheduleId");

-- CreateIndex
CREATE INDEX "VaccinationRecord_flockId_administeredDate_idx" ON "VaccinationRecord"("flockId", "administeredDate");

-- CreateIndex
CREATE INDEX "VaccinationRecord_vaccineId_administeredDate_idx" ON "VaccinationRecord"("vaccineId", "administeredDate");

-- CreateIndex
CREATE UNIQUE INDEX "Medication_code_key" ON "Medication"("code");

-- CreateIndex
CREATE INDEX "Medication_isActive_productType_idx" ON "Medication"("isActive", "productType");

-- CreateIndex
CREATE INDEX "MedicationBatch_medicationId_expiryDate_idx" ON "MedicationBatch"("medicationId", "expiryDate");

-- CreateIndex
CREATE INDEX "MedicationBatch_expiryDate_idx" ON "MedicationBatch"("expiryDate");

-- CreateIndex
CREATE UNIQUE INDEX "MedicationBatch_medicationId_batchNumber_key" ON "MedicationBatch"("medicationId", "batchNumber");

-- CreateIndex
CREATE UNIQUE INDEX "MedicationStockMovement_idempotencyKey_key" ON "MedicationStockMovement"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "MedicationStockMovement_reversedMovementId_key" ON "MedicationStockMovement"("reversedMovementId");

-- CreateIndex
CREATE INDEX "MedicationStockMovement_medicationId_movementDate_idx" ON "MedicationStockMovement"("medicationId", "movementDate");

-- CreateIndex
CREATE INDEX "MedicationStockMovement_batchId_movementDate_idx" ON "MedicationStockMovement"("batchId", "movementDate");

-- CreateIndex
CREATE INDEX "MedicationStockMovement_treatmentId_idx" ON "MedicationStockMovement"("treatmentId");

-- CreateIndex
CREATE UNIQUE INDEX "Treatment_reference_key" ON "Treatment"("reference");

-- CreateIndex
CREATE INDEX "Treatment_flockId_status_idx" ON "Treatment"("flockId", "status");

-- CreateIndex
CREATE INDEX "Treatment_medicationId_startDate_idx" ON "Treatment"("medicationId", "startDate");

-- CreateIndex
CREATE INDEX "Treatment_incidentId_idx" ON "Treatment"("incidentId");

-- CreateIndex
CREATE UNIQUE INDEX "TreatmentAdministration_stockMovementId_key" ON "TreatmentAdministration"("stockMovementId");

-- CreateIndex
CREATE INDEX "TreatmentAdministration_treatmentId_eventDate_idx" ON "TreatmentAdministration"("treatmentId", "eventDate");

-- CreateIndex
CREATE UNIQUE INDEX "WithdrawalRestriction_supersedesRestrictionId_key" ON "WithdrawalRestriction"("supersedesRestrictionId");

-- CreateIndex
CREATE INDEX "WithdrawalRestriction_flockId_status_idx" ON "WithdrawalRestriction"("flockId", "status");

-- CreateIndex
CREATE INDEX "WithdrawalRestriction_eggRestrictionEndDate_idx" ON "WithdrawalRestriction"("eggRestrictionEndDate");

-- CreateIndex
CREATE INDEX "WithdrawalRestriction_meatRestrictionEndDate_idx" ON "WithdrawalRestriction"("meatRestrictionEndDate");
