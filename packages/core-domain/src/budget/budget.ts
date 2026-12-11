import { toCents } from '../money/money.ts';
import type { Cents } from '../money/money.ts';
import { localDateOf } from '../time/zone.ts';
import type { ZonedInstant } from '../time/zone.ts';

export type LimitStatus = 'ok' | 'warning' | 'over';

/** Percentages of a monthly limit that trigger a `budget_limit` notification. */
export type BudgetThresholdPercent = 80 | 100;

export type LimitUsage = {
  limitCents: Cents;
  /** Negative once the limit is exceeded. */
  remainingCents: Cents;
  /** Whole percent, rounded down; `null` for a limit of 0. */
  percentUsed: number | null;
  status: LimitStatus;
};

export type BudgetCategoryKind = 'expense' | 'income';

export type BudgetCategory<CategoryId extends string> = {
  id: CategoryId;
  kind: BudgetCategoryKind;
  /** `default_monthly_limit_cents`; ignored for income categories. */
  defaultLimitCents: Cents | null;
  /** The month's `budget_limit_override`, if any; ignored for income categories. */
  overrideLimitCents: Cents | null;
};

export type BudgetTransaction<CategoryId extends string> = {
  categoryId: CategoryId;
  amountCents: Cents;
};

export type ExpenseCategorySummary<CategoryId extends string> = {
  categoryId: CategoryId;
  spentCents: Cents;
  /** `null` when the category has no effective limit this month. */
  limit: LimitUsage | null;
};

export type IncomeCategorySummary<CategoryId extends string> = {
  categoryId: CategoryId;
  receivedCents: Cents;
};

export type MonthlyOverview<CategoryId extends string> = {
  expenses: ExpenseCategorySummary<CategoryId>[];
  income: IncomeCategorySummary<CategoryId>[];
  totals: { incomeCents: Cents; expenseCents: Cents; balanceCents: Cents };
};

const localDatePattern = /^\d{4}-\d{2}-\d{2}$/;

const assertNotNegative = (name: string, cents: Cents): void => {
  if (cents < 0) {
    throw new RangeError(`${name} must not be negative: ${String(cents)}`);
  }
};

const sumCents = (amounts: readonly Cents[]): Cents =>
  toCents(amounts.reduce((sum, amount) => sum + amount, 0));

/** Effective monthly limit: the month's override, else the category default, else none. */
export const effectiveLimit = ({
  defaultLimitCents,
  overrideLimitCents,
}: {
  defaultLimitCents: Cents | null;
  overrideLimitCents: Cents | null;
}): Cents | null => overrideLimitCents ?? defaultLimitCents;

/**
 * Status of a month's spending against a limit: `over` from 100 %, `warning` from 80 %,
 * otherwise `ok`. Compared in integer cents, so the thresholds are exact. Nothing spent is
 * always `ok`; with a limit of 0 any expense is `over`.
 *
 * @throws RangeError for a negative amount or limit.
 */
export const limitStatus = ({
  spentCents,
  limitCents,
}: {
  spentCents: Cents;
  limitCents: Cents;
}): LimitStatus => {
  assertNotNegative('Spent amount', spentCents);
  assertNotNegative('Limit', limitCents);
  if (spentCents === 0) {
    return 'ok';
  }
  if (spentCents >= limitCents) {
    return 'over';
  }
  // spent / limit ≥ 80 / 100, without division.
  return spentCents * 5 >= limitCents * 4 ? 'warning' : 'ok';
};

/** @throws RangeError for a negative amount or limit. */
export const limitUsage = ({
  spentCents,
  limitCents,
}: {
  spentCents: Cents;
  limitCents: Cents;
}): LimitUsage => {
  const status = limitStatus({ spentCents, limitCents });
  const scaled = spentCents * 100;
  return {
    limitCents,
    remainingCents: toCents(limitCents - spentCents),
    percentUsed: limitCents === 0 ? null : (scaled - (scaled % limitCents)) / limitCents,
    status,
  };
};

/**
 * Per-category spending and totals for one month. `transactions` must already be limited to
 * that month, and `categories` must contain every category they reference (archived ones
 * included); summaries keep the order of `categories`.
 *
 * @throws RangeError for a duplicate category, a transaction of an unknown category, an amount
 * that is not positive or a negative limit.
 */
