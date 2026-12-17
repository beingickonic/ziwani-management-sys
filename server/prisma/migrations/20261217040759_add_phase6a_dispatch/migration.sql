-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Delivery" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "orderId" INTEGER NOT NULL,
    "deliveryMode" TEXT NOT NULL DEFAULT 'BODA',
    "driverId" INTEGER,
    "assignedById" INTEGER,
    "riderName" TEXT,
    "riderPhone" TEXT,
    "carrierName" TEXT,
    "parcelReference" TEXT,
    "stageName" TEXT,
    "status" TEXT NOT NULL,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "scheduledDate" DATETIME,
    "assignedAt" DATETIME,
    "dispatchedAt" DATETIME,
    "deliveredAt" DATETIME,
    "completedAt" DATETIME,
    "customerConfirmedAt" DATETIME,
    "customerRating" INTEGER,
    "recipientName" TEXT,
    "proofNotes" TEXT,
    "dispatcherNote" TEXT,
    "failureReason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Delivery_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Delivery_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Delivery_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_Delivery" ("assignedById", "createdAt", "deliveredAt", "dispatchedAt", "driverId", "failureReason", "id", "orderId", "proofNotes", "recipientName", "scheduledDate", "status", "updatedAt") SELECT "assignedById", "createdAt", "deliveredAt", "dispatchedAt", "driverId", "failureReason", "id", "orderId", "proofNotes", "recipientName", "scheduledDate", "status", "updatedAt" FROM "Delivery";
DROP TABLE "Delivery";
ALTER TABLE "new_Delivery" RENAME TO "Delivery";
CREATE UNIQUE INDEX "Delivery_orderId_key" ON "Delivery"("orderId");
CREATE INDEX "Delivery_driverId_status_idx" ON "Delivery"("driverId", "status");
CREATE INDEX "Delivery_status_scheduledDate_idx" ON "Delivery"("status", "scheduledDate");
CREATE INDEX "Delivery_deliveryMode_status_idx" ON "Delivery"("deliveryMode", "status");
CREATE TABLE "new_DeliveryZone" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "deliveryMode" TEXT NOT NULL DEFAULT 'BODA',
    "description" TEXT,
    "feeMinor" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_DeliveryZone" ("createdAt", "description", "feeMinor", "id", "isActive", "name", "updatedAt") SELECT "createdAt", "description", "feeMinor", "id", "isActive", "name", "updatedAt" FROM "DeliveryZone";
DROP TABLE "DeliveryZone";
ALTER TABLE "new_DeliveryZone" RENAME TO "DeliveryZone";
CREATE UNIQUE INDEX "DeliveryZone_name_key" ON "DeliveryZone"("name");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
