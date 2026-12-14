/*
  Warnings:

  - Added the required column `restrictionType` to the `WithdrawalRestriction` table without a default value. This is not possible if the table is not empty.

*/
-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_WithdrawalRestriction" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "flockId" INTEGER NOT NULL,
    "treatmentId" INTEGER,
    "administrationId" INTEGER,
    "medicationId" INTEGER NOT NULL,
    "restrictionType" TEXT NOT NULL,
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
    "clearedAt" DATETIME,
    "clearedById" INTEGER,
    "clearanceReason" TEXT,
    "clearanceEvidenceSource" TEXT,
    "notes" TEXT,
    "recordedById" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "WithdrawalRestriction_flockId_fkey" FOREIGN KEY ("flockId") REFERENCES "Flock" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "WithdrawalRestriction_treatmentId_fkey" FOREIGN KEY ("treatmentId") REFERENCES "Treatment" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "WithdrawalRestriction_administrationId_fkey" FOREIGN KEY ("administrationId") REFERENCES "TreatmentAdministration" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "WithdrawalRestriction_medicationId_fkey" FOREIGN KEY ("medicationId") REFERENCES "Medication" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "WithdrawalRestriction_responsibleUserId_fkey" FOREIGN KEY ("responsibleUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "WithdrawalRestriction_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "WithdrawalRestriction_clearedById_fkey" FOREIGN KEY ("clearedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "WithdrawalRestriction_supersedesRestrictionId_fkey" FOREIGN KEY ("supersedesRestrictionId") REFERENCES "WithdrawalRestriction" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_WithdrawalRestriction" ("amendmentReason", "createdAt", "eggRestrictionEndDate", "eggWithdrawalDays", "flockId", "id", "instructionSource", "lastAdministrationDate", "meatRestrictionEndDate", "meatWithdrawalDays", "medicationId", "notes", "prescribingVet", "recordedById", "responsibleUserId", "startDate", "status", "supersedesRestrictionId", "treatmentId", "updatedAt", "vetInstructions") SELECT "amendmentReason", "createdAt", "eggRestrictionEndDate", "eggWithdrawalDays", "flockId", "id", "instructionSource", "lastAdministrationDate", "meatRestrictionEndDate", "meatWithdrawalDays", "medicationId", "notes", "prescribingVet", "recordedById", "responsibleUserId", "startDate", "status", "supersedesRestrictionId", "treatmentId", "updatedAt", "vetInstructions" FROM "WithdrawalRestriction";
DROP TABLE "WithdrawalRestriction";
ALTER TABLE "new_WithdrawalRestriction" RENAME TO "WithdrawalRestriction";
CREATE UNIQUE INDEX "WithdrawalRestriction_supersedesRestrictionId_key" ON "WithdrawalRestriction"("supersedesRestrictionId");
CREATE INDEX "WithdrawalRestriction_flockId_status_idx" ON "WithdrawalRestriction"("flockId", "status");
CREATE INDEX "WithdrawalRestriction_flockId_restrictionType_status_idx" ON "WithdrawalRestriction"("flockId", "restrictionType", "status");
CREATE INDEX "WithdrawalRestriction_administrationId_idx" ON "WithdrawalRestriction"("administrationId");
CREATE INDEX "WithdrawalRestriction_eggRestrictionEndDate_idx" ON "WithdrawalRestriction"("eggRestrictionEndDate");
CREATE INDEX "WithdrawalRestriction_meatRestrictionEndDate_idx" ON "WithdrawalRestriction"("meatRestrictionEndDate");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
