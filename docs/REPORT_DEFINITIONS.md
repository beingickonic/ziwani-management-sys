# Ziwani Management — Report Definitions

This document mirrors `shared/src/reportDefinitions.ts`, which serves as the authoritative source for both the API responses and the collapsible **"How this is calculated"** panel in `/reports`.

All reports use `Africa/Nairobi` calendar days (inclusive), default to the last 30 days, allow a maximum range of 366 days, clamp future dates to today, switch from daily series (`<= 62` days) to monthly series (`> 62` days), return `null` whenever a rate denominator is zero, exclude voided records, and never include customer phone numbers or M-Pesa transaction codes.

---

## 1. Egg production (`egg-production`)
- **Total eggs:** `normalEggs + smallEggs + crackedEggs + damagedEggs`.
- **Loss %:** `(crackedEggs + damagedEggs) ÷ totalEggs × 100`.
- **Default trays:** Whole units using the active default `EggPackagingUnit` (fallback: 30 eggs/tray).
- **Average daily eggs:** `totalEggs ÷ calendar days in range`.
- **Laying rate %:** Laying-eligible eggs ÷ sum of `liveBirdsAtCollection` on recorded collection days for laying-eligible flocks × 100 (matches `getEggSummary`).
- **Eggs per bird:** Laying-eligible eggs ÷ average daily live birds reconstructed chronologically from flock events across active days.
- **Limitations & what it cannot tell you:** Uses collection-day live bird snapshots; days without a collection are excluded from bird-days. `EggCollection` records are edited in place (no void flag). Does not track feed cost per egg or egg weight distributions.

## 2. Mortality (`mortality`)
- **Total deaths:** Sum of `|quantityDelta|` across `FlockEvent(MORTALITY)` in range.
- **Birds at risk:** Opening live birds (before `from`) + `PLACEMENT` + `ADDITION` + positive `ADJUSTMENT` during `[from, to]`.
- **Mortality rate %:** `totalDeaths ÷ birdsAtRisk × 100`.
- **Health-linked deaths:** Subset of mortality events linked via `HealthObservation.flockEventId` (never double-counted).
- **Limitations & what it cannot tell you:** Historical bird counts are reconstructed chronologically from `FlockEvent.quantityDelta`. Positive administrative adjustments enter `birdsAtRisk` so upward stock corrections do not inflate mortality rates above 100%. `HOUSE_TRANSFER` has zero delta. `CLOSURE` zeroes live birds from that date onward. Cannot determine cause of death when no reason or linked health consultation is recorded.

## 3. Flock performance (`flock-performance`)
- **Opening / closing / average live birds:** Chronological day-by-day replay from `FlockEvent.quantityDelta`. Average live birds averages only active days (`live > 0`).
- **Mortality rate %:** Same as Mortality report.
- **Feed per bird (g/bird/day):** Net feed issued (grams) ÷ active bird-days.
- **Laying metrics (laying-eligible flocks only):** `totalEggs`, `layingRatePct`, `eggsPerBird`, `feedPerEggGrams` (`net feed grams ÷ totalEggs`), `feedPerTrayKg` (`net feed kg ÷ (totalEggs ÷ defaultEggsPerUnit)`). Returned as `null` for meat/broiler flocks.
- **Limitations & what it cannot tell you:** No bird weight records exist; meat/broiler flocks cannot show body weight, average daily gain, or meat FCR. Costs and revenues are not allocated per flock, so per-flock profitability cannot be calculated.

## 4. Sales (`sales`)
- **Booked order value:** Sum of `Order.subtotalMinor` (`= Order.totalMinor`, transport fees excluded) for `CONFIRMED`, `PREPARING`, `READY_FOR_DISPATCH`, `DISPATCHED`, `DELIVERED`, and `COMPLETED` orders dated by `confirmedAt` (fallback `createdAt`).
- **Verified cash received:** Sum of `PaymentTransaction(VERIFIED).amountMinor` dated by `verifiedAt` (fallback `createdAt`), minus `Refund(PROCESSED).amountMinor` linked to payments whose status is still `VERIFIED` (prevents double-deducting a payment that is already `REVERSED`).
- **Average order value:** `bookedOrderValueMinor ÷ confirmedOrdersCount`.
- **Units sold:** Sum of `OrderItem.quantityUnits` across confirmed-or-later orders.
- **Limitations & what it cannot tell you:** Booked order value and cash received are separate because confirmation and payment verification dates can differ, and orders may be partially paid, overpaid, or cancelled after payment. Transport fees (`deliveryFeeMinor`) are paid directly to riders/carriers and are excluded. Cannot calculate per-SKU gross margin or cost of goods sold.

## 5. Income and expenses / P&L (`finance-pnl`)
- **Total income:** Sum of active (non-voided) `INCOME` `FinanceEntry` rows (reuses `getFinanceRangeTotals` from `finance.service.ts`).
- **Total expenses:** Sum of active (non-voided) `EXPENSE` `FinanceEntry` rows.
- **Net profit:** `totalIncomeMinor − totalExpenseMinor`.
- **Profit margin %:** `netProfitMinor ÷ totalIncomeMinor × 100` (`null` if income ≤ 0).
- **Limitations & what it cannot tell you:** Cash/verified-entry basis only (excludes unpaid supplier deliveries and unverified customer orders). Excludes voided entries and transport fees. Does not calculate depreciation, taxes, or inventory valuation changes.

## 6. Supplier payments and balances (`suppliers`)
- **Opening balance:** Active deliveries minus active payments strictly before `from`.
- **Period deliveries / payments:** Active (non-voided) `SupplierDelivery` / `SupplierPayment` amounts within `[from, to]`.
- **Closing balance:** `openingBalance + periodDeliveries − periodPayments` (matches live supplier outstanding balance when `to` is today).
- **Average rating:** Mean `rating` (1–5) across active, rated deliveries up to `to`.
- **Limitations & what it cannot tell you:** Voided records are excluded. Deliveries store descriptions and total amounts only, not line-item prices per kg or bag.

## 7. Feed use (`feed-use`)
- **Net feed issued / received / adjustments (kg):** Sums in range excluding any movement with a `reversedBy` link and excluding `STOCK_REVERSAL` rows.
- **Current stock on hand (kg):** Live sum of `FeedType.currentStockGrams ÷ 1000` today.
- **Feed per bird (g/bird/day):** Net feed issued to flocks (grams) ÷ active bird-days for those flocks.
- **Limitations & what it cannot tell you:** Differs intentionally from `getFeedSummary`, which sums raw `FEED_ISSUED` rows without subtracting reversals. Current stock is today's live balance, not a historical end-of-period balance. Feed unit cost per kg is not stored in the feed ledger.
