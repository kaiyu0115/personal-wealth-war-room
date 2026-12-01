import { afterEach, describe, expect, it } from "vitest";
import type { MacroIndicator, PortfolioSummary, PositionValuation } from "@/types/portfolio";
import { extractWarRoomSignals, generateWarRoomBrief } from "./gemini";

const originalGeminiKey = process.env.GEMINI_API_KEY;

afterEach(() => {
  if (originalGeminiKey === undefined) {
    delete process.env.GEMINI_API_KEY;
  } else {
    process.env.GEMINI_API_KEY = originalGeminiKey;
  }
});

function buildExtremeStressPortfolio(): { summary: PortfolioSummary; macro: MacroIndicator[] } {
  const positions: PositionValuation[] = [
    {
      // 2330.TW: breakout > 5% above target_price (1380 vs 1250 = +10.4%) & dominant weight -> high HHI
      account_id: "acc-tw",
      account_name: "元大台股",
      symbol: "2330.TW",
      name: "台積電",
      market: "TW",
      currency: "TWD",
      sector_tag: "Semiconductor",
      current_shares: 2000,
      avg_cost_native: 965,
      avg_cost_twd: 965,
      current_price: 1380,
      prev_close: 1320,
      today_change_pct: 4.55,
      market_value_native: 2760000,
      market_value_twd: 2760000,
      cost_basis_native: 1930000,
      cost_basis_twd: 1930000,
      unrealized_pnl_native: 830000,
      unrealized_pnl_native_pct: 43.01,
      unrealized_pnl_twd: 830000,
      unrealized_pnl_twd_pct: 43.01,
      today_pnl_native: 120000,
      today_pnl_twd: 120000,
      realized_pnl_twd: 0,
      total_dividends_native: 9000,
      weight_pct: 61.3,
      target_price: 1250,
      stop_loss_price: 920,
      notes: "先進製程核心",
    },
    {
      // NVDA: stop-loss breached by -9.52% (95 vs stop 105, target 175 also present!)
      account_id: "acc-us",
      account_name: "IBKR 美股",
      symbol: "NVDA",
      name: "NVIDIA",
      market: "US",
      currency: "USD",
      sector_tag: "AI_Hardware",
      current_shares: 200,
      avg_cost_native: 125,
      avg_cost_twd: 4000, // cost FX = 32
      current_price: 95,
      prev_close: 102,
      today_change_pct: -6.86,
      market_value_native: 19000,
      market_value_twd: 617500, // current FX = 32.5
      cost_basis_native: 25000,
      cost_basis_twd: 800000,
      unrealized_pnl_native: -6000,
      unrealized_pnl_native_pct: -24.0,
      unrealized_pnl_twd: -182500,
      unrealized_pnl_twd_pct: -22.81,
      today_pnl_native: -1400,
      today_pnl_twd: -45500,
      realized_pnl_twd: 0,
      total_dividends_native: 0,
      weight_pct: 13.7,
      target_price: 175,
      stop_loss_price: 105,
      notes: "AI 算力核心",
    },
    {
      // TSM: exact stop-loss hit (160 === 160, 0% breach)
      account_id: "acc-us",
      account_name: "IBKR 美股",
      symbol: "TSM",
      name: "TSMC ADR",
      market: "US",
      currency: "USD",
      sector_tag: "Semiconductor",
      current_shares: 80,
      avg_cost_native: 180,
      avg_cost_twd: 5760,
      current_price: 160,
      prev_close: 164,
      today_change_pct: -2.44,
      market_value_native: 12800,
      market_value_twd: 416000,
      cost_basis_native: 14400,
      cost_basis_twd: 460800,
      unrealized_pnl_native: -1600,
      unrealized_pnl_native_pct: -11.11,
      unrealized_pnl_twd: -44800,
      unrealized_pnl_twd_pct: -9.72,
      today_pnl_native: -320,
      today_pnl_twd: -10400,
      realized_pnl_twd: 0,
      total_dividends_native: 0,
      weight_pct: 9.2,
      target_price: 230,
      stop_loss_price: 160,
      notes: "ADR 部位",
    },
    {
      // AAPL: near target within 5% (258 vs target 265 = 2.64% away)
      account_id: "acc-sub",
      account_name: "永豐複委託",
      symbol: "AAPL",
      name: "Apple",
      market: "US",
      currency: "USD",
      sector_tag: "Big_Tech",
      current_shares: 60,
      avg_cost_native: 220,
      avg_cost_twd: 7040,
      current_price: 258,
      prev_close: 255,
      today_change_pct: 1.18,
      market_value_native: 15480,
      market_value_twd: 503100,
      cost_basis_native: 13200,
      cost_basis_twd: 422400,
      unrealized_pnl_native: 2280,
      unrealized_pnl_native_pct: 17.27,
      unrealized_pnl_twd: 80700,
      unrealized_pnl_twd_pct: 19.11,
      today_pnl_native: 180,
      today_pnl_twd: 5850,
      realized_pnl_twd: 0,
      total_dividends_native: 0,
      weight_pct: 11.2,
      target_price: 265,
      stop_loss_price: 195,
      notes: "防禦型科技股",
    },
  ];

  // Low cash: 203,400 TWD (~4.5% of 4.5M total equity)
  const summary: PortfolioSummary = {
    total_equity_twd: 4500000,
    total_stock_value_twd: 4296600,
    total_cash_twd: 203400,
    total_cash_twd_native: 203400,
    total_cash_usd_native: 0,
    total_cost_twd: 3613200,
    unrealized_pnl_twd: 683400,
    unrealized_pnl_pct: 18.91,
    today_pnl_twd: 69950,
    today_pnl_pct: 1.58,
    total_realized_pnl_twd: 12000,
    total_dividends_twd: 9000,
    invested_ratio_pct: 95.5,
    cash_ratio_pct: 4.5,
    usd_twd_rate: 32.5,
    positions,
  };

  const macro: MacroIndicator[] = [
    { symbol: "^TWII", label: "加權指數", price: 24100, change_pct: 1.4, updated_at: "2026-11-19T00:00:00Z" },
    { symbol: "^SOX", label: "費半 SOX", price: 5100, change_pct: -3.2, updated_at: "2026-11-19T00:00:00Z" },
    { symbol: "^TNX", label: "美債 10Y", price: 4.55, change_pct: 1.2, is_yield: true, updated_at: "2026-11-19T00:00:00Z" },
    { symbol: "TWD=X", label: "USD/TWD", price: 32.5, change_pct: 0.4, is_fx: true, updated_at: "2026-11-19T00:00:00Z" },
  ];

  return { summary, macro };
}

