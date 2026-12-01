import { describe, expect, it } from "vitest";
import { computeHoldingFromTransactions, computePortfolioValuation } from "./accounting";
import type { Account, AssetMetadata, QuoteData, Transaction } from "@/types/portfolio";

describe("Moving Weighted Average Cost Engine", () => {
  it("handles BUY -> partial SELL -> BUY -> SPLIT accurately", () => {
    const txs: Transaction[] = [
      {
        id: "1",
        account_id: "acc-us",
        symbol: "NVDA",
        action: "BUY",
        shares: 10,
        price: 100,
        fee: 0,
        fx_rate: 32,
        trade_date: "2026-01-01",
        status: "CONFIRMED",
        source: "MANUAL",
        created_at: "2026-01-01T00:00:00Z",
      },
      {
        id: "2",
        account_id: "acc-us",
        symbol: "NVDA",
        action: "BUY",
        shares: 10,
        price: 140,
        fee: 0,
        fx_rate: 32,
        trade_date: "2026-02-01",
        status: "CONFIRMED",
        source: "MANUAL",
        created_at: "2026-02-01T00:00:00Z",
      },
      {
        // Avg cost is 120; sell 5 at 150 -> realized PnL = 5 * (150 - 120) = 150
        id: "3",
        account_id: "acc-us",
        symbol: "NVDA",
        action: "SELL",
        shares: 5,
        price: 150,
        fee: 0,
        fx_rate: 32,
        trade_date: "2026-03-01",
        status: "CONFIRMED",
        source: "MANUAL",
        created_at: "2026-03-01T00:00:00Z",
      },
      {
        // 2-for-1 split -> 15 * 2 = 30 shares, avg cost 120 / 2 = 60
        id: "4",
        account_id: "acc-us",
        symbol: "NVDA",
        action: "SPLIT",
        shares: 0,
        price: 2,
        fee: 0,
        fx_rate: 32,
        trade_date: "2026-04-01",
        status: "CONFIRMED",
        source: "AUTO_SYNC",
        created_at: "2026-04-01T00:00:00Z",
      },
    ];

    const res = computeHoldingFromTransactions("acc-us", "NVDA", txs);
    expect(res.current_shares).toBe(30);
    expect(res.avg_cost_native).toBe(60);
    expect(res.realized_pnl_native).toBe(150);
    expect(res.realized_pnl_twd).toBe(4800);
  });

  it("handles Quick Reconcile ADJUSTMENT override", () => {
    const txs: Transaction[] = [
      {
        id: "1",
        account_id: "acc-tw",
        symbol: "2330.TW",
        action: "BUY",
        shares: 1000,
        price: 980,
        fee: 1000,
        fx_rate: 1,
        trade_date: "2026-01-01",
        status: "CONFIRMED",
        source: "MANUAL",
        created_at: "2026-01-01T00:00:00Z",
      },
      {
        id: "2",
        account_id: "acc-tw",
        symbol: "2330.TW",
        action: "ADJUSTMENT",
        shares: 1005,
        price: 982.5,
        fee: 0,
        fx_rate: 1,
        trade_date: "2026-02-01",
        status: "CONFIRMED",
        source: "MANUAL",
        created_at: "2026-02-01T00:00:00Z",
      },
    ];

    const res = computeHoldingFromTransactions("acc-tw", "2330.TW", txs);
    expect(res.current_shares).toBe(1005);
    expect(res.avg_cost_native).toBe(982.5);
  });

  it("computes dual-currency P&L (native USD and TWD incl. FX)", () => {
    const accounts: Account[] = [
      {
        id: "acc-ibkr",
        name: "IBKR",
        broker: "IBKR",
        market_scope: "US",
        cash_twd: 0,
        cash_usd: 1000,
        updated_at: "2026-01-01T00:00:00Z",
      },
    ];
    const assets: Record<string, AssetMetadata> = {
      NVDA: {
        symbol: "NVDA",
        name: "NVIDIA",
        market: "US",
        currency: "USD",
        sector_tag: "AI_Hardware",
        target_price: 180,
        stop_loss_price: 100,
        notes: "",
      },
    };
    const holdings = [
      {
        account_id: "acc-ibkr",
        symbol: "NVDA",
        current_shares: 10,
        avg_cost_native: 100,
        avg_cost_twd: 3100, // bought at FX 31
        total_invested_native: 1000,
        total_invested_twd: 31000,
        realized_pnl_native: 0,
        realized_pnl_twd: 0,
        total_dividends_native: 0,
      },
    ];
    const quotes: Record<string, QuoteData> = {
      NVDA: {
        symbol: "NVDA",
        name: "NVIDIA",
        price: 120,
        prev_close: 115,
        change: 5,
        change_pct: 4.35,
        currency: "USD",
        market_state: "REGULAR",
        updated_at: "2026-01-01T00:00:00Z",
      },
    };

    // Current FX = 32 -> MV USD = 1200, MV TWD = 38400
    // Native PnL = +200 USD (+20%)
    // TWD PnL = 38400 - 31000 = +7400 TWD (+23.87%)
    const summary = computePortfolioValuation({
      accounts,
      assets,
      holdings,
      quotes,
      usdTwdRate: 32,
    });

    expect(summary.positions).toHaveLength(1);
    const pos = summary.positions[0];
    expect(pos.unrealized_pnl_native).toBe(200);
    expect(pos.unrealized_pnl_native_pct).toBe(20);
    expect(pos.unrealized_pnl_twd).toBe(7400);
    expect(pos.unrealized_pnl_twd_pct).toBeCloseTo(23.87, 1);
    expect(summary.total_cash_twd).toBe(32000); // 1000 USD * 32
    expect(summary.total_equity_twd).toBe(70400); // 38400 + 32000
  });
});
