# Phase 3B Final Stock Integrity Acceptance Report

Date: 2026-12-13
Branch: `main` (baseline commit `8115112`, uncommitted Phase 2A–3B work preserved)
Database: `server/prisma/dev.db` preserved; backups `scratch/dev.db.pre-3b.bak` and `scratch/dev.db.pre-3b-impl-20261213-0144.bak` intact.

## 1. Inspected Implementation

Inspected files:
- `server/src/services/feed.service.ts`
- `server/src/routes/feed.routes.ts`
- `server/tests/feed.test.ts`
- `server/prisma/schema.prisma`
- `server/prisma/migrations/20261212224603_add_feed_management/migration.sql`
- `shared/src/feedUnits.ts`

No defects were found in `feed.service.ts` or `feed.routes.ts`; no application code changes were required.

### Verified Safeguard Mechanisms
- **Integer-gram storage:** `GRAMS_PER_KG = 1000` (`shared/src/feedUnits.ts`), `FeedType.currentStockGrams` (`Int`), `FeedStockMovement.quantityDeltaGrams` (`Int`).
- **Idempotency:** `FeedStockMovement.idempotencyKey` has a unique constraint (`@unique`). `applyStockMovement` checks `tx.feedStockMovement.findUnique({ where: { idempotencyKey } })` inside `$transaction` and also handles `P2002` unique constraint conflicts by returning `{ movement: existing, deduplicated: true }` (HTTP `200`).
- **Atomic outbound stock deduction:** Outbound movements (`deltaGrams < 0`) execute a conditional atomic update inside the transaction:
  `tx.feedType.updateMany({ where: { id, currentStockGrams: { gte: decrement } }, data: { currentStockGrams: { decrement } } })`, throwing `400` if `count === 0`.
- **SQLite / database lock retry:** `runWithLockRetry` retries `P2034` / `SQLITE_BUSY` / lock errors up to 4 attempts with `20ms * attempt` backoff.
- **Reversal integrity:** `reverseFeedMovement` enforces `reversedMovementId @unique`, rejects reversing a `STOCK_REVERSAL` movement (`400`), supports `allowInactiveFeedType: true` so reversals on deactivated feed types remain possible, and applies atomic negative decrement checks when reversing a positive movement.
- **Ledger reconciliation:** `reconcileFeedBalances` computes `SUM(quantityDeltaGrams)` across all `FeedStockMovement` rows per `FeedType` and compares it against `FeedType.currentStockGrams`, returning `{ ok: false, mismatches }` without silently mutating `currentStockGrams`.

## 2. Focused Stock Integrity Acceptance Results

Added focused acceptance test in `server/tests/feed.test.ts`:
`passes Phase 3B stock integrity acceptance: idempotency, concurrency, and ledger reconciliation`

Verified in `cd server; npx vitest run tests/feed.test.ts` (**5/5 passed**, exit code `0`):

1. **Idempotency across all 5 mutation types:**
   - Tested repeated `idempotencyKey` submissions for:
     - `STOCK_RECEIVED` (`POST /api/feed/receipts`)
     - `FEED_ISSUED` (`POST /api/feed/issues`)
     - Positive `STOCK_ADJUSTMENT` (`POST /api/feed/adjustments`)
     - Negative `STOCK_ADJUSTMENT` (`POST /api/feed/adjustments`)
     - `STOCK_REVERSAL` (`POST /api/feed/movements/:id/reverse`)
   - Confirmed each duplicate request returned HTTP `200` with `deduplicated: true`, identical movement ID, exact total of 5 movement rows, and exact final balance of `90000`g (`90 kg`).

2. **Simultaneous competing issues against limited stock:**
   - Seeded `100 kg` (`100000`g) stock and dispatched two concurrent `70 kg` issue requests: status codes `[201, 400]`, resulting stock `30000`g (`30 kg`).
   - Dispatched four concurrent `15 kg` issue requests against the remaining `30 kg`: status codes `[201, 201, 400, 400]`, resulting stock `0`g (`0 kg`).

3. **Ledger reconciliation and mismatch detection:**
   - Executed `+100 kg` receipt, `-30 kg` issue, `+10 kg` positive adjustment, and reversal of the `+10 kg` adjustment -> `70000`g (`70 kg`).
   - Verified `SUM(quantityDeltaGrams) === 70000` and `reconcileFeedBalances()` returned `{ ok: true, mismatches: [] }`.
   - Deliberately corrupted `currentStockGrams` to `99999` in the database and confirmed `reconcileFeedBalances()` returned `{ ok: false, mismatches: [{ feedTypeId, code: 'RECON-1', cachedGrams: 99999, ledgerGrams: 70000 }] }` without silently repairing `currentStockGrams` (remained `99999`).

4. **RBAC:**
   - Verified `ADMIN` and `MANAGER` can perform feed mutations, `WORKER` is read-only (`GET` allowed, mutations `403`), and `DISPATCHER`, `DRIVER`, and `CUSTOMER` receive `403`.

## 3. Regression & Environment Verification

- **Prisma validation & migration status** (`cd server; npx prisma validate; npx prisma migrate status`): Exit code `0`, schema valid, `4 migrations found in prisma/migrations`, `Database schema is up to date!`.
- **TypeScript check** (`npm run typecheck`): Exit code `0` across `shared`, `server`, and `client`.
- **Production build** (`npm run build`): Exit code `0` (`vite build` succeeded).
- **Test suites:**
  - `shared`: `4/4` files, `14/14` tests passed (`npm test`).
  - `server`: `9/9` files, `87/87` tests passed (`npm test`), including `tests/feed.test.ts` (`5/5` passed).
  - `client`: `11/11` files, `47/47` tests passed (`npm run test -w client -- --testTimeout=15000`, exit code `0`). Note: under the default `5000ms` Vitest timeout during `npm test`, 13 tests across 7 jsdom files timed out due to parallel jsdom startup contention on Windows.
  - **Combined total:** `148/148` tests passing (`14` shared + `87` server + `47` client).

## 4. Known Scope & Limitations

- `FeedType.currentStockGrams` is a cached balance backed by the `FeedStockMovement` ledger; `reconcileFeedBalances()` detects mismatches but intentionally does not auto-repair them so discrepancies are investigated.
- No feed procurement/supplier invoices or financial cost-per-kg valuation exist in Phase 3B; those belong to subsequent procurement/finance phases.
- No Git commit was created and Phase 3C has not been started.
