import { describe, expect, it } from 'vitest';
import { toCents } from '../money/money.ts';
import {
  budgetAlertDedupeKey,
  budgetAlertThreshold,
  effectiveLimit,
  limitStatus,
  limitUsage,
  localMonthOf,
  monthlyOverview,
} from './budget.ts';
import type { BudgetCategory } from './budget.ts';

const zone = 'Europe/Bratislava';

const status = (spent: number, limit: number) =>
  limitStatus({ spentCents: toCents(spent), limitCents: toCents(limit) });

describe('limitStatus', () => {
  it.each([
    ['nothing spent', 0, 10_000, 'ok'],
    ['well below 80 %', 5_000, 10_000, 'ok'],
    ['one cent below 80 %', 7_999, 10_000, 'ok'],
    ['exactly 80 %', 8_000, 10_000, 'warning'],
    ['between 80 % and 100 %', 9_500, 10_000, 'warning'],
    ['one cent below 100 %', 9_999, 10_000, 'warning'],
    ['exactly 100 %', 10_000, 10_000, 'over'],
    ['above 100 %', 15_000, 10_000, 'over'],
    ['80 % of an odd limit, rounded down', 7, 9, 'ok'],
    ['80 % of an odd limit, rounded up', 8, 9, 'warning'],
    ['exactly 80 % of a small limit', 4, 5, 'warning'],
    ['one cent of a one-cent limit', 1, 1, 'over'],
    ['any expense with a limit of 0', 1, 0, 'over'],
    ['nothing spent with a limit of 0', 0, 0, 'ok'],
  ])('%s', (_case, spent, limit, expected) => {
    expect(status(spent, limit)).toBe(expected);
  });

  it.each([
    [-1, 100],
    [100, -1],
  ])('rejects a negative amount (%d spent, limit %d)', (spent, limit) => {
    expect(() => status(spent, limit)).toThrow(RangeError);
  });
});

describe('limitUsage', () => {
  it.each([
    [0, 10_000, { remainingCents: 10_000, percentUsed: 0, status: 'ok' }],
    [7_999, 10_000, { remainingCents: 2_001, percentUsed: 79, status: 'ok' }],
    [8_000, 10_000, { remainingCents: 2_000, percentUsed: 80, status: 'warning' }],
    [9_999, 10_000, { remainingCents: 1, percentUsed: 99, status: 'warning' }],
    [10_000, 10_000, { remainingCents: 0, percentUsed: 100, status: 'over' }],
    [12_345, 10_000, { remainingCents: -2_345, percentUsed: 123, status: 'over' }],
    [2, 3, { remainingCents: 1, percentUsed: 66, status: 'ok' }],
    [250, 0, { remainingCents: -250, percentUsed: null, status: 'over' }],
  ])('%d cents spent of %d', (spent, limit, expected) => {
    expect(limitUsage({ spentCents: toCents(spent), limitCents: toCents(limit) })).toEqual({
      limitCents: limit,
      ...expected,
    });
  });
});

describe('effectiveLimit', () => {
  it.each([
    [10_000, 5_000, 5_000],
    [10_000, 0, 0],
    [10_000, null, 10_000],
    [null, 5_000, 5_000],
    [null, null, null],
  ])('default %j with override %j is %j', (defaultLimit, override, expected) => {
    expect(
      effectiveLimit({
        defaultLimitCents: defaultLimit === null ? null : toCents(defaultLimit),
        overrideLimitCents: override === null ? null : toCents(override),
      }),
    ).toBe(expected);
  });
});

describe('monthlyOverview', () => {
  const category = (
    id: string,
    kind: 'expense' | 'income',
    defaultLimit: number | null = null,
    override: number | null = null,
  ): BudgetCategory<string> => ({
    id,
    kind,
    defaultLimitCents: defaultLimit === null ? null : toCents(defaultLimit),
    overrideLimitCents: override === null ? null : toCents(override),
  });
  const transaction = (categoryId: string, amount: number) => ({
    categoryId,
    amountCents: toCents(amount),
  });

  it('sums each category, applies the effective limits and totals the month', () => {
    const overview = monthlyOverview({
      categories: [
        category('food', 'expense', 20_000),
        category('transport', 'expense', 5_000, 2_000),
        category('fun', 'expense'),
        category('health', 'expense', 3_000),
        category('allowance', 'income', 99_999),
        category('job', 'income'),
      ],
      transactions: [
        transaction('food', 12_000),
        transaction('food', 4_000),
        transaction('transport', 2_500),
        transaction('fun', 1_999),
        transaction('allowance', 30_000),
        transaction('job', 15_050),
        transaction('job', 4_950),
      ],
    });
    expect(overview).toEqual({
      expenses: [
        {
          categoryId: 'food',
          spentCents: 16_000,
          limit: { limitCents: 20_000, remainingCents: 4_000, percentUsed: 80, status: 'warning' },
        },
        {
          categoryId: 'transport',
          spentCents: 2_500,
          limit: { limitCents: 2_000, remainingCents: -500, percentUsed: 125, status: 'over' },
        },
        { categoryId: 'fun', spentCents: 1_999, limit: null },
        {
          categoryId: 'health',
          spentCents: 0,
          limit: { limitCents: 3_000, remainingCents: 3_000, percentUsed: 0, status: 'ok' },
        },
      ],
      income: [
        { categoryId: 'allowance', receivedCents: 30_000 },
        { categoryId: 'job', receivedCents: 20_000 },
      ],
      totals: { incomeCents: 50_000, expenseCents: 20_499, balanceCents: 29_501 },
    });
  });

  it('returns zero totals for an empty month', () => {
    expect(
      monthlyOverview({ categories: [category('food', 'expense', 0)], transactions: [] }),
    ).toEqual({
      expenses: [
        {
          categoryId: 'food',
          spentCents: 0,
          limit: { limitCents: 0, remainingCents: 0, percentUsed: null, status: 'ok' },
        },
      ],
      income: [],
      totals: { incomeCents: 0, expenseCents: 0, balanceCents: 0 },
    });
  });

  it('has a negative balance when expenses exceed income', () => {
    const { totals } = monthlyOverview({
      categories: [category('food', 'expense'), category('job', 'income')],
      transactions: [transaction('food', 700), transaction('job', 200)],
    });
    expect(totals).toEqual({ incomeCents: 200, expenseCents: 700, balanceCents: -500 });
  });

  it.each([
    ['a duplicate category', [category('food', 'expense'), category('food', 'income')], []],
    ['a transaction of an unknown category', [category('food', 'expense')], [transaction('x', 1)]],
    ['a zero amount', [category('food', 'expense')], [transaction('food', 0)]],
    ['a negative amount', [category('food', 'expense')], [transaction('food', -100)]],
  ])('rejects %s', (_case, categories, transactions) => {
    expect(() => monthlyOverview({ categories, transactions })).toThrow(RangeError);
  });
});

