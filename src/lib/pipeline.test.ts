import { describe, expect, it } from "vitest";
import {
  buildDailySnapshot,
  computeCashFlowDelta,
  isTaipeiWeekday,
  sumCashFlowsForDate,
  taipeiDateString,
  taipeiWeekday,
} from "./snapshot";
import { computeTwrChartSeries } from "./quant";
import type { CashFlow, MacroIndicator, PortfolioSummary } from "@/types/portfolio";

describe("Data Pipeline: Snapshot & Cash Flow Helpers", () => {
  it("computes Taipei date and weekday accurately", () => {
    // 2026-11-20 20:00 UTC -> 2026-11-21 04:00 Taipei (Saturday)
    const utcDate = new Date("2026-11-20T20:00:00Z");
    expect(taipeiDateString(utcDate)).toBe("2026-11-21");
    expect(taipeiWeekday(utcDate)).toBe(6); // Saturday
    expect(isTaipeiWeekday(utcDate)).toBe(false);

    // 2026-11-19 12:00 UTC -> 2026-11-19 20:00 Taipei (Thursday)
    const thu = new Date("2026-11-19T12:00:00Z");
    expect(taipeiDateString(thu)).toBe("2026-11-19");
    expect(taipeiWeekday(thu)).toBe(4); // Thursday
    expect(isTaipeiWeekday(thu)).toBe(true);
  });

  it("calculates cash flow delta correctly across TWD and USD", () => {
    // Adding 50,000 TWD and 1,000 USD at 32.5 FX
    const delta = computeCashFlowDelta({
      prevTwd: 100000,
      prevUsd: 2000,
      nextTwd: 150000,
      nextUsd: 3000,
      usdTwdRate: 32.5,
    });

    expect(delta.amount_twd).toBe(50000);
    expect(delta.amount_usd).toBe(1000);
    expect(delta.amount_twd_equiv).toBe(50000 + 1000 * 32.5); // 82500
  });

  it("sums cash flows for a specific date", () => {
    const flows: CashFlow[] = [
      {
        id: "cf-1",
        account_id: "acc-1",
        flow_date: "2026-11-20",
        amount_twd: 30000,
        amount_usd: 0,
        amount_twd_equiv: 30000,
        fx_rate: 1,
        created_at: new Date().toISOString(),
      },
      {
        id: "cf-2",
        account_id: "acc-2",
        flow_date: "2026-11-20",
        amount_twd: 0,
        amount_usd: 1000,
        amount_twd_equiv: 32500,
        fx_rate: 32.5,
        created_at: new Date().toISOString(),
      },
      {
        id: "cf-3",
        account_id: "acc-1",
        flow_date: "2026-11-21",
        amount_twd: -10000,
        amount_usd: 0,
        amount_twd_equiv: -10000,
        fx_rate: 1,
        created_at: new Date().toISOString(),
      },
    ];

    expect(sumCashFlowsForDate(flows, "2026-11-20")).toBe(62500);
    expect(sumCashFlowsForDate(flows, "2026-11-21")).toBe(-10000);
    expect(sumCashFlowsForDate(flows, "2026-11-22")).toBe(0);
  });

  it("builds a clean DailySnapshot and protects TWR returns against cash flow distortions", () => {
    const dummySummary: PortfolioSummary = {
      total_equity_twd: 1500000,
      total_stock_value_twd: 1200000,
      total_cash_twd: 300000,
      total_cash_twd_native: 300000,
      total_cash_usd_native: 0,
      total_cost_twd: 1200000,
      unrealized_pnl_twd: 300000,
      unrealized_pnl_pct: 25.0,
      today_pnl_twd: 15000,
      today_pnl_pct: 1.01,
      total_realized_pnl_twd: 0,
      total_dividends_twd: 0,
      invested_ratio_pct: 80,
      cash_ratio_pct: 20,
      usd_twd_rate: 32.35,
      positions: [],
    };

    const macro: MacroIndicator[] = [
      {
        symbol: "^TWII",
        label: "加權指數",
        price: 23500.5,
        change_pct: 0.52,
        updated_at: new Date().toISOString(),
      },
      {
        symbol: "^GSPC",
        label: "S&P 500",
        price: 5950.2,
        change_pct: -0.21,
        updated_at: new Date().toISOString(),
      },
      {
        symbol: "^SOX",
        label: "費城半導體",
        price: 5120.8,
        change_pct: 0.89,
        updated_at: new Date().toISOString(),
      },
    ];

    const flows: CashFlow[] = [
      {
        id: "cf-1",
        account_id: "acc-1",
        flow_date: "2026-11-20",
        amount_twd: 200000,
        amount_usd: 0,
        amount_twd_equiv: 200000,
        fx_rate: 1,
        created_at: new Date().toISOString(),
      },
    ];

    const snapshot = buildDailySnapshot({
      summary: dummySummary,
      macro,
      cashFlows: flows,
      date: "2026-11-20",
      source: "LOCAL_APP",
      isFinal: false,
    });

    expect(snapshot.snapshot_date).toBe("2026-11-20");
    expect(snapshot.total_equity_twd).toBe(1500000);
    expect(snapshot.net_cash_flow_twd).toBe(200000);
    expect(snapshot.twii_close).toBe(23500.5);
    expect(snapshot.sp500_close).toBe(5950.2);
    expect(snapshot.sox_close).toBe(5120.8);
    expect(snapshot.is_final).toBe(false);

    // Verify Modified Dietz TWR:
    // If portfolio starts at 1,000,000, gets a 200,000 deposit mid-period, and ends at 1,220,000.
    // Pure investment profit = 1,220,000 - 1,000,000 - 200,000 = 20,000 (+2%).
    // Without cash flow adjustment, return would falsely appear as +22%!
    const twr = computeTwrChartSeries([
      {
        snapshot_date: "2026-11-19",
        total_equity_twd: 1000000,
        total_cost_twd: 900000,
        cash_twd_equiv: 200000,
        cash_ratio: 0.2,
        usd_twd_rate: 32.35,
        net_cash_flow_twd: 0,
        twii_close: null,
        sp500_close: null,
        sox_close: null,
      },
      snapshot, // 2026-11-20: equity 1,500,000, net deposit 200,000
    ]);

    expect(twr.length).toBe(2);
    expect(twr[0].portfolio).toBe(0);
    // Modified Dietz properly handles weighted capital:
    // (1500000 - 1000000 - 200000) / (1000000 + 0.5 * 200000) = 300000 / 1100000 = 27.27%
    expect(twr[1].portfolio).toBe(27.27);
  });
});
