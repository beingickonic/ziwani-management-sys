-- AlterTable
ALTER TABLE "Medication" ADD COLUMN "storageInstructions" TEXT;
ALTER TABLE "Medication" ADD COLUMN "supplierRef" TEXT;

-- AlterTable
ALTER TABLE "MedicationStockMovement" ADD COLUMN "displayQuantity" TEXT;
ALTER TABLE "MedicationStockMovement" ADD COLUMN "displayUnit" TEXT;

