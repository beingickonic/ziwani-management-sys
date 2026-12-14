# Phase 3C.4 — Stock-Integrity Remediation Report

**Status:** Remediation complete (awaiting final acceptance & Phase 3C.5 approval)  
**Date:** 2026-12-13  
**Branch:** `main` (baseline commit `8115112`, no commits created)  

---

## 1. Remediated Issues

### Task 1 — PostgreSQL 32-bit Integer Safety
- **Selected Strategy (No `BigInt` required):** Enforced post-conversion bounding in `shared/src/healthUnits.ts` (`MAX_MEDICATION_BASE_UNITS = 10_000_000`) and cumulative balance overflow guards (`MAX_SAFE_STOCK_BALANCE_UNITS = 2_147_483_647`) in `server/src/services/medication.service.ts` (`receiveMedicationStock`, `adjustMedicationStock`, `reverseMedicationMovement`).
- **Behavior:**
  - `toMedicationBaseUnits` validates `baseUnits <= 10_000_000` *after* metric scaling (`10,000 L` = `10,000,000 ML` accepted; `10,000.001 L` and `100,000 L` rejected before any database write).
  - Cumulative batch and medication balances cannot exceed `2,147,483,647` (32-bit signed PostgreSQL `INTEGER` max), avoiding `BigInt` JSON-serialization complexity while guaranteeing PostgreSQL compatibility.

### Task 2 — Inactive Medication Adjustment Guard
- Added `if (!med.isActive) throw badRequest(...)` inside `prisma.$transaction` in `adjustMedicationStock()` (`server/src/services/medication.service.ts`), matching `receiveMedicationStock` and `issueMedicationStock`.
- Updated `MedicationsTab.tsx` to pass `activeMeds` into `AdjustStockModal`.

### Task 3 — Operational Expiry Alert Filtering
- Updated `getMedicationInventorySummary()` (`server/src/services/medication.service.ts`) to filter `medicationBatch.findMany` with `medication: { isActive: true }`.
- Inactive medications' historical batches remain visible in `getMedicationById` / `MedicationBatchesModal`, while operational `expiryAlerts` and `availableBatchesCount` reflect active medications only.

### Task 4 — `MedicationBatchesModal` Error & Retry State
- Added distinct loading (`role="status"`), error (`role="alert"` + `Try again` refetch button), and empty states in `MedicationBatchesModal` (`client/src/features/health/MedicationsTab.tsx`).

### Task 5 — Stock-Integrity Test Coverage
- Added `toMedicationBaseUnits` boundary tests (`10_000 L` accepted; `10_000.001 L` and `100_000 L` rejected) in `shared/src/healthUnits.test.ts`.
- Added `covers remediation integrity cases: overflow, rollback, conflicting expiry, receipt reversal, inactive adjustments, and active-only expiry alerts` in `server/tests/medications.test.ts` covering all 8 requested scenarios.

### Task 6 — Movement History Filters
- Added `Search batch / reason`, `Medication`, `Movement type`, `From date`, and `To date` filters in `MedicationsTab.tsx` wired to `GET /api/poultry-health/medications/movements`, plus an explicit `movementsQuery.isError` alert.

---

## 2. Verification Results

- **Prisma (`cd server; npx prisma validate; npx prisma migrate status`):** Exit code `0` (`7 migrations found`, `Database schema is up to date!`).
- **TypeScript (`npm run typecheck`):** Exit code `0` across `shared`, `server`, and `client`.
- **Production build (`npm run build`):** Exit code `0` (`vite build` succeeded).
- **Automated Tests (`npm test`):** Exit code `0` — **165/165** passed (`shared` `17/17`, `server` `99/99`, `client` `49/49`).
- **Browser E2E & Responsive QA (`npx tsx scratch/phase3c4-verify.mts`):** Exit code `0` — **6/6** checks passed against isolated `scratch/phase3c4-e2e.db` with zero horizontal overflow at `1440`, `1024`, `768`, `390`, and `360` pixels.
- **Database Preservation:** Read-only check confirmed `server/prisma/dev.db` unchanged (`User: 4`, `LoginAttempt: 49`, `AuditLog: 18`, `Notification: 3`, all farm/health tables `0`).

---

## 3. Remaining Non-Blocking Notes

- `MedicationsTab.tsx` movement history uses `pageSize: 50` without pagination buttons in the UI (backend supports `page`/`pageSize` pagination).
- No Git commit created and Phase 3C.5 has not been started.
