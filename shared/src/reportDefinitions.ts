import type { ReportSlug } from './constants.js';

export interface ReportDefinitionMetric {
  name: string;
  formula: string;
}

export interface ReportDefinitionMeta {
  slug: ReportSlug;
  title: string;
  summary: string;
  metrics: ReportDefinitionMetric[];
  limitations: string[];
  cannotTellYou: string[];
}

export const REPORT_DEFINITIONS: Record<ReportSlug, ReportDefinitionMeta> = {
  'egg-production': {
    slug: 'egg-production',
    title: 'Egg production',
    summary:
      'Total eggs collected by grade, packaging trays, daily or monthly trends, laying rate, and eggs per bird.',
    metrics: [
      {
        name: 'Total eggs',
        formula: 'Normal eggs + small eggs + cracked eggs + damaged eggs.',
      },
      {
        name: 'Loss %',
        formula: '(Cracked eggs + damaged eggs) ÷ total eggs × 100. Returns null when total eggs is zero.',
      },
      {
        name: 'Default trays',
        formula:
          'Whole units using the active default EggPackagingUnit (fallback: 30 eggs per tray) plus remainder eggs.',
      },
      {
        name: 'Average daily eggs',
        formula: 'Total eggs ÷ number of calendar days in the selected range (inclusive).',
      },
      {
        name: 'Laying rate %',
        formula:
          'Laying-eligible eggs ÷ sum of liveBirdsAtCollection on recorded collection days for laying-eligible flocks × 100. Matches the Eggs summary. Returns null when denominator is zero.',
      },
      {
        name: 'Eggs per bird',
        formula:
          'Laying-eligible eggs ÷ average daily live birds reconstructed chronologically from flock events across active days. Returns null when denominator is zero.',
      },
    ],
    limitations: [
      'Laying rate uses the live bird count recorded on each egg collection day; days without a collection are not included in bird-days.',
      'EggCollection records have no void flag (corrections are edited in place).',
      'Non-laying flocks (e.g. BROILER or MEAT purpose) are excluded from the laying-rate denominator.',
    ],
    cannotTellYou: [
      'Feed cost per egg or egg gross margin (feed unit prices are not stored on feed movements).',
      'Egg weight distribution (collections record counts by grade only).',
    ],
  },
  mortality: {
    slug: 'mortality',
    title: 'Mortality',
    summary:
      'Deaths recorded through flock mortality events, birds at risk, mortality rate, and linked health diagnoses.',
    metrics: [
      {
        name: 'Total deaths',
        formula: 'Sum of absolute quantityDelta across FlockEvent records with eventType = MORTALITY in range.',
      },
      {
        name: 'Birds at risk',
        formula:
          'Opening live birds (before start date) + placements + additions + positive administrative adjustments during the period.',
      },
      {
        name: 'Mortality rate %',
        formula: 'Total deaths ÷ birds at risk × 100. Returns null when birds at risk is zero.',
      },
      {
        name: 'Health-linked deaths',
        formula:
          'Subset of mortality events linked via HealthObservation.flockEventId. Counted once only (never double-counted).',
      },
    ],
    limitations: [
      'Historical daily bird counts are reconstructed chronologically from FlockEvent.quantityDelta (placements, additions, mortality, adjustments, and closures). Backdated or unrecorded count changes affect past figures.',
      'Positive administrative ADJUSTMENT events are included in birds at risk so upward stock-take corrections do not artificially inflate mortality rates above 100%.',
      'HOUSE_TRANSFER events have zero population delta and do not count as deaths or new placements.',
      'CLOSURE zeroes live birds from the closure date onward.',
    ],
    cannotTellYou: [
      'Cause of death for mortality events without a recorded reason or linked health consultation.',
      'Post-mortem lab results or mortality outside recorded events.',
    ],
  },
  'flock-performance': {
    slug: 'flock-performance',
    title: 'Flock performance',
    summary:
      'Combined flock view bringing together live bird population, mortality, net feed issued, health incidents, and laying output.',
    metrics: [
      {
        name: 'Opening / closing / average live birds',
        formula:
          'Reconstructed chronologically day by day from FlockEvent.quantityDelta. Average live birds averages only days where live birds > 0.',
      },
      {
        name: 'Mortality rate %',
        formula: 'Deaths ÷ (opening live birds + placements + additions + positive adjustments) × 100.',
      },
      {
        name: 'Feed per bird (g/bird/day)',
        formula: 'Net feed issued (grams) ÷ active bird-days in the period. Returns null when active bird-days is zero.',
      },
      {
        name: 'Laying rate % & eggs per bird',
        formula:
          'Computed only for laying-eligible flocks (EGG_PRODUCTION / DUAL_PURPOSE, or LAYER / KIENYEJI without MEAT purpose). Returned as null for meat/broiler flocks.',
      },
      {
        name: 'Feed per egg (g) & feed per tray (kg)',
        formula:
          'For laying-eligible flocks with eggs > 0: net feed grams ÷ total eggs, and net feed kg ÷ (total eggs ÷ defaultEggsPerUnit). Null otherwise.',
      },
    ],
    limitations: [
      'Historical daily bird counts are reconstructed from recorded flock events. Backdated or unrecorded count changes affect past figures.',
      'Reversed feed movements (and their STOCK_REVERSAL rows) are excluded from net feed issued.',
      'Weight records do not exist in the system; broiler/meat flocks show population, mortality, feed, and health incidents only.',
    ],
    cannotTellYou: [
      'Bird body weight, average daily weight gain, or meat Feed Conversion Ratio (FCR).',
      'Profitability per flock (costs and revenues are not allocated to individual flocks).',
    ],
  },
  sales: {
    slug: 'sales',
    title: 'Sales',
    summary:
      'Confirmed order value and verified cash received, broken down by product, fulfilment method, and payment method.',
    metrics: [
      {
        name: 'Booked order value',
        formula:
          'Sum of Order.subtotalMinor (= Order.totalMinor, transport fees excluded) for orders in CONFIRMED, PREPARING, READY_FOR_DISPATCH, DISPATCHED, DELIVERED, or COMPLETED dated by confirmedAt (fallback createdAt).',
      },
      {
        name: 'Verified cash received',
        formula:
          'Sum of VERIFIED PaymentTransaction.amountMinor dated by verifiedAt (fallback createdAt), minus PROCESSED Refunds linked to payments whose status is still VERIFIED (a payment that is already REVERSED is not deducted a second time).',
      },
      {
        name: 'Average order value',
        formula: 'Booked order value ÷ confirmed orders count. Returns null when order count is zero.',
      },
      {
        name: 'Units sold',
        formula: 'Sum of OrderItem.quantityUnits across confirmed-or-later orders in range.',
      },
    ],
    limitations: [
      'Booked order value and verified cash received are intentionally separate because confirmation date and payment verification date can fall in different periods, and orders can be partially paid, overpaid, or cancelled after payment.',
      'Transport fees (Order.deliveryFeeMinor) are excluded because customers pay riders/carriers directly and transport is not farm revenue.',
      'Customer phone numbers and M-Pesa transaction codes (externalRef) are never included in reports or CSV exports.',
    ],
    cannotTellYou: [
      'Gross margin or profit per product (per-SKU cost of goods sold is not tracked).',
      'Cash collected by riders/carriers for transport.',
    ],
  },
  'finance-pnl': {
    slug: 'finance-pnl',
    title: 'Income and expenses (P&L)',
    summary:
      'Farm income, expenses, net profit, profit margin, and category breakdown reusing the Finance summary calculation.',
    metrics: [
      {
        name: 'Total income',
        formula: 'Sum of active (non-voided) INCOME FinanceEntry amounts in the Africa/Nairobi date range.',
      },
      {
        name: 'Total expenses',
        formula: 'Sum of active (non-voided) EXPENSE FinanceEntry amounts in the Africa/Nairobi date range.',
      },
      {
        name: 'Net profit',
        formula: 'Total income − total expenses.',
      },
      {
        name: 'Profit margin %',
        formula: 'Net profit ÷ total income × 100. Returns null when total income is zero or negative.',
      },
    ],
    limitations: [
      'Reuses the exact Finance range aggregation (getFinanceRangeTotals) so totals always match the Finance screen.',
      'Voided finance entries are excluded.',
      'Transport fees paid directly to riders/carriers never enter Finance.',
    ],
    cannotTellYou: [
      'Accrual-based profit including unpaid supplier deliveries or unverified customer orders (Finance records cash/verified entries only).',
      'Depreciation, taxes, or inventory valuation changes.',
    ],
  },
  suppliers: {
    slug: 'suppliers',
    title: 'Supplier payments and balances',
    summary:
      'Opening balances, active deliveries, active payments, closing balances, and average ratings per supplier.',
    metrics: [
      {
        name: 'Opening balance',
        formula: 'Sum of active deliveries minus sum of active payments strictly before the start date (Africa/Nairobi).',
      },
      {
        name: 'Period deliveries',
        formula: 'Sum of active (non-voided) SupplierDelivery amounts within the date range.',
      },
      {
        name: 'Period payments',
        formula: 'Sum of active (non-voided) SupplierPayment amounts within the date range.',
      },
      {
        name: 'Closing balance',
        formula:
          'Opening balance + period deliveries − period payments. Matches the live supplier outstanding balance when the end date is today.',
      },
      {
        name: 'Average rating',
        formula: 'Mean of rating (1 to 5) across active, rated deliveries up to the end date. Returns null when no rated deliveries exist.',
      },
    ],
    limitations: [
      'Voided deliveries and voided payments are excluded from all totals and balances.',
      'Balances are computed on the server in minor units with 64-bit-safe JS Number summation.',
    ],
    cannotTellYou: [
      'Line-item prices per kilogram or bag (deliveries store description and total amount only).',
      'Future scheduled payments or purchase orders.',
    ],
  },
  'feed-use': {
    slug: 'feed-use',
    title: 'Feed use',
    summary:
      'Net feed received, issued, and adjusted (in kg), current stock on hand, low-stock feed types, and feed per bird.',
    metrics: [
      {
        name: 'Net feed issued (kg)',
        formula:
          'Sum of |quantityDeltaGrams| ÷ 1000 for FEED_ISSUED movements in range that have not been reversed (excluding STOCK_REVERSAL rows).',
      },
      {
        name: 'Net feed received (kg)',
        formula:
          'Sum of quantityDeltaGrams ÷ 1000 for STOCK_RECEIVED movements in range that have not been reversed.',
      },
      {
        name: 'Net adjustments (kg)',
        formula:
          'Sum of quantityDeltaGrams ÷ 1000 for STOCK_ADJUSTMENT movements in range that have not been reversed.',
      },
      {
        name: 'Current stock on hand (kg)',
        formula: 'Sum of FeedType.currentStockGrams ÷ 1000 across all feed types (live balance today, not historical).',
      },
      {
        name: 'Feed per bird (g/bird/day)',
        formula:
          'Net feed issued (grams) to flocks ÷ sum of active bird-days across those flocks in the period. Null when denominator is zero.',
      },
    ],
    limitations: [
      'Reversed movements and their corresponding STOCK_REVERSAL entries are excluded from totals. Note: the existing Feed summary screen (getFeedSummary) currently sums raw FEED_ISSUED rows without subtracting reversals, so totals can differ when reversals exist.',
      'Current stock on hand reflects live balances today, not end-of-period stock for past dates.',
      'Historical daily bird counts are reconstructed chronologically from recorded flock events.',
    ],
    cannotTellYou: [
      'Feed cost per kilogram or total feed monetary cost in this report (feed ledger tracks grams only).',
      'Meat bird weight gain per kilogram of feed.',
    ],
  },
};
