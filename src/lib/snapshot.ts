import type {
  CashFlow,
  DailySnapshot,
  MacroIndicator,
  PortfolioSummary,
} from "@/types/portfolio";

const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000;

/** YYYY-MM-DD in Asia/Taipei (fixed UTC+8, no DST). */
export function taipeiDateString(now: Date = new Date()): string {
  return new Date(now.getTime() + TAIPEI_OFFSET_MS).toISOString().slice(0, 10);
}

/** 0 = Sunday ... 6 = Saturday, evaluated in Asia/Taipei. */
export function taipeiWeekday(now: Date = new Date()): number {
  return new Date(now.getTime() + TAIPEI_OFFSET_MS).getUTCDay();
}

export function isTaipeiWeekday(now: Date = new Date()): boolean {
  const d = taipeiWeekday(now);
  return d >= 1 && d <= 5;
}

/** Sum of external cash flows (TWD equivalent) recorded on a given date. */
export function sumCashFlowsForDate(flows: CashFlow[], date: string): number {
  return round2(
    flows
      .filter((f) => f.flow_date === date)
      .reduce((acc, f) => acc + (Number(f.amount_twd_equiv) || 0), 0)
  );
}

/**
 * Builds one daily NAV snapshot from the current (all-accounts) valuation.
 * snapshot_date = Asia/Taipei date. net_cash_flow_twd feeds Modified Dietz TWR.
 */
export function buildDailySnapshot(params: {
  summary: PortfolioSummary;
  macro: MacroIndicator[];
  cashFlows: CashFlow[];
  date?: string;
  source: NonNullable<DailySnapshot["source"]>;
  isFinal?: boolean;
}): DailySnapshot {
  const { summary, macro, cashFlows, source } = params;
  const date = params.date ?? taipeiDateString();
  const px = (sym: string) => {
    const v = macro.find((m) => m.symbol === sym)?.price;
    return v && v > 0 ? round2(v) : null;
  };

  const equity = summary.total_equity_twd;
  return {
    snapshot_date: date,
    total_equity_twd: round2(equity),
    total_cost_twd: round2(summary.total_cost_twd),
    cash_twd_equiv: round2(summary.total_cash_twd),
    cash_ratio: equity > 0 ? Math.round((summary.total_cash_twd / equity) * 1e6) / 1e6 : 0,
    usd_twd_rate: Math.round(summary.usd_twd_rate * 1e4) / 1e4,
    net_cash_flow_twd: sumCashFlowsForDate(cashFlows, date),
    twii_close: px("^TWII"),
    sp500_close: px("^GSPC"),
    sox_close: px("^SOX"),
    is_final: Boolean(params.isFinal),
    source,
  };
}

/**
 * Computes the TWD-equivalent delta for an external deposit/withdrawal
 * when a broker account's cash balance is recalibrated.
 */
export function computeCashFlowDelta(params: {
  prevTwd: number;
  prevUsd: number;
  nextTwd: number;
  nextUsd: number;
  usdTwdRate: number;
}): { amount_twd: number; amount_usd: number; amount_twd_equiv: number } {
  const fx = params.usdTwdRate > 0 ? params.usdTwdRate : 32;
  const dTwd = round2(params.nextTwd - params.prevTwd);
  const dUsd = round2(params.nextUsd - params.prevUsd);
  return {
    amount_twd: dTwd,
    amount_usd: dUsd,
    amount_twd_equiv: round2(dTwd + dUsd * fx),
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
