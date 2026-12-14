-- AlterTable
ALTER TABLE "Notification" ADD COLUMN "dedupeKey" TEXT;

-- AlterTable
ALTER TABLE "VaccinationRecord" ADD COLUMN "dosageInstructions" TEXT;
ALTER TABLE "VaccinationRecord" ADD COLUMN "idempotencyKey" TEXT;

-- AlterTable
ALTER TABLE "VaccinationSchedule" ADD COLUMN "scheduleName" TEXT;
ALTER TABLE "VaccinationSchedule" ADD COLUMN "vetInstructions" TEXT;

-- AlterTable
ALTER TABLE "Vaccine" ADD COLUMN "formulation" TEXT;
ALTER TABLE "Vaccine" ADD COLUMN "referenceDoc" TEXT;
ALTER TABLE "Vaccine" ADD COLUMN "storageInstructions" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Notification_userId_dedupeKey_key" ON "Notification"("userId", "dedupeKey");

-- CreateIndex
CREATE UNIQUE INDEX "VaccinationRecord_idempotencyKey_key" ON "VaccinationRecord"("idempotencyKey");

