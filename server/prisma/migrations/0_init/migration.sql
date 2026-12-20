-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "DeliveryMode" AS ENUM ('BODA', 'PARCEL');

-- CreateTable
CREATE TABLE "User" (
    "id" SERIAL NOT NULL,
    "email" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "phone" TEXT,
    "address" TEXT,
    "passwordHash" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "codApproved" BOOLEAN NOT NULL DEFAULT false,
    "failedLogins" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "lastLoginAt" TIMESTAMP(3),
    "tokenVersion" INTEGER NOT NULL DEFAULT 0,
    "reviewedById" INTEGER,
    "reviewedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoginAttempt" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER,
    "email" TEXT NOT NULL,
    "success" BOOLEAN NOT NULL,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoginAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER,
    "action" TEXT NOT NULL,
    "entity" TEXT,
    "entityId" TEXT,
    "detail" TEXT,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "dedupeKey" TEXT,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "House" (
    "id" SERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "section" TEXT,
    "houseType" TEXT NOT NULL,
    "capacity" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "House_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Flock" (
    "id" SERIAL NOT NULL,
    "reference" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "poultryType" TEXT NOT NULL,
    "breed" TEXT,
    "purpose" TEXT,
    "initialPopulation" INTEGER NOT NULL,
    "currentPopulation" INTEGER NOT NULL,
    "arrivalDate" TIMESTAMP(3) NOT NULL,
    "sourceName" TEXT,
    "houseId" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "closedAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Flock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FlockEvent" (
    "id" SERIAL NOT NULL,
    "flockId" INTEGER NOT NULL,
    "eventType" TEXT NOT NULL,
    "quantityDelta" INTEGER NOT NULL,
    "populationBefore" INTEGER NOT NULL,
    "populationAfter" INTEGER NOT NULL,
    "fromHouseId" INTEGER,
    "toHouseId" INTEGER,
    "eventDate" TIMESTAMP(3) NOT NULL,
    "reason" TEXT,
    "notes" TEXT,
    "recordedById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FlockEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EggPackagingUnit" (
    "id" SERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "eggsPerUnit" INTEGER NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EggPackagingUnit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EggCollection" (
    "id" SERIAL NOT NULL,
    "collectionDate" TIMESTAMP(3) NOT NULL,
    "flockId" INTEGER NOT NULL,
    "houseId" INTEGER NOT NULL,
    "normalEggs" INTEGER NOT NULL,
    "smallEggs" INTEGER NOT NULL,
    "crackedEggs" INTEGER NOT NULL,
    "damagedEggs" INTEGER NOT NULL,
    "totalEggs" INTEGER NOT NULL,
    "liveBirdsAtCollection" INTEGER NOT NULL,
    "notes" TEXT,
    "recordedById" INTEGER NOT NULL,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EggCollection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeedType" (
    "id" SERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "poultryCategory" TEXT,
    "lowStockThresholdGrams" INTEGER,
    "currentStockGrams" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeedType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeedStockMovement" (
    "id" SERIAL NOT NULL,
    "feedTypeId" INTEGER NOT NULL,
    "movementType" TEXT NOT NULL,
    "quantityDeltaGrams" INTEGER NOT NULL,
    "balanceBeforeGrams" INTEGER NOT NULL,
    "balanceAfterGrams" INTEGER NOT NULL,
    "movementDate" TIMESTAMP(3) NOT NULL,
    "flockId" INTEGER,
    "houseId" INTEGER,
    "referenceNo" TEXT,
    "idempotencyKey" TEXT,
    "sourceRef" TEXT,
    "reason" TEXT,
    "notes" TEXT,
    "reversedMovementId" INTEGER,
    "recordedById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FeedStockMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HealthIncident" (
    "id" SERIAL NOT NULL,
    "reference" TEXT NOT NULL,
    "flockId" INTEGER NOT NULL,
    "houseId" INTEGER NOT NULL,
    "incidentDate" TIMESTAMP(3) NOT NULL,
    "title" TEXT NOT NULL,
    "observedSymptoms" TEXT NOT NULL,
    "suspectedCondition" TEXT,
    "confirmedDiagnosis" TEXT,
    "severity" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "affectedCount" INTEGER,
    "followUpDate" TIMESTAMP(3),
    "followUpStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "resolutionNotes" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "recordedById" INTEGER NOT NULL,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HealthIncident_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HealthObservation" (
    "id" SERIAL NOT NULL,
    "incidentId" INTEGER NOT NULL,
    "observationDate" TIMESTAMP(3) NOT NULL,
    "observedSymptoms" TEXT NOT NULL,
    "flockCondition" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "affectedCount" INTEGER,
    "deceasedCount" INTEGER NOT NULL DEFAULT 0,
    "flockEventId" INTEGER,
    "notes" TEXT,
    "recordedById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HealthObservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VeterinaryConsultation" (
    "id" SERIAL NOT NULL,
    "flockId" INTEGER NOT NULL,
    "houseId" INTEGER,
    "incidentId" INTEGER,
    "consultationDate" TIMESTAMP(3) NOT NULL,
    "vetName" TEXT NOT NULL,
    "vetLicenseOrClinic" TEXT,
    "vetContact" TEXT,
    "diagnosis" TEXT,
    "recommendations" TEXT NOT NULL,
    "followUpDate" TIMESTAMP(3),
    "notes" TEXT,
    "recordedById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VeterinaryConsultation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Vaccine" (
    "id" SERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "targetPoultryType" TEXT NOT NULL,
    "diseasePrevented" TEXT NOT NULL,
    "administrationMethod" TEXT NOT NULL,
    "manufacturer" TEXT,
    "formulation" TEXT,
    "storageInstructions" TEXT,
    "referenceDoc" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Vaccine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VaccinationSchedule" (
    "id" SERIAL NOT NULL,
    "scheduleName" TEXT,
    "flockId" INTEGER NOT NULL,
    "vaccineId" INTEGER NOT NULL,
    "scheduledDate" TIMESTAMP(3) NOT NULL,
    "recommendedAgeDays" INTEGER,
    "recommendedStage" TEXT,
    "veterinaryGuidanceSource" TEXT NOT NULL,
    "vetInstructions" TEXT,
    "assignedToId" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "postponedToDate" TIMESTAMP(3),
    "statusReason" TEXT,
    "notes" TEXT,
    "createdById" INTEGER NOT NULL,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VaccinationSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VaccinationRecord" (
    "id" SERIAL NOT NULL,
    "scheduleId" INTEGER,
    "flockId" INTEGER NOT NULL,
    "houseId" INTEGER NOT NULL,
    "vaccineId" INTEGER NOT NULL,
    "administeredDate" TIMESTAMP(3) NOT NULL,
    "birdsCovered" INTEGER NOT NULL,
    "birdsMissed" INTEGER NOT NULL DEFAULT 0,
    "administrationMethod" TEXT NOT NULL,
    "batchNumber" TEXT NOT NULL,
    "expiryDate" TIMESTAMP(3) NOT NULL,
    "administeredById" INTEGER NOT NULL,
    "veterinaryProfessional" TEXT,
    "dosageInstructions" TEXT,
    "idempotencyKey" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VaccinationRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Medication" (
    "id" SERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "activeIngredient" TEXT NOT NULL,
    "productType" TEXT NOT NULL,
    "manufacturer" TEXT,
    "formulation" TEXT NOT NULL,
    "baseUnit" TEXT NOT NULL,
    "lowStockThresholdUnits" INTEGER,
    "currentStockUnits" INTEGER NOT NULL DEFAULT 0,
    "storageInstructions" TEXT,
    "supplierRef" TEXT,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Medication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MedicationBatch" (
    "id" SERIAL NOT NULL,
    "medicationId" INTEGER NOT NULL,
    "batchNumber" TEXT NOT NULL,
    "expiryDate" TIMESTAMP(3) NOT NULL,
    "initialQuantityUnits" INTEGER NOT NULL,
    "currentQuantityUnits" INTEGER NOT NULL,
    "supplierRef" TEXT,
    "receivedDate" TIMESTAMP(3) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MedicationBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MedicationStockMovement" (
    "id" SERIAL NOT NULL,
    "medicationId" INTEGER NOT NULL,
    "batchId" INTEGER,
    "movementType" TEXT NOT NULL,
    "quantityDeltaUnits" INTEGER NOT NULL,
    "balanceBeforeUnits" INTEGER NOT NULL,
    "balanceAfterUnits" INTEGER NOT NULL,
    "displayQuantity" TEXT,
    "displayUnit" TEXT,
    "movementDate" TIMESTAMP(3) NOT NULL,
    "treatmentId" INTEGER,
    "referenceNo" TEXT,
    "idempotencyKey" TEXT,
    "reason" TEXT,
    "notes" TEXT,
    "reversedMovementId" INTEGER,
    "recordedById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MedicationStockMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Treatment" (
    "id" SERIAL NOT NULL,
    "reference" TEXT NOT NULL,
    "flockId" INTEGER NOT NULL,
    "houseId" INTEGER NOT NULL,
    "incidentId" INTEGER,
    "consultationId" INTEGER,
    "medicationId" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "vetInstructionSource" TEXT NOT NULL,
    "prescribingVet" TEXT,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3),
    "dosageInstructions" TEXT NOT NULL,
    "administrationMethod" TEXT NOT NULL,
    "frequency" TEXT NOT NULL,
    "responsibleUserId" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "statusReason" TEXT,
    "notes" TEXT,
    "recordedById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Treatment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TreatmentAdministration" (
    "id" SERIAL NOT NULL,
    "treatmentId" INTEGER NOT NULL,
    "eventType" TEXT NOT NULL,
    "eventDate" TIMESTAMP(3) NOT NULL,
    "birdsAdministered" INTEGER,
    "administrationMethod" TEXT,
    "quantityIssuedUnits" INTEGER,
    "displayQuantity" TEXT,
    "displayUnit" TEXT,
    "batchId" INTEGER,
    "stockMovementId" INTEGER,
    "idempotencyKey" TEXT,
    "detail" TEXT NOT NULL,
    "notes" TEXT,
    "administeredById" INTEGER,
    "recordedById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TreatmentAdministration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WithdrawalRestriction" (
    "id" SERIAL NOT NULL,
    "flockId" INTEGER NOT NULL,
    "treatmentId" INTEGER,
    "administrationId" INTEGER,
    "medicationId" INTEGER NOT NULL,
    "restrictionType" TEXT NOT NULL,
    "instructionSource" TEXT NOT NULL,
    "prescribingVet" TEXT,
    "startDate" TIMESTAMP(3) NOT NULL,
    "lastAdministrationDate" TIMESTAMP(3) NOT NULL,
    "eggWithdrawalDays" INTEGER NOT NULL DEFAULT 0,
    "meatWithdrawalDays" INTEGER NOT NULL DEFAULT 0,
    "eggRestrictionEndDate" TIMESTAMP(3),
    "meatRestrictionEndDate" TIMESTAMP(3),
    "vetInstructions" TEXT,
    "responsibleUserId" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "supersedesRestrictionId" INTEGER,
    "amendmentReason" TEXT,
    "clearedAt" TIMESTAMP(3),
    "clearedById" INTEGER,
    "clearanceReason" TEXT,
    "clearanceEvidenceSource" TEXT,
    "notes" TEXT,
    "recordedById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WithdrawalRestriction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Product" (
    "id" SERIAL NOT NULL,
    "sku" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT,
    "imageUrl" TEXT,
    "saleUnitLabel" TEXT NOT NULL,
    "eggPackagingUnitId" INTEGER,
    "baseUnitType" TEXT NOT NULL,
    "baseUnitsPerSaleUnit" INTEGER NOT NULL DEFAULT 1,
    "unitPriceMinor" INTEGER NOT NULL,
    "availableUnits" INTEGER NOT NULL DEFAULT 0,
    "reservedUnits" INTEGER NOT NULL DEFAULT 0,
    "lowStockThresholdUnits" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isCustomerVisible" BOOLEAN NOT NULL DEFAULT false,
    "createdById" INTEGER,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductAllocationMovement" (
    "id" SERIAL NOT NULL,
    "productId" INTEGER NOT NULL,
    "movementType" TEXT NOT NULL,
    "quantityDeltaUnits" INTEGER NOT NULL,
    "balanceBeforeUnits" INTEGER NOT NULL,
    "balanceAfterUnits" INTEGER NOT NULL,
    "movementDate" TIMESTAMP(3) NOT NULL,
    "sourceFlockId" INTEGER,
    "orderId" INTEGER,
    "idempotencyKey" TEXT,
    "reversedMovementId" INTEGER,
    "reason" TEXT,
    "notes" TEXT,
    "recordedById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductAllocationMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EggCollectionAllocation" (
    "id" SERIAL NOT NULL,
    "movementId" INTEGER NOT NULL,
    "productId" INTEGER NOT NULL,
    "eggCollectionId" INTEGER NOT NULL,
    "allocatedEggs" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EggCollectionAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Cart" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Cart_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CartItem" (
    "id" SERIAL NOT NULL,
    "cartId" INTEGER NOT NULL,
    "productId" INTEGER NOT NULL,
    "quantityUnits" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CartItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeliveryZone" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "deliveryMode" "DeliveryMode" NOT NULL DEFAULT 'BODA',
    "description" TEXT,
    "feeMinor" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeliveryZone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Order" (
    "id" SERIAL NOT NULL,
    "orderNumber" TEXT NOT NULL,
    "customerId" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "paymentStatus" TEXT NOT NULL DEFAULT 'UNPAID',
    "fulfilmentMethod" TEXT NOT NULL,
    "paymentMethod" TEXT NOT NULL,
    "deliveryZoneId" INTEGER,
    "deliveryAddress" TEXT,
    "deliveryPhone" TEXT,
    "subtotalMinor" INTEGER NOT NULL,
    "deliveryFeeMinor" INTEGER NOT NULL DEFAULT 0,
    "totalMinor" INTEGER NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "reservationExpiresAt" TIMESTAMP(3),
    "notes" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "dispatchedAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" INTEGER,
    "cancellationReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderItem" (
    "id" SERIAL NOT NULL,
    "orderId" INTEGER NOT NULL,
    "productId" INTEGER NOT NULL,
    "skuSnapshot" TEXT NOT NULL,
    "nameSnapshot" TEXT NOT NULL,
    "saleUnitLabelSnapshot" TEXT NOT NULL,
    "unitPriceMinorSnapshot" INTEGER NOT NULL,
    "quantityUnits" INTEGER NOT NULL,
    "lineTotalMinor" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockReservation" (
    "id" SERIAL NOT NULL,
    "orderId" INTEGER NOT NULL,
    "productId" INTEGER NOT NULL,
    "quantityUnits" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "releasedAt" TIMESTAMP(3),
    "fulfilledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StockReservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderStatusHistory" (
    "id" SERIAL NOT NULL,
    "orderId" INTEGER NOT NULL,
    "fromStatus" TEXT,
    "toStatus" TEXT NOT NULL,
    "actorId" INTEGER,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderStatusHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentTransaction" (
    "id" SERIAL NOT NULL,
    "orderId" INTEGER NOT NULL,
    "method" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "externalRef" TEXT,
    "checkoutRequestId" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "payerPhone" TEXT,
    "recordedById" INTEGER,
    "verifiedById" INTEGER,
    "verifiedAt" TIMESTAMP(3),
    "failureReason" TEXT,
    "rawCallbackMeta" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Refund" (
    "id" SERIAL NOT NULL,
    "orderId" INTEGER NOT NULL,
    "paymentTransactionId" INTEGER NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "externalRef" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "requestedById" INTEGER NOT NULL,
    "approvedById" INTEGER,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Refund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Delivery" (
    "id" SERIAL NOT NULL,
    "orderId" INTEGER NOT NULL,
    "deliveryMode" "DeliveryMode" NOT NULL DEFAULT 'BODA',
    "driverId" INTEGER,
    "assignedById" INTEGER,
    "riderName" TEXT,
    "riderPhone" TEXT,
    "carrierName" TEXT,
    "parcelReference" TEXT,
    "stageName" TEXT,
    "status" TEXT NOT NULL,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "scheduledDate" TIMESTAMP(3),
    "assignedAt" TIMESTAMP(3),
    "dispatchedAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "customerConfirmedAt" TIMESTAMP(3),
    "customerRating" INTEGER,
    "recipientName" TEXT,
    "proofNotes" TEXT,
    "dispatcherNote" TEXT,
    "failureReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Delivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceCategory" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinanceCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceEntry" (
    "id" SERIAL NOT NULL,
    "entryDate" TIMESTAMP(3) NOT NULL,
    "type" TEXT NOT NULL,
    "categoryId" INTEGER NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "sourceType" TEXT,
    "sourceId" INTEGER,
    "createdById" INTEGER NOT NULL,
    "voidedAt" TIMESTAMP(3),
    "voidedById" INTEGER,
    "voidReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinanceEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Supplier" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "nameNormalized" TEXT NOT NULL,
    "contactPerson" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "category" TEXT NOT NULL,
    "address" TEXT,
    "notes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierDelivery" (
    "id" SERIAL NOT NULL,
    "supplierId" INTEGER NOT NULL,
    "deliveryDate" TIMESTAMP(3) NOT NULL,
    "reference" TEXT,
    "description" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "notes" TEXT,
    "rating" INTEGER,
    "ratingNote" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidedById" INTEGER,
    "voidReason" TEXT,
    "createdById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierPayment" (
    "id" SERIAL NOT NULL,
    "supplierId" INTEGER NOT NULL,
    "paymentDate" TIMESTAMP(3) NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "method" TEXT NOT NULL,
    "reference" TEXT,
    "notes" TEXT,
    "financeCategoryId" INTEGER NOT NULL,
    "voidedAt" TIMESTAMP(3),
    "voidedById" INTEGER,
    "voidReason" TEXT,
    "createdById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "User_role_status_idx" ON "User"("role", "status");

-- CreateIndex
CREATE INDEX "LoginAttempt_email_createdAt_idx" ON "LoginAttempt"("email", "createdAt");

-- CreateIndex
CREATE INDEX "LoginAttempt_userId_idx" ON "LoginAttempt"("userId");

-- CreateIndex
CREATE INDEX "AuditLog_userId_idx" ON "AuditLog"("userId");

-- CreateIndex
CREATE INDEX "AuditLog_action_createdAt_idx" ON "AuditLog"("action", "createdAt");

-- CreateIndex
CREATE INDEX "Notification_userId_readAt_idx" ON "Notification"("userId", "readAt");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_userId_dedupeKey_key" ON "Notification"("userId", "dedupeKey");

-- CreateIndex
CREATE UNIQUE INDEX "House_code_key" ON "House"("code");

-- CreateIndex
CREATE INDEX "House_status_idx" ON "House"("status");

-- CreateIndex
CREATE INDEX "House_houseType_idx" ON "House"("houseType");

-- CreateIndex
CREATE UNIQUE INDEX "Flock_reference_key" ON "Flock"("reference");

-- CreateIndex
CREATE INDEX "Flock_status_idx" ON "Flock"("status");

-- CreateIndex
CREATE INDEX "Flock_houseId_status_idx" ON "Flock"("houseId", "status");

-- CreateIndex
CREATE INDEX "Flock_poultryType_idx" ON "Flock"("poultryType");

-- CreateIndex
CREATE INDEX "FlockEvent_flockId_eventDate_idx" ON "FlockEvent"("flockId", "eventDate");

-- CreateIndex
CREATE INDEX "FlockEvent_eventType_createdAt_idx" ON "FlockEvent"("eventType", "createdAt");

-- CreateIndex
CREATE INDEX "FlockEvent_toHouseId_idx" ON "FlockEvent"("toHouseId");

-- CreateIndex
CREATE UNIQUE INDEX "EggPackagingUnit_code_key" ON "EggPackagingUnit"("code");

-- CreateIndex
CREATE INDEX "EggPackagingUnit_isActive_idx" ON "EggPackagingUnit"("isActive");

-- CreateIndex
CREATE INDEX "EggCollection_collectionDate_idx" ON "EggCollection"("collectionDate");

-- CreateIndex
CREATE INDEX "EggCollection_houseId_collectionDate_idx" ON "EggCollection"("houseId", "collectionDate");

-- CreateIndex
CREATE INDEX "EggCollection_flockId_collectionDate_idx" ON "EggCollection"("flockId", "collectionDate");

-- CreateIndex
CREATE UNIQUE INDEX "EggCollection_flockId_collectionDate_key" ON "EggCollection"("flockId", "collectionDate");

-- CreateIndex
CREATE UNIQUE INDEX "FeedType_code_key" ON "FeedType"("code");

-- CreateIndex
CREATE INDEX "FeedType_isActive_idx" ON "FeedType"("isActive");

-- CreateIndex
CREATE INDEX "FeedType_poultryCategory_idx" ON "FeedType"("poultryCategory");

-- CreateIndex
CREATE UNIQUE INDEX "FeedStockMovement_idempotencyKey_key" ON "FeedStockMovement"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "FeedStockMovement_reversedMovementId_key" ON "FeedStockMovement"("reversedMovementId");

-- CreateIndex
CREATE INDEX "FeedStockMovement_feedTypeId_movementDate_idx" ON "FeedStockMovement"("feedTypeId", "movementDate");

-- CreateIndex
CREATE INDEX "FeedStockMovement_movementType_movementDate_idx" ON "FeedStockMovement"("movementType", "movementDate");

-- CreateIndex
CREATE INDEX "FeedStockMovement_flockId_movementDate_idx" ON "FeedStockMovement"("flockId", "movementDate");

-- CreateIndex
CREATE INDEX "FeedStockMovement_houseId_movementDate_idx" ON "FeedStockMovement"("houseId", "movementDate");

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
CREATE UNIQUE INDEX "VaccinationRecord_idempotencyKey_key" ON "VaccinationRecord"("idempotencyKey");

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
CREATE UNIQUE INDEX "TreatmentAdministration_idempotencyKey_key" ON "TreatmentAdministration"("idempotencyKey");

-- CreateIndex
CREATE INDEX "TreatmentAdministration_treatmentId_eventDate_idx" ON "TreatmentAdministration"("treatmentId", "eventDate");

-- CreateIndex
CREATE UNIQUE INDEX "WithdrawalRestriction_supersedesRestrictionId_key" ON "WithdrawalRestriction"("supersedesRestrictionId");

-- CreateIndex
CREATE INDEX "WithdrawalRestriction_flockId_status_idx" ON "WithdrawalRestriction"("flockId", "status");

-- CreateIndex
CREATE INDEX "WithdrawalRestriction_flockId_restrictionType_status_idx" ON "WithdrawalRestriction"("flockId", "restrictionType", "status");

-- CreateIndex
CREATE INDEX "WithdrawalRestriction_administrationId_idx" ON "WithdrawalRestriction"("administrationId");

-- CreateIndex
CREATE INDEX "WithdrawalRestriction_eggRestrictionEndDate_idx" ON "WithdrawalRestriction"("eggRestrictionEndDate");

-- CreateIndex
CREATE INDEX "WithdrawalRestriction_meatRestrictionEndDate_idx" ON "WithdrawalRestriction"("meatRestrictionEndDate");

-- CreateIndex
CREATE UNIQUE INDEX "Product_sku_key" ON "Product"("sku");

-- CreateIndex
CREATE INDEX "Product_category_isActive_idx" ON "Product"("category", "isActive");

-- CreateIndex
CREATE INDEX "Product_isActive_isCustomerVisible_idx" ON "Product"("isActive", "isCustomerVisible");

-- CreateIndex
CREATE UNIQUE INDEX "ProductAllocationMovement_idempotencyKey_key" ON "ProductAllocationMovement"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "ProductAllocationMovement_reversedMovementId_key" ON "ProductAllocationMovement"("reversedMovementId");

-- CreateIndex
CREATE INDEX "ProductAllocationMovement_productId_movementDate_idx" ON "ProductAllocationMovement"("productId", "movementDate");

-- CreateIndex
CREATE INDEX "ProductAllocationMovement_movementType_movementDate_idx" ON "ProductAllocationMovement"("movementType", "movementDate");

-- CreateIndex
CREATE INDEX "ProductAllocationMovement_sourceFlockId_idx" ON "ProductAllocationMovement"("sourceFlockId");

-- CreateIndex
CREATE INDEX "ProductAllocationMovement_orderId_idx" ON "ProductAllocationMovement"("orderId");

-- CreateIndex
CREATE INDEX "EggCollectionAllocation_eggCollectionId_idx" ON "EggCollectionAllocation"("eggCollectionId");

-- CreateIndex
CREATE INDEX "EggCollectionAllocation_productId_idx" ON "EggCollectionAllocation"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "EggCollectionAllocation_movementId_eggCollectionId_key" ON "EggCollectionAllocation"("movementId", "eggCollectionId");

-- CreateIndex
CREATE UNIQUE INDEX "Cart_userId_key" ON "Cart"("userId");

-- CreateIndex
CREATE INDEX "CartItem_productId_idx" ON "CartItem"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "CartItem_cartId_productId_key" ON "CartItem"("cartId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryZone_name_key" ON "DeliveryZone"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Order_orderNumber_key" ON "Order"("orderNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Order_idempotencyKey_key" ON "Order"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Order_customerId_createdAt_idx" ON "Order"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "Order_status_createdAt_idx" ON "Order"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Order_paymentStatus_idx" ON "Order"("paymentStatus");

-- CreateIndex
CREATE INDEX "Order_reservationExpiresAt_idx" ON "Order"("reservationExpiresAt");

-- CreateIndex
CREATE INDEX "OrderItem_productId_idx" ON "OrderItem"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "OrderItem_orderId_productId_key" ON "OrderItem"("orderId", "productId");

-- CreateIndex
CREATE INDEX "StockReservation_productId_status_idx" ON "StockReservation"("productId", "status");

-- CreateIndex
CREATE INDEX "StockReservation_status_expiresAt_idx" ON "StockReservation"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "StockReservation_orderId_productId_key" ON "StockReservation"("orderId", "productId");

-- CreateIndex
CREATE INDEX "OrderStatusHistory_orderId_createdAt_idx" ON "OrderStatusHistory"("orderId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentTransaction_externalRef_key" ON "PaymentTransaction"("externalRef");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentTransaction_checkoutRequestId_key" ON "PaymentTransaction"("checkoutRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentTransaction_idempotencyKey_key" ON "PaymentTransaction"("idempotencyKey");

-- CreateIndex
CREATE INDEX "PaymentTransaction_orderId_status_idx" ON "PaymentTransaction"("orderId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Refund_externalRef_key" ON "Refund"("externalRef");

-- CreateIndex
CREATE UNIQUE INDEX "Refund_idempotencyKey_key" ON "Refund"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Refund_orderId_status_idx" ON "Refund"("orderId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Delivery_orderId_key" ON "Delivery"("orderId");

-- CreateIndex
CREATE INDEX "Delivery_driverId_status_idx" ON "Delivery"("driverId", "status");

-- CreateIndex
CREATE INDEX "Delivery_status_scheduledDate_idx" ON "Delivery"("status", "scheduledDate");

-- CreateIndex
CREATE INDEX "Delivery_deliveryMode_status_idx" ON "Delivery"("deliveryMode", "status");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceCategory_name_key" ON "FinanceCategory"("name");

-- CreateIndex
CREATE INDEX "FinanceCategory_type_isActive_idx" ON "FinanceCategory"("type", "isActive");

-- CreateIndex
CREATE INDEX "FinanceEntry_entryDate_type_idx" ON "FinanceEntry"("entryDate", "type");

-- CreateIndex
CREATE INDEX "FinanceEntry_categoryId_idx" ON "FinanceEntry"("categoryId");

-- CreateIndex
CREATE INDEX "FinanceEntry_voidedAt_idx" ON "FinanceEntry"("voidedAt");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceEntry_sourceType_sourceId_key" ON "FinanceEntry"("sourceType", "sourceId");

-- CreateIndex
CREATE UNIQUE INDEX "Supplier_nameNormalized_key" ON "Supplier"("nameNormalized");

-- CreateIndex
CREATE INDEX "Supplier_category_isActive_idx" ON "Supplier"("category", "isActive");

-- CreateIndex
CREATE INDEX "Supplier_isActive_idx" ON "Supplier"("isActive");

-- CreateIndex
CREATE INDEX "SupplierDelivery_supplierId_deliveryDate_idx" ON "SupplierDelivery"("supplierId", "deliveryDate");

-- CreateIndex
CREATE INDEX "SupplierDelivery_supplierId_voidedAt_idx" ON "SupplierDelivery"("supplierId", "voidedAt");

-- CreateIndex
CREATE INDEX "SupplierPayment_supplierId_paymentDate_idx" ON "SupplierPayment"("supplierId", "paymentDate");

-- CreateIndex
CREATE INDEX "SupplierPayment_supplierId_voidedAt_idx" ON "SupplierPayment"("supplierId", "voidedAt");

-- CreateIndex
CREATE INDEX "SupplierPayment_financeCategoryId_idx" ON "SupplierPayment"("financeCategoryId");

-- AddForeignKey
ALTER TABLE "LoginAttempt" ADD CONSTRAINT "LoginAttempt_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "House" ADD CONSTRAINT "House_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Flock" ADD CONSTRAINT "Flock_houseId_fkey" FOREIGN KEY ("houseId") REFERENCES "House"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Flock" ADD CONSTRAINT "Flock_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FlockEvent" ADD CONSTRAINT "FlockEvent_flockId_fkey" FOREIGN KEY ("flockId") REFERENCES "Flock"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FlockEvent" ADD CONSTRAINT "FlockEvent_fromHouseId_fkey" FOREIGN KEY ("fromHouseId") REFERENCES "House"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FlockEvent" ADD CONSTRAINT "FlockEvent_toHouseId_fkey" FOREIGN KEY ("toHouseId") REFERENCES "House"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FlockEvent" ADD CONSTRAINT "FlockEvent_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EggPackagingUnit" ADD CONSTRAINT "EggPackagingUnit_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EggCollection" ADD CONSTRAINT "EggCollection_flockId_fkey" FOREIGN KEY ("flockId") REFERENCES "Flock"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EggCollection" ADD CONSTRAINT "EggCollection_houseId_fkey" FOREIGN KEY ("houseId") REFERENCES "House"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EggCollection" ADD CONSTRAINT "EggCollection_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EggCollection" ADD CONSTRAINT "EggCollection_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeedType" ADD CONSTRAINT "FeedType_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeedStockMovement" ADD CONSTRAINT "FeedStockMovement_feedTypeId_fkey" FOREIGN KEY ("feedTypeId") REFERENCES "FeedType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeedStockMovement" ADD CONSTRAINT "FeedStockMovement_flockId_fkey" FOREIGN KEY ("flockId") REFERENCES "Flock"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeedStockMovement" ADD CONSTRAINT "FeedStockMovement_houseId_fkey" FOREIGN KEY ("houseId") REFERENCES "House"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeedStockMovement" ADD CONSTRAINT "FeedStockMovement_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeedStockMovement" ADD CONSTRAINT "FeedStockMovement_reversedMovementId_fkey" FOREIGN KEY ("reversedMovementId") REFERENCES "FeedStockMovement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HealthIncident" ADD CONSTRAINT "HealthIncident_flockId_fkey" FOREIGN KEY ("flockId") REFERENCES "Flock"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HealthIncident" ADD CONSTRAINT "HealthIncident_houseId_fkey" FOREIGN KEY ("houseId") REFERENCES "House"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HealthIncident" ADD CONSTRAINT "HealthIncident_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HealthIncident" ADD CONSTRAINT "HealthIncident_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HealthObservation" ADD CONSTRAINT "HealthObservation_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "HealthIncident"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HealthObservation" ADD CONSTRAINT "HealthObservation_flockEventId_fkey" FOREIGN KEY ("flockEventId") REFERENCES "FlockEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HealthObservation" ADD CONSTRAINT "HealthObservation_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VeterinaryConsultation" ADD CONSTRAINT "VeterinaryConsultation_flockId_fkey" FOREIGN KEY ("flockId") REFERENCES "Flock"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VeterinaryConsultation" ADD CONSTRAINT "VeterinaryConsultation_houseId_fkey" FOREIGN KEY ("houseId") REFERENCES "House"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VeterinaryConsultation" ADD CONSTRAINT "VeterinaryConsultation_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "HealthIncident"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VeterinaryConsultation" ADD CONSTRAINT "VeterinaryConsultation_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vaccine" ADD CONSTRAINT "Vaccine_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VaccinationSchedule" ADD CONSTRAINT "VaccinationSchedule_flockId_fkey" FOREIGN KEY ("flockId") REFERENCES "Flock"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VaccinationSchedule" ADD CONSTRAINT "VaccinationSchedule_vaccineId_fkey" FOREIGN KEY ("vaccineId") REFERENCES "Vaccine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VaccinationSchedule" ADD CONSTRAINT "VaccinationSchedule_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VaccinationSchedule" ADD CONSTRAINT "VaccinationSchedule_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VaccinationSchedule" ADD CONSTRAINT "VaccinationSchedule_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VaccinationRecord" ADD CONSTRAINT "VaccinationRecord_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "VaccinationSchedule"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VaccinationRecord" ADD CONSTRAINT "VaccinationRecord_flockId_fkey" FOREIGN KEY ("flockId") REFERENCES "Flock"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VaccinationRecord" ADD CONSTRAINT "VaccinationRecord_houseId_fkey" FOREIGN KEY ("houseId") REFERENCES "House"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VaccinationRecord" ADD CONSTRAINT "VaccinationRecord_vaccineId_fkey" FOREIGN KEY ("vaccineId") REFERENCES "Vaccine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VaccinationRecord" ADD CONSTRAINT "VaccinationRecord_administeredById_fkey" FOREIGN KEY ("administeredById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Medication" ADD CONSTRAINT "Medication_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationBatch" ADD CONSTRAINT "MedicationBatch_medicationId_fkey" FOREIGN KEY ("medicationId") REFERENCES "Medication"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationBatch" ADD CONSTRAINT "MedicationBatch_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationStockMovement" ADD CONSTRAINT "MedicationStockMovement_medicationId_fkey" FOREIGN KEY ("medicationId") REFERENCES "Medication"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationStockMovement" ADD CONSTRAINT "MedicationStockMovement_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "MedicationBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationStockMovement" ADD CONSTRAINT "MedicationStockMovement_treatmentId_fkey" FOREIGN KEY ("treatmentId") REFERENCES "Treatment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationStockMovement" ADD CONSTRAINT "MedicationStockMovement_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationStockMovement" ADD CONSTRAINT "MedicationStockMovement_reversedMovementId_fkey" FOREIGN KEY ("reversedMovementId") REFERENCES "MedicationStockMovement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Treatment" ADD CONSTRAINT "Treatment_flockId_fkey" FOREIGN KEY ("flockId") REFERENCES "Flock"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Treatment" ADD CONSTRAINT "Treatment_houseId_fkey" FOREIGN KEY ("houseId") REFERENCES "House"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Treatment" ADD CONSTRAINT "Treatment_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "HealthIncident"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Treatment" ADD CONSTRAINT "Treatment_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "VeterinaryConsultation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Treatment" ADD CONSTRAINT "Treatment_medicationId_fkey" FOREIGN KEY ("medicationId") REFERENCES "Medication"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Treatment" ADD CONSTRAINT "Treatment_responsibleUserId_fkey" FOREIGN KEY ("responsibleUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Treatment" ADD CONSTRAINT "Treatment_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreatmentAdministration" ADD CONSTRAINT "TreatmentAdministration_treatmentId_fkey" FOREIGN KEY ("treatmentId") REFERENCES "Treatment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreatmentAdministration" ADD CONSTRAINT "TreatmentAdministration_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "MedicationBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreatmentAdministration" ADD CONSTRAINT "TreatmentAdministration_stockMovementId_fkey" FOREIGN KEY ("stockMovementId") REFERENCES "MedicationStockMovement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreatmentAdministration" ADD CONSTRAINT "TreatmentAdministration_administeredById_fkey" FOREIGN KEY ("administeredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreatmentAdministration" ADD CONSTRAINT "TreatmentAdministration_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WithdrawalRestriction" ADD CONSTRAINT "WithdrawalRestriction_flockId_fkey" FOREIGN KEY ("flockId") REFERENCES "Flock"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WithdrawalRestriction" ADD CONSTRAINT "WithdrawalRestriction_treatmentId_fkey" FOREIGN KEY ("treatmentId") REFERENCES "Treatment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WithdrawalRestriction" ADD CONSTRAINT "WithdrawalRestriction_administrationId_fkey" FOREIGN KEY ("administrationId") REFERENCES "TreatmentAdministration"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WithdrawalRestriction" ADD CONSTRAINT "WithdrawalRestriction_medicationId_fkey" FOREIGN KEY ("medicationId") REFERENCES "Medication"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WithdrawalRestriction" ADD CONSTRAINT "WithdrawalRestriction_responsibleUserId_fkey" FOREIGN KEY ("responsibleUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WithdrawalRestriction" ADD CONSTRAINT "WithdrawalRestriction_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WithdrawalRestriction" ADD CONSTRAINT "WithdrawalRestriction_clearedById_fkey" FOREIGN KEY ("clearedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WithdrawalRestriction" ADD CONSTRAINT "WithdrawalRestriction_supersedesRestrictionId_fkey" FOREIGN KEY ("supersedesRestrictionId") REFERENCES "WithdrawalRestriction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_eggPackagingUnitId_fkey" FOREIGN KEY ("eggPackagingUnitId") REFERENCES "EggPackagingUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductAllocationMovement" ADD CONSTRAINT "ProductAllocationMovement_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductAllocationMovement" ADD CONSTRAINT "ProductAllocationMovement_sourceFlockId_fkey" FOREIGN KEY ("sourceFlockId") REFERENCES "Flock"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductAllocationMovement" ADD CONSTRAINT "ProductAllocationMovement_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductAllocationMovement" ADD CONSTRAINT "ProductAllocationMovement_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductAllocationMovement" ADD CONSTRAINT "ProductAllocationMovement_reversedMovementId_fkey" FOREIGN KEY ("reversedMovementId") REFERENCES "ProductAllocationMovement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EggCollectionAllocation" ADD CONSTRAINT "EggCollectionAllocation_movementId_fkey" FOREIGN KEY ("movementId") REFERENCES "ProductAllocationMovement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EggCollectionAllocation" ADD CONSTRAINT "EggCollectionAllocation_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EggCollectionAllocation" ADD CONSTRAINT "EggCollectionAllocation_eggCollectionId_fkey" FOREIGN KEY ("eggCollectionId") REFERENCES "EggCollection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cart" ADD CONSTRAINT "Cart_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CartItem" ADD CONSTRAINT "CartItem_cartId_fkey" FOREIGN KEY ("cartId") REFERENCES "Cart"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CartItem" ADD CONSTRAINT "CartItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_deliveryZoneId_fkey" FOREIGN KEY ("deliveryZoneId") REFERENCES "DeliveryZone"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockReservation" ADD CONSTRAINT "StockReservation_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockReservation" ADD CONSTRAINT "StockReservation_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderStatusHistory" ADD CONSTRAINT "OrderStatusHistory_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderStatusHistory" ADD CONSTRAINT "OrderStatusHistory_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT "PaymentTransaction_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT "PaymentTransaction_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT "PaymentTransaction_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_paymentTransactionId_fkey" FOREIGN KEY ("paymentTransactionId") REFERENCES "PaymentTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Delivery" ADD CONSTRAINT "Delivery_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Delivery" ADD CONSTRAINT "Delivery_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Delivery" ADD CONSTRAINT "Delivery_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceEntry" ADD CONSTRAINT "FinanceEntry_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "FinanceCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceEntry" ADD CONSTRAINT "FinanceEntry_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceEntry" ADD CONSTRAINT "FinanceEntry_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Supplier" ADD CONSTRAINT "Supplier_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierDelivery" ADD CONSTRAINT "SupplierDelivery_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierDelivery" ADD CONSTRAINT "SupplierDelivery_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierDelivery" ADD CONSTRAINT "SupplierDelivery_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPayment" ADD CONSTRAINT "SupplierPayment_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPayment" ADD CONSTRAINT "SupplierPayment_financeCategoryId_fkey" FOREIGN KEY ("financeCategoryId") REFERENCES "FinanceCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPayment" ADD CONSTRAINT "SupplierPayment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPayment" ADD CONSTRAINT "SupplierPayment_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

