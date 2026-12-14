-- CreateTable
CREATE TABLE "House" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "section" TEXT,
    "houseType" TEXT NOT NULL,
    "capacity" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdById" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "House_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Flock" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "reference" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "poultryType" TEXT NOT NULL,
    "breed" TEXT,
    "purpose" TEXT,
    "initialPopulation" INTEGER NOT NULL,
    "currentPopulation" INTEGER NOT NULL,
    "arrivalDate" DATETIME NOT NULL,
    "sourceName" TEXT,
    "houseId" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "closedAt" DATETIME,
    "notes" TEXT,
    "createdById" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Flock_houseId_fkey" FOREIGN KEY ("houseId") REFERENCES "House" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Flock_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "FlockEvent" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "flockId" INTEGER NOT NULL,
    "eventType" TEXT NOT NULL,
    "quantityDelta" INTEGER NOT NULL,
    "populationBefore" INTEGER NOT NULL,
    "populationAfter" INTEGER NOT NULL,
    "fromHouseId" INTEGER,
    "toHouseId" INTEGER,
    "eventDate" DATETIME NOT NULL,
    "reason" TEXT,
    "notes" TEXT,
    "recordedById" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FlockEvent_flockId_fkey" FOREIGN KEY ("flockId") REFERENCES "Flock" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "FlockEvent_fromHouseId_fkey" FOREIGN KEY ("fromHouseId") REFERENCES "House" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "FlockEvent_toHouseId_fkey" FOREIGN KEY ("toHouseId") REFERENCES "House" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "FlockEvent_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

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
