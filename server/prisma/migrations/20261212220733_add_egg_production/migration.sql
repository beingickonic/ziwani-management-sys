-- CreateTable
CREATE TABLE "EggPackagingUnit" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "eggsPerUnit" INTEGER NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "EggPackagingUnit_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "EggCollection" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "collectionDate" DATETIME NOT NULL,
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
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "EggCollection_flockId_fkey" FOREIGN KEY ("flockId") REFERENCES "Flock" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "EggCollection_houseId_fkey" FOREIGN KEY ("houseId") REFERENCES "House" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "EggCollection_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "EggCollection_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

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
