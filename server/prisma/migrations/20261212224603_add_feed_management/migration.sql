-- CreateTable
CREATE TABLE "FeedType" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "poultryCategory" TEXT,
    "lowStockThresholdGrams" INTEGER,
    "currentStockGrams" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "FeedType_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "FeedStockMovement" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "feedTypeId" INTEGER NOT NULL,
    "movementType" TEXT NOT NULL,
    "quantityDeltaGrams" INTEGER NOT NULL,
    "balanceBeforeGrams" INTEGER NOT NULL,
    "balanceAfterGrams" INTEGER NOT NULL,
    "movementDate" DATETIME NOT NULL,
    "flockId" INTEGER,
    "houseId" INTEGER,
    "referenceNo" TEXT,
    "idempotencyKey" TEXT,
    "sourceRef" TEXT,
    "reason" TEXT,
    "notes" TEXT,
    "reversedMovementId" INTEGER,
    "recordedById" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FeedStockMovement_feedTypeId_fkey" FOREIGN KEY ("feedTypeId") REFERENCES "FeedType" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "FeedStockMovement_flockId_fkey" FOREIGN KEY ("flockId") REFERENCES "Flock" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "FeedStockMovement_houseId_fkey" FOREIGN KEY ("houseId") REFERENCES "House" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "FeedStockMovement_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "FeedStockMovement_reversedMovementId_fkey" FOREIGN KEY ("reversedMovementId") REFERENCES "FeedStockMovement" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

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