export const monthlyOverview = <CategoryId extends string>({
  categories,
  transactions,
}: {
  categories: readonly BudgetCategory<CategoryId>[];
  transactions: readonly BudgetTransaction<CategoryId>[];
}): MonthlyOverview<CategoryId> => {
  const amountsByCategory = new Map<CategoryId, Cents[]>();
  for (const category of categories) {
    if (amountsByCategory.has(category.id)) {
      throw new RangeError(`Duplicate category: ${category.id}`);
    }
    amountsByCategory.set(category.id, []);
  }
  for (const { categoryId, amountCents } of transactions) {
    const amounts = amountsByCategory.get(categoryId);
    if (amounts === undefined) {
      throw new RangeError(`Transaction of an unknown category: ${categoryId}`);
    }
    if (amountCents <= 0) {
      throw new RangeError(`Transaction amount must be positive: ${String(amountCents)}`);
    }
    amounts.push(amountCents);
  }
  const totalOf = (categoryId: CategoryId): Cents =>
    sumCents(amountsByCategory.get(categoryId) ?? []);

  const expenses = categories
    .filter((category) => category.kind === 'expense')
    .map((category): ExpenseCategorySummary<CategoryId> => {
      const spentCents = totalOf(category.id);
      const limitCents = effectiveLimit(category);
      return {
        categoryId: category.id,
        spentCents,
        limit: limitCents === null ? null : limitUsage({ spentCents, limitCents }),
      };
    });
  const income = categories
    .filter((category) => category.kind === 'income')
    .map((category) => ({ categoryId: category.id, receivedCents: totalOf(category.id) }));
  const incomeCents = sumCents(income.map((summary) => summary.receivedCents));
  const expenseCents = sumCents(expenses.map((summary) => summary.spentCents));
  return {
    expenses,
    income,
    totals: { incomeCents, expenseCents, balanceCents: toCents(incomeCents - expenseCents) },
  };
};

/** The calendar month (`YYYY-MM`) of `instant` in `zone`. */
export const localMonthOf = (input: ZonedInstant): string => localDateOf(input).slice(0, 7);

const thresholdByStatus: Record<LimitStatus, BudgetThresholdPercent | null> = {
  ok: null,
  warning: 80,
  over: 100,
};

export type BudgetAlertQuery = {
  now: Date;
  /** IANA zone name, e.g. `Europe/Bratislava`. */
  zone: string;
  /** Local date (`YYYY-MM-DD`) of the expense that was written. */
  transactionDate: string;
  /** The category's spending in the transaction's month before the write. */
  previousSpentCents: Cents;
  /** The category's spending in the transaction's month after the write. */
  spentCents: Cents;
  /** Effective limit of that category and month. */
  limitCents: Cents | null;
};

/**
 * The threshold an expense write crosses into, if any: `100` when spending reaches the limit,
 * `80` when it reaches 80 % but not 100 %, and `null` when the status did not get worse, the
 * category has no limit, or the transaction is not in the current month (past months never
 * alert). A jump from `ok` straight to `over` alerts once, with `100`. Pair the result with
 * `budgetAlertDedupeKey` so each threshold alerts at most once per month.
 *
 * @throws RangeError for a malformed date, an unknown zone, an invalid `now`, or a negative
 * amount or limit.
 */
export const budgetAlertThreshold = (query: BudgetAlertQuery): BudgetThresholdPercent | null => {
  const { now, zone, transactionDate, previousSpentCents, spentCents, limitCents } = query;
  if (!localDatePattern.test(transactionDate)) {
    throw new RangeError(`Invalid local date: ${transactionDate}`);
  }
  if (limitCents === null || transactionDate.slice(0, 7) !== localMonthOf({ instant: now, zone })) {
    return null;
  }
  const reached = thresholdByStatus[limitStatus({ spentCents, limitCents })];
  const reachedBefore =
    thresholdByStatus[limitStatus({ spentCents: previousSpentCents, limitCents })];
  return reached !== null && (reachedBefore === null || reached > reachedBefore) ? reached : null;
};

/** `dedupe_key` of a `budget_limit` notification: `budget:<category>:<YYYY-MM>:<80|100>`. */
export const budgetAlertDedupeKey = ({
  categoryId,
  month,
  thresholdPercent,
}: {
  categoryId: string;
  month: string;
  thresholdPercent: BudgetThresholdPercent;
}): string => `budget:${categoryId}:${month}:${String(thresholdPercent)}`;
