import { describe, expect, it } from "vitest";
import type { DailySnapshot, PortfolioSummary, PositionValuation } from "@/types/portfolio";
import {
  computeConcentrationMetrics,
  computePortfolioFxAttribution,
  computePositionFxAttribution,
  computePositionSize,
  computeRiskMetrics,
  computeStressTest,
  computeTsAdrPremium,
  evaluatePositionAlerts,
} from "./quant";

function makePos(overrides: Partial<PositionValuation>): PositionValuation {
  return {
    account_id: "acc-1",
    account_name: "IBKR",
    symbol: "NVDA",
    name: "NVIDIA",
    market: "US",
    currency: "USD",
    sector_tag: "AI_Hardware",
    current_shares: 100,
    avg_cost_native: 100,
    avg_cost_twd: 3100,
    current_price: 120,
    prev_close: 118,
    today_change_pct: 1.69,
    market_value_native: 12000,
    market_value_twd: 384000,
    cost_basis_native: 10000,
    cost_basis_twd: 310000,
    unrealized_pnl_native: 2000,
    unrealized_pnl_native_pct: 20,
    unrealized_pnl_twd: 74000,
    unrealized_pnl_twd_pct: 23.87,
    today_pnl_native: 200,
    today_pnl_twd: 6400,
    realized_pnl_twd: 0,
    total_dividends_native: 0,
    weight_pct: 50,
    target_price: 150,
    stop_loss_price: 90,
    notes: "",
    ...overrides,
  };
}

function makeSummary(positions: PositionValuation[], overrides?: Partial<PortfolioSummary>): PortfolioSummary {
  const stockVal = positions.reduce((a, p) => a + p.market_value_twd, 0);
  const cashTwd = overrides?.total_cash_twd ?? 100000;
  const totalEq = stockVal + cashTwd;
  return {
    total_equity_twd: totalEq,
    total_stock_value_twd: stockVal,
    total_cash_twd: cashTwd,
    total_cash_twd_native: overrides?.total_cash_twd_native ?? cashTwd,
    total_cash_usd_native: overrides?.total_cash_usd_native ?? 0,
    total_cost_twd: positions.reduce((a, p) => a + p.cost_basis_twd, 0),
    unrealized_pnl_twd: positions.reduce((a, p) => a + p.unrealized_pnl_twd, 0),
    unrealized_pnl_pct: 10,
    today_pnl_twd: positions.reduce((a, p) => a + p.today_pnl_twd, 0),
    today_pnl_pct: 1,
    total_realized_pnl_twd: 0,
    total_dividends_twd: 0,
    invested_ratio_pct: totalEq > 0 ? Number(((stockVal / totalEq) * 100).toFixed(1)) : 0,
    cash_ratio_pct: totalEq > 0 ? Number(((cashTwd / totalEq) * 100).toFixed(1)) : 0,
    usd_twd_rate: 32,
    positions,
    ...overrides,
  };
}

