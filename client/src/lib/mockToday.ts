/**
 * DEMONSTRATION DATA ONLY. None of this is real Ziwani farm information.
 * The shape mirrors the future "today" API response so it can be swapped for a real endpoint.
 * Money is in integer minor units (cents).
 */

export type HouseKind = 'LAYER' | 'BROILER';
export type HouseRecordStatus = 'RECORDED' | 'NOT_RECORDED' | 'NEEDS_ATTENTION';

export interface HouseRow {
  id: string;
  code: string;
  kind: HouseKind;
  birds: number;
  eggsToday: number | null;
  mortalityToday: number;
  feedKgToday: number;
  status: HouseRecordStatus;
}

export type AttentionAction =
  | { type: 'record-eggs'; houseId: string; label: string }
  | { type: 'record-weight'; houseId: string; label: string }
  | { type: 'navigate'; to: string; label: string }
  | { type: 'not-built'; label: string };

export interface AttentionItem {
  id: string;
  tone: 'amber' | 'brick' | 'grey';
  text: string;
  action: AttentionAction;
}

export interface EggDay {
  date: string; // YYYY-MM-DD
  eggs: number;
}

export interface MoneyDay {
  date: string; // YYYY-MM-DD
  incomeMinor: number;
  expensesMinor: number;
}

export interface TodayData {
  date: string; // YYYY-MM-DD
  houses: HouseRow[];
  attention: AttentionItem[];
  eggTrend: EggDay[]; // 14 days ending on `date`
  money: MoneyDay[]; // 7 days ending on `date`
}

function isoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function daysBefore(base: Date, n: number): Date {
  const d = new Date(base);
  d.setDate(d.getDate() - n);
  return d;
}

/** Deterministic wobble so the demo charts look natural but never change between renders. */
function wobble(i: number, spread: number): number {
  return Math.round(Math.sin(i * 1.7) * spread + Math.cos(i * 0.9) * (spread / 2));
}

export function getMockToday(now: Date = new Date()): TodayData {
  const houses: HouseRow[] = [
    { id: 'h1', code: 'LAY-01A', kind: 'LAYER', birds: 1800, eggsToday: 1412, mortalityToday: 1, feedKgToday: 198, status: 'RECORDED' },
    { id: 'h2', code: 'LAY-02B', kind: 'LAYER', birds: 1650, eggsToday: null, mortalityToday: 0, feedKgToday: 0, status: 'NOT_RECORDED' },
    { id: 'h3', code: 'LAY-03C', kind: 'LAYER', birds: 1200, eggsToday: 884, mortalityToday: 2, feedKgToday: 132, status: 'NEEDS_ATTENTION' },
    { id: 'h4', code: 'BRO-11C', kind: 'BROILER', birds: 950, eggsToday: null, mortalityToday: 3, feedKgToday: 121, status: 'NEEDS_ATTENTION' },
  ];

  const attention: AttentionItem[] = [
    { id: 'a1', tone: 'amber', text: 'LAY-02B has no egg count recorded yet today.', action: { type: 'record-eggs', houseId: 'h2', label: 'Record eggs' } },
    { id: 'a2', tone: 'brick', text: 'Newcastle booster is due today for LAY-03C.', action: { type: 'not-built', label: 'Record vaccination' } },
    { id: 'a3', tone: 'amber', text: 'Layers mash is below the reorder level.', action: { type: 'navigate', to: '/feed', label: 'Open feed' } },
    { id: 'a4', tone: 'brick', text: 'BRO-11C weekly weigh-in is due.', action: { type: 'record-weight', houseId: 'h4', label: 'Record weight' } },
    { id: 'a5', tone: 'grey', text: '3 orders are waiting to be processed.', action: { type: 'navigate', to: '/orders', label: 'Open orders' } },
  ];

  const eggTrend: EggDay[] = Array.from({ length: 14 }, (_, i) => {
    const back = 13 - i;
    return { date: isoDate(daysBefore(now, back)), eggs: 2750 + wobble(i, 110) + i * 6 };
  });

  const money: MoneyDay[] = Array.from({ length: 7 }, (_, i) => {
    const back = 6 - i;
    return {
      date: isoDate(daysBefore(now, back)),
      incomeMinor: (38000 + wobble(i + 3, 9000)) * 100,
      expensesMinor: (24000 + wobble(i + 1, 7000)) * 100,
    };
  });

  return { date: isoDate(now), houses, attention, eggTrend, money };
}

/** Totals are always computed from the rows, never typed in. */
export function summarise(data: TodayData) {
  const last = data.money[data.money.length - 1];
  return {
    houseCount: data.houses.length,
    birds: data.houses.reduce((sum, h) => sum + h.birds, 0),
    eggsToday: data.houses.reduce((sum, h) => sum + (h.eggsToday ?? 0), 0),
    mortalityToday: data.houses.reduce((sum, h) => sum + h.mortalityToday, 0),
    feedKgToday: data.houses.reduce((sum, h) => sum + h.feedKgToday, 0),
    incomeTodayMinor: last?.incomeMinor ?? 0,
    expensesTodayMinor: last?.expensesMinor ?? 0,
    attentionCount: data.attention.length,
  };
}