describe("Quant-Grounded AI War Room Brief Stress Test", () => {
  it("catches every extreme risk signal (deep stop breach, exact stop hit, >5% target breakout, near target, low cash, high HHI)", async () => {
    delete process.env.GEMINI_API_KEY;
    const { summary, macro } = buildExtremeStressPortfolio();

    const signals = extractWarRoomSignals(summary);

    // 1. Stop-loss breaches: NVDA (-9.52%) AND TSM (0% exact hit)
    const stopSymbols = signals.stopBreaches.map((s) => s.symbol);
    expect(stopSymbols).toContain("NVDA");
    expect(stopSymbols).toContain("TSM");
    expect(signals.stopBreaches.find((s) => s.symbol === "NVDA")?.breach_pct).toBeCloseTo(-9.52, 1);
    expect(signals.stopBreaches.find((s) => s.symbol === "TSM")?.breach_pct).toBe(0);

    // 2. Target breakout > 5%: 2330.TW (+10.4%)
    expect(signals.targetBreakouts.map((t) => t.symbol)).toContain("2330.TW");
    expect(signals.targetBreakouts[0].exceed_pct).toBeCloseTo(10.4, 1);

    // 3. Near target (<=5%): AAPL
    expect(signals.nearTargets.map((t) => t.symbol)).toContain("AAPL");

    // 4. Big movers (>=3%): 2330.TW (+4.55%) & NVDA (-6.86%)
    expect(signals.movers.map((m) => m.symbol)).toEqual(expect.arrayContaining(["2330.TW", "NVDA"]));

    // 5. Low cash (<10%) & High HHI concentration
    expect(signals.lowCashAlert).toBe(true);
    expect(signals.concentration.level).toBe("HIGH");
    expect(signals.concentration.top1_symbol).toBe("2330.TW");

    // 6. Verify rendered local War Room brief explicitly surfaces every signal
    const brief = await generateWarRoomBrief({ summary, macro, headlines: [] });
    expect(brief).toContain("NVDA");
    expect(brief).toContain("TSM");
    expect(brief).toContain("2330.TW");
    expect(brief).toContain("AAPL");
    expect(brief).toContain("停損跌破警戒");
    expect(brief).toContain("目標價突破");
    expect(brief).toContain("流動性警戒");
    expect(brief).toContain("集中度風險");
    expect(brief).toContain("美股損益歸因");
  });
});