describe("Wall Street Quant Analytics Engine", () => {
  it("decomposes USD position TWD P&L into exact Price + FX + Interaction components", () => {
    // Bought 100 shares @ $100 at FX 31 (cost_twd = 310,000)
    // Now @ $120 at FX 32 (mv_twd = 384,000, total_pnl_twd = 74,000)
    // Pure price PnL = +$2,000 * 31 = +62,000 TWD (+20%)
    // Pure FX PnL = $10,000 * (32 - 31) = +10,000 TWD (+3.23%)
    // Interaction = +$2,000 * (32 - 31) = +2,000 TWD (+0.65%)
    const pos = makePos({});
    const attr = computePositionFxAttribution(pos, 32);

    expect(attr).not.toBeNull();
    expect(attr!.cost_fx).toBe(31);
    expect(attr!.price_pnl_twd).toBe(62000);
    expect(attr!.fx_pnl_twd).toBe(10000);
    expect(attr!.interaction_pnl_twd).toBe(2000);
    expect(attr!.total_pnl_twd).toBe(74000);
    expect(attr!.price_return_pct).toBe(20);
    expect(attr!.fx_return_pct).toBeCloseTo(3.23, 2);

    const portfolioAttr = computePortfolioFxAttribution([pos], 32);
    expect(portfolioAttr.total_usd_positions_pnl_twd).toBe(74000);
  });

  it("computes HHI, Effective N, and aggregates duplicate symbols across accounts", () => {
    // Two accounts holding NVDA (300k + 200k = 500k) and one holding AAPL (500k)
    // Combined weights on stock: 0.5 and 0.5 -> HHI = 0.5, Effective N = 2.0
    const p1 = makePos({ account_id: "acc-1", symbol: "NVDA", market_value_twd: 300000 });
    const p2 = makePos({ account_id: "acc-2", symbol: "NVDA", market_value_twd: 200000 });
    const p3 = makePos({ account_id: "acc-1", symbol: "AAPL", market_value_twd: 500000 });
    const summary = makeSummary([p1, p2, p3], { total_cash_twd: 0 });

    const conc = computeConcentrationMetrics(summary);
    expect(conc.hhi).toBeCloseTo(0.5, 4);
    expect(conc.hhi_points).toBe(5000);
    expect(conc.effective_n).toBeCloseTo(2, 2);
    expect(conc.top1_weight_pct).toBe(50);
    expect(conc.level).toBe("HIGH");
    expect(conc.alerts.length).toBeGreaterThan(0);

    // Empty portfolio edge case
    const emptyConc = computeConcentrationMetrics(makeSummary([], { total_cash_twd: 100000 }));
    expect(emptyConc.hhi).toBe(0);
    expect(emptyConc.level).toBe("DIVERSIFIED");
  });

  it("computes Sharpe, Sortino, Volatility, MDD, and 1-Day 95% VaR from snapshots", () => {
    const snapshots: DailySnapshot[] = [
      { snapshot_date: "2026-11-01", total_equity_twd: 1000000, total_cost_twd: 900000, cash_twd_equiv: 100000, cash_ratio: 0.1, usd_twd_rate: 32, twii_close: 23000, sp500_close: 5900, sox_close: 5100 },
      { snapshot_date: "2026-11-02", total_equity_twd: 1030000, total_cost_twd: 900000, cash_twd_equiv: 100000, cash_ratio: 0.1, usd_twd_rate: 32, twii_close: 23200, sp500_close: 5950, sox_close: 5200 },
      { snapshot_date: "2026-11-03", total_equity_twd: 978500, total_cost_twd: 900000, cash_twd_equiv: 100000, cash_ratio: 0.1, usd_twd_rate: 32, twii_close: 22900, sp500_close: 5850, sox_close: 5000 },
      { snapshot_date: "2026-11-04", total_equity_twd: 1015000, total_cost_twd: 900000, cash_twd_equiv: 100000, cash_ratio: 0.1, usd_twd_rate: 32, twii_close: 23100, sp500_close: 5920, sox_close: 5150 },
      { snapshot_date: "2026-11-05", total_equity_twd: 1040000, total_cost_twd: 900000, cash_twd_equiv: 100000, cash_ratio: 0.1, usd_twd_rate: 32, twii_close: 23400, sp500_close: 5990, sox_close: 5280 },
    ];

    const risk = computeRiskMetrics({
      snapshots,
      currentEquityTwd: 1040000,
      riskFreeRatePct: 4.3,
    });

    expect(risk.insufficient_data).toBe(false);
    // Peak was 1,030,000, trough was 978,500 -> MDD = -5.00%
    expect(risk.max_drawdown_pct).toBeCloseTo(-5.0, 2);
    expect(risk.annualized_volatility_pct).toBeGreaterThan(0);
    expect(risk.sharpe_ratio).not.toBeNull();
    expect(risk.sortino_ratio).not.toBeNull();
    expect(risk.var_95_1d_twd).toBeGreaterThan(0);

    // Insufficient data edge case
    const low = computeRiskMetrics({ snapshots: snapshots.slice(0, 1), currentEquityTwd: 1000000 });
    expect(low.insufficient_data).toBe(true);
    expect(low.sharpe_ratio).toBeNull();
  });

  it("calculates TSM vs 2330.TW ADR premium accurately", () => {
    // 2330.TW = 1000 TWD, FX = 32 -> 5 shares = 5000 TWD = $156.25 USD fair value
    // TSM ADR = $187.50 -> exact +20.00% premium
    const res = computeTsAdrPremium({
      positions: [
        makePos({ symbol: "2330.TW", currency: "TWD", current_price: 1000 }),
        makePos({ symbol: "TSM", currency: "USD", current_price: 187.5 }),
      ],
      usdTwdRate: 32,
    });

    expect(res).not.toBeNull();
    expect(res!.implied_adr_fair_usd).toBe(156.25);
    expect(res!.premium_pct).toBe(20);

    // Missing one side returns null
    expect(computeTsAdrPremium({ positions: [makePos({ symbol: "AAPL" })], usdTwdRate: 32 })).toBeNull();
  });

  it("models multi-factor stress test for market beta, FX rate, and yield shocks", () => {
    const nvda = makePos({
      symbol: "NVDA",
      currency: "USD",
      sector_tag: "AI_Hardware",
      market_value_native: 10000,
      market_value_twd: 320000,
    });
    const summary = makeSummary([nvda], {
      total_cash_twd: 32000,
      total_cash_twd_native: 0,
      total_cash_usd_native: 1000,
      usd_twd_rate: 32,
    });

    // Zero shock -> zero delta
    const baseline = computeStressTest({
      summary,
      marketShockPct: 0,
      targetUsdTwd: 32,
      yieldShockBps: 0,
    });
    expect(baseline.delta_equity_twd).toBe(0);

    // Pure FX drop from 32 -> 30 (-2 TWD per USD on $10,000 stock + $1,000 cash = -22,000 TWD)
    const fxOnly = computeStressTest({
      summary,
      marketShockPct: 0,
      targetUsdTwd: 30,
      yieldShockBps: 0,
    });
    expect(fxOnly.fx_shock_twd).toBe(-22000);
    expect(fxOnly.delta_equity_twd).toBe(-22000);

    // -10% market shock with AI_Hardware beta 1.35 -> -13.5% on 320,000 = -43,200 TWD
    const mktOnly = computeStressTest({
      summary,
      marketShockPct: -10,
      targetUsdTwd: 32,
      yieldShockBps: 0,
    });
    expect(mktOnly.equity_shock_twd).toBe(-43200);
    expect(mktOnly.delta_equity_twd).toBe(-43200);
  });

  it("evaluates stop-loss and target alerts independently without dead code", () => {
    // Both target and stop set, current price far below stop (-10%)
    const breached = evaluatePositionAlerts(
      makePos({ current_price: 90, stop_loss_price: 100, target_price: 150 })
    );
    expect(breached.stopBreached).toBe(true);
    expect(breached.stopBreachPct).toBe(-10);
    expect(breached.targetReached).toBe(false);

    // Exact stop-loss hit (0%)
    const exactStop = evaluatePositionAlerts(
      makePos({ current_price: 100, stop_loss_price: 100, target_price: 150 })
    );
    expect(exactStop.stopBreached).toBe(true);
    expect(exactStop.stopBreachPct).toBe(0);

    // Breakout >5% above target
    const breakout = evaluatePositionAlerts(
      makePos({ current_price: 165, stop_loss_price: 100, target_price: 150 })
    );
    expect(breakout.targetReached).toBe(true);
    expect(breakout.targetExceedPct).toBe(10);
  });

  it("handles zero quote price fallback in ADR premium and reconciles extreme stress shocks", () => {
    // Zero price in quotes should fall back to position price
    const adr = computeTsAdrPremium({
      quotes: {
        "2330.TW": {
          symbol: "2330.TW",
          name: "台積電",
          price: 0,
          prev_close: 0,
          change: 0,
          change_pct: 0,
          currency: "TWD",
          market_state: "CLOSED",
          updated_at: "2026-11-19T00:00:00Z",
        },
      },
      positions: [
        makePos({ symbol: "2330.TW", currency: "TWD", current_price: 1000 }),
        makePos({ symbol: "TSM", currency: "USD", current_price: 187.5 }),
      ],
      usdTwdRate: 32,
    });
    expect(adr).not.toBeNull();
    expect(adr!.premium_pct).toBe(20);

    // Extreme shock clamping combinedPriceFactor to 0: component shocks must reconcile to total delta
    const nvda = makePos({
      symbol: "NVDA",
      currency: "USD",
      sector_tag: "AI_Hardware",
      market_value_native: 10000,
      market_value_twd: 320000,
    });
    const summary = makeSummary([nvda], {
      total_cash_twd: 0,
      total_cash_twd_native: 0,
      total_cash_usd_native: 0,
      usd_twd_rate: 32,
    });
    const extreme = computeStressTest({
      summary,
      marketShockPct: -90,
      targetUsdTwd: 30,
      yieldShockBps: 100,
    });
    expect(extreme.projected_equity_twd).toBe(0);
    expect(extreme.delta_equity_twd).toBe(-320000);
    expect(extreme.equity_shock_twd + extreme.yield_shock_twd + extreme.fx_shock_twd).toBeCloseTo(
      extreme.delta_equity_twd,
      2
    );
  });

  it("uses geometric CAGR so high-volatility choppy losing market yields negative Sharpe", () => {
    const choppy: DailySnapshot[] = [
      3200000, 3380000, 3050000, 3320000, 2980000, 3280000, 3010000, 3190000,
    ].map((eq, i) => ({
      snapshot_date: `2026-10-0${i + 1}`,
      total_equity_twd: eq,
      total_cost_twd: 2500000,
      cash_twd_equiv: 500000,
      cash_ratio: 0.16,
      usd_twd_rate: 32,
      twii_close: 23000,
      sp500_close: 5900,
      sox_close: 5200,
    }));

    const risk = computeRiskMetrics({
      snapshots: choppy,
      currentEquityTwd: 3190000,
      riskFreeRatePct: 4.3,
    });
    expect(risk.annualized_return_pct).toBeLessThan(0);
    expect(risk.sharpe_ratio).not.toBeNull();
    expect(risk.sharpe_ratio!).toBeLessThan(0);
  });

  it("neutralizes external cash inflows via Modified Dietz TWR", () => {
    const withDeposit: DailySnapshot[] = [
      { snapshot_date: "2026-11-01", total_equity_twd: 1000000, total_cost_twd: 1000000, cash_twd_equiv: 0, cash_ratio: 0, usd_twd_rate: 32, net_cash_flow_twd: 0, twii_close: 23000, sp500_close: 5900, sox_close: 5100 },
      { snapshot_date: "2026-11-02", total_equity_twd: 1500000, total_cost_twd: 1500000, cash_twd_equiv: 500000, cash_ratio: 0.33, usd_twd_rate: 32, net_cash_flow_twd: 500000, twii_close: 23000, sp500_close: 5900, sox_close: 5100 },
      { snapshot_date: "2026-11-03", total_equity_twd: 1500000, total_cost_twd: 1500000, cash_twd_equiv: 500000, cash_ratio: 0.33, usd_twd_rate: 32, net_cash_flow_twd: 0, twii_close: 23000, sp500_close: 5900, sox_close: 5100 },
    ];
    const risk = computeRiskMetrics({ snapshots: withDeposit, currentEquityTwd: 1500000 });
    expect(risk.annualized_return_pct).toBe(0);
    expect(risk.annualized_volatility_pct).toBe(0);
  });

  it("computes disciplined Pre-Trade Position Sizer shares, R:R, and cash sufficiency", () => {
    const res = computePositionSize({
      symbol: "2330.TW",
      currency: "TWD",
      entryPrice: 1080,
      stopLossPrice: 1000,
      targetPrice: 1240,
      maxRiskTwd: 40000,
      accountCashNative: 300000,
      usdTwdRate: 32.3,
      currentEquityTwd: 4000000,
    });
    expect(res.valid).toBe(true);
    expect(res.recommended_shares).toBe(500); // 40,000 / 80 = 500 shares
    expect(res.reward_risk_ratio).toBe(2); // (1240-1080)/(1080-1000) = 2.0
    expect(res.required_capital_twd).toBe(540000);
    expect(res.cash_sufficient).toBe(false);
    expect(res.cash_shortfall_native).toBe(240000);
  });
});