describe('localMonthOf', () => {
  it.each([
    ['in the middle of a month', '2026-12-11T12:00:00.000Z', '2026-12'],
    [
      'UTC still in the old month, Bratislava in the new one',
      '2026-11-30T23:30:00.000Z',
      '2026-12',
    ],
    ['new year in Bratislava', '2026-12-31T23:00:00.000Z', '2027-01'],
    ['last moment of a summer month', '2026-07-31T21:59:59.999Z', '2026-07'],
    ['first moment of the next month in summer time', '2026-07-31T22:00:00.000Z', '2026-08'],
  ])('%s', (_case, instant, month) => {
    expect(localMonthOf({ instant: new Date(instant), zone })).toBe(month);
  });
});

describe('budgetAlertThreshold', () => {
  const now = new Date('2026-12-11T12:00:00.000Z');

  const alert = ({
    previous,
    spent,
    limit = 10_000,
    transactionDate = '2026-12-05',
    at = now,
  }: {
    previous: number;
    spent: number;
    limit?: number | null;
    transactionDate?: string;
    at?: Date;
  }) =>
    budgetAlertThreshold({
      now: at,
      zone,
      transactionDate,
      previousSpentCents: toCents(previous),
      spentCents: toCents(spent),
      limitCents: limit === null ? null : toCents(limit),
    });

  it.each([
    ['stays below 80 %', 1_000, 7_999, null],
    ['reaches exactly 80 %', 7_999, 8_000, 80],
    ['crosses 80 % from nothing', 0, 9_000, 80],
    ['stays in the warning range', 8_000, 9_999, null],
    ['reaches exactly 100 % from warning', 9_999, 10_000, 100],
    ['jumps from ok straight over the limit', 1_000, 12_000, 100],
    ['stays over the limit', 10_000, 15_000, null],
    ['an edit lowers the spending', 9_000, 7_000, null],
    ['an edit lowers the spending but it stays over', 15_000, 11_000, null],
  ])('%s', (_case, previous, spent, expected) => {
    expect(alert({ previous, spent })).toBe(expected);
  });

  it('alerts twice for two expenses crossing 80 % and 100 %, then no more', () => {
    expect([
      alert({ previous: 0, spent: 8_500 }),
      alert({ previous: 8_500, spent: 10_500 }),
      alert({ previous: 10_500, spent: 11_000 }),
    ]).toEqual([80, 100, null]);
  });

  it('alerts for any expense against a limit of 0', () => {
    expect(alert({ previous: 0, spent: 1, limit: 0 })).toBe(100);
  });

  it('never alerts without a limit', () => {
    expect(alert({ previous: 0, spent: 1_000_000, limit: null })).toBeNull();
  });

  it.each([
    ['last month', '2026-11-30'],
    ['next month', '2027-01-01'],
    ['the same month a year ago', '2025-12-05'],
  ])('never alerts for a transaction in %s', (_case, transactionDate) => {
    expect(alert({ previous: 0, spent: 20_000, transactionDate })).toBeNull();
  });

  it('uses the Bratislava month, not the UTC one', () => {
    // 2026-12-01 00:30 in Bratislava, still November in UTC.
    const at = new Date('2026-11-30T23:30:00.000Z');
    expect(alert({ previous: 0, spent: 20_000, transactionDate: '2026-12-01', at })).toBe(100);
    expect(alert({ previous: 0, spent: 20_000, transactionDate: '2026-11-30', at })).toBeNull();
  });

  it.each(['2026-12', '2026-12-5', '05.12.2026', ''])(
    'rejects the malformed date %j',
    (transactionDate) => {
      expect(() => alert({ previous: 0, spent: 1, transactionDate })).toThrow(RangeError);
    },
  );
});

describe('budgetAlertDedupeKey', () => {
  it.each([
    [80, 'budget:food:2026-12:80'],
    [100, 'budget:food:2026-12:100'],
  ] as const)('threshold %d', (thresholdPercent, key) => {
    expect(budgetAlertDedupeKey({ categoryId: 'food', month: '2026-12', thresholdPercent })).toBe(
      key,
    );
  });
});
