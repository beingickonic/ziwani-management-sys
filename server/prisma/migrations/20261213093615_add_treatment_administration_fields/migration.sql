-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_TreatmentAdministration" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "treatmentId" INTEGER NOT NULL,
    "eventType" TEXT NOT NULL,
    "eventDate" DATETIME NOT NULL,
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
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TreatmentAdministration_treatmentId_fkey" FOREIGN KEY ("treatmentId") REFERENCES "Treatment" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "TreatmentAdministration_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "MedicationBatch" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "TreatmentAdministration_stockMovementId_fkey" FOREIGN KEY ("stockMovementId") REFERENCES "MedicationStockMovement" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "TreatmentAdministration_administeredById_fkey" FOREIGN KEY ("administeredById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "TreatmentAdministration_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_TreatmentAdministration" ("batchId", "createdAt", "detail", "eventDate", "eventType", "id", "notes", "quantityIssuedUnits", "recordedById", "stockMovementId", "treatmentId") SELECT "batchId", "createdAt", "detail", "eventDate", "eventType", "id", "notes", "quantityIssuedUnits", "recordedById", "stockMovementId", "treatmentId" FROM "TreatmentAdministration";
DROP TABLE "TreatmentAdministration";
ALTER TABLE "new_TreatmentAdministration" RENAME TO "TreatmentAdministration";
CREATE UNIQUE INDEX "TreatmentAdministration_stockMovementId_key" ON "TreatmentAdministration"("stockMovementId");
CREATE UNIQUE INDEX "TreatmentAdministration_idempotencyKey_key" ON "TreatmentAdministration"("idempotencyKey");
CREATE INDEX "TreatmentAdministration_treatmentId_eventDate_idx" ON "TreatmentAdministration"("treatmentId", "eventDate");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
