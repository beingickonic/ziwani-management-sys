-- CreateTable
CREATE TABLE "Product" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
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
    "lowStockThresholdUnits" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isCustomerVisible" BOOLEAN NOT NULL DEFAULT false,
    "createdById" INTEGER,
    "updatedById" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Product_eggPackagingUnitId_fkey" FOREIGN KEY ("eggPackagingUnitId") REFERENCES "EggPackagingUnit" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Product_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Product_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ProductAllocationMovement" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "productId" INTEGER NOT NULL,
    "movementType" TEXT NOT NULL,
    "quantityDeltaUnits" INTEGER NOT NULL,
    "balanceBeforeUnits" INTEGER NOT NULL,
    "balanceAfterUnits" INTEGER NOT NULL,
    "movementDate" DATETIME NOT NULL,
    "sourceFlockId" INTEGER,
    "idempotencyKey" TEXT,
    "reversedMovementId" INTEGER,
    "reason" TEXT,
    "notes" TEXT,
    "recordedById" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProductAllocationMovement_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ProductAllocationMovement_sourceFlockId_fkey" FOREIGN KEY ("sourceFlockId") REFERENCES "Flock" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ProductAllocationMovement_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ProductAllocationMovement_reversedMovementId_fkey" FOREIGN KEY ("reversedMovementId") REFERENCES "ProductAllocationMovement" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "EggCollectionAllocation" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "movementId" INTEGER NOT NULL,
    "productId" INTEGER NOT NULL,
    "eggCollectionId" INTEGER NOT NULL,
    "allocatedEggs" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EggCollectionAllocation_movementId_fkey" FOREIGN KEY ("movementId") REFERENCES "ProductAllocationMovement" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "EggCollectionAllocation_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "EggCollectionAllocation_eggCollectionId_fkey" FOREIGN KEY ("eggCollectionId") REFERENCES "EggCollection" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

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
CREATE INDEX "EggCollectionAllocation_eggCollectionId_idx" ON "EggCollectionAllocation"("eggCollectionId");

-- CreateIndex
CREATE INDEX "EggCollectionAllocation_productId_idx" ON "EggCollectionAllocation"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "EggCollectionAllocation_movementId_eggCollectionId_key" ON "EggCollectionAllocation"("movementId", "eggCollectionId");
