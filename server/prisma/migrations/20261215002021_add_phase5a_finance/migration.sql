-- CreateTable
CREATE TABLE "FinanceCategory" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "FinanceEntry" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "entryDate" DATETIME NOT NULL,
    "type" TEXT NOT NULL,
    "categoryId" INTEGER NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "sourceType" TEXT,
    "sourceId" INTEGER,
    "createdById" INTEGER NOT NULL,
    "voidedAt" DATETIME,
    "voidedById" INTEGER,
    "voidReason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "FinanceEntry_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "FinanceCategory" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "FinanceEntry_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "FinanceEntry_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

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
