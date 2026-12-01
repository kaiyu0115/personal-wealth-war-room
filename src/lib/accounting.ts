import type {
  Account,
  AssetMetadata,
  HoldingSummary,
  PortfolioSummary,
  PositionValuation,
  QuoteData,
  Transaction,
} from "@/types/portfolio";

/**
 * Deterministic Moving Weighted Average Cost engine for a single (account_id, symbol) pair.
 * Only CONFIRMED transactions are included.
 *
 * Conventions:
 * - BUY: shares > 0, cost basis increases by (shares * price + fee) in native currency,
 *        and by (shares * price + fee) * fx_rate in TWD.
 * - SELL: shares > 0 (or negative, normalized via Math.abs), realizes P&L against current avg_cost,
 *         keeps avg_cost unchanged for remaining shares.
 * - SPLIT: price holds the split ratio (e.g. 10 for 10-for-1 split) OR shares holds new delta.
 *          If price > 0, multiplies current_shares by price and divides avg_cost by price.
 * - DIVIDEND: records cash dividend income (shares * price - fee, or price if shares == 0).
 * - ADJUSTMENT: Quick Reconcile override — sets current_shares = shares and avg_cost_native = price
 *               (with fx_rate for avg_cost_twd if provided).
 */
export function computeHoldingFromTransactions(
  accountId: string,
  symbol: string,
  transactions: Transaction[]
): HoldingSummary {
  const confirmed = transactions
    .filter((tx) => tx.status === "CONFIRMED" && tx.account_id === accountId && tx.symbol === symbol)
    .sort((a, b) => {
      if (a.trade_date !== b.trade_date) return a.trade_date.localeCompare(b.trade_date);
      return a.created_at.localeCompare(b.created_at);
    });

  let shares = 0;
  let totalCostNative = 0;
  let totalCostTwd = 0;
  let realizedPnlNative = 0;
  let realizedPnlTwd = 0;
  let totalDividendsNative = 0;

  for (const tx of confirmed) {
    const fx = tx.fx_rate > 0 ? tx.fx_rate : 1;
    const fee = Math.max(0, tx.fee || 0);

    switch (tx.action) {
      case "BUY": {
        const qty = Math.abs(tx.shares);
        if (qty <= 0) break;
        const costNative = qty * tx.price + fee;
        const costTwd = costNative * fx;
        shares += qty;
        totalCostNative += costNative;
        totalCostTwd += costTwd;
        break;
      }

      case "SELL": {
        const qty = Math.abs(tx.shares);
        if (qty <= 0 || shares <= 0) break;
        const sellQty = Math.min(qty, shares);
        const avgNative = shares > 0 ? totalCostNative / shares : 0;
        const avgTwd = shares > 0 ? totalCostTwd / shares : 0;

        const proceedsNative = sellQty * tx.price - fee;
        const proceedsTwd = proceedsNative * fx;

        const basisSoldNative = sellQty * avgNative;
        const basisSoldTwd = sellQty * avgTwd;

        realizedPnlNative += proceedsNative - basisSoldNative;
        realizedPnlTwd += proceedsTwd - basisSoldTwd;

        shares -= sellQty;
        if (shares <= 1e-8) {
          shares = 0;
          totalCostNative = 0;
          totalCostTwd = 0;
        } else {
          totalCostNative = Math.max(0, totalCostNative - basisSoldNative);
          totalCostTwd = Math.max(0, totalCostTwd - basisSoldTwd);
        }
        break;
      }

      case "SPLIT": {
        // Convention: price = split ratio (e.g., 10 for 10-for-1 split)
        const ratio = tx.price > 0 ? tx.price : 1;
        if (ratio > 0 && shares > 0) {
          shares = shares * ratio;
          // Total cost basis stays identical; avg cost automatically divides by ratio
        }
        break;
      }

      case "DIVIDEND": {
        const gross = tx.shares > 0 ? tx.shares * tx.price : tx.price;
        totalDividendsNative += Math.max(0, gross - fee);
        break;
      }

      case "ADJUSTMENT": {
        // Quick Reconcile: directly calibrate exact broker shares & avg_cost
        const targetShares = Math.max(0, tx.shares);
        const targetAvgNative = Math.max(0, tx.price);
        shares = targetShares;
        totalCostNative = targetShares * targetAvgNative;
        totalCostTwd = totalCostNative * fx;
        break;
      }
    }
  }

  const avgCostNative = shares > 0 ? totalCostNative / shares : 0;
  const avgCostTwd = shares > 0 ? totalCostTwd / shares : 0;

  return {
    account_id: accountId,
    symbol,
    current_shares: round6(shares),
    avg_cost_native: round4(avgCostNative),
    avg_cost_twd: round4(avgCostTwd),
    total_invested_native: round2(totalCostNative),
    total_invested_twd: round2(totalCostTwd),
    realized_pnl_native: round2(realizedPnlNative),
    realized_pnl_twd: round2(realizedPnlTwd),
    total_dividends_native: round2(totalDividendsNative),
  };
}

/**
 * Computes holdings across all accounts from the transaction ledger.
 * By default returns only active holdings (current_shares > 0); pass includeClosed=true to include closed positions for realized P&L / dividend totals.
 */
export function computeAllHoldings(
  transactions: Transaction[],
  options?: { includeClosed?: boolean }
): HoldingSummary[] {
  const keys = new Set<string>();
  for (const tx of transactions) {
    if (tx.status === "CONFIRMED") {
      keys.add(`${tx.account_id}::${tx.symbol}`);
    }
  }

  const results: HoldingSummary[] = [];
  for (const key of keys) {
    const [accountId, symbol] = key.split("::");
    const holding = computeHoldingFromTransactions(accountId, symbol, transactions);
    if (options?.includeClosed || holding.current_shares > 0) {
      results.push(holding);
    }
  }
  return results;
}

/**
 * Evaluates full dual-currency portfolio valuation (TWD + native USD/TWD).
 */
export function computePortfolioValuation(params: {
  accounts: Account[];
  assets: Record<string, AssetMetadata>;
  holdings: HoldingSummary[];
  quotes: Record<string, QuoteData>;
  usdTwdRate: number;
  filterAccountId?: string;
  quotesCached?: boolean;
}): PortfolioSummary {
  const { accounts, assets, holdings, quotes, usdTwdRate, filterAccountId, quotesCached } = params;
  const fxRate = usdTwdRate > 0 ? usdTwdRate : 32.0;

  const accountMap = new Map<string, Account>();
  for (const acc of accounts) {
    accountMap.set(acc.id, acc);
  }

  const filteredAccounts = filterAccountId
    ? accounts.filter((a) => a.id === filterAccountId)
    : accounts;

  const filteredHoldings = filterAccountId
    ? holdings.filter((h) => h.account_id === filterAccountId)
    : holdings;

  // Cash totals (Option A: independent cash balances per account)
  let totalCashTwdNative = 0;
  let totalCashUsdNative = 0;
  for (const acc of filteredAccounts) {
    totalCashTwdNative += acc.cash_twd || 0;
    totalCashUsdNative += acc.cash_usd || 0;
  }
  const totalCashTwd = totalCashTwdNative + totalCashUsdNative * fxRate;

  // Position valuations
  let totalStockValueTwd = 0;
  let totalCostTwd = 0;
  let totalTodayPnlTwd = 0;
  let totalPrevStockValueTwd = 0;
  let totalRealizedPnlTwd = 0;
  let totalDividendsTwd = 0;

  const rawPositions: Omit<PositionValuation, "weight_pct">[] = [];

  for (const h of filteredHoldings) {
    const meta = assets[h.symbol] ?? {
      symbol: h.symbol,
      name: h.symbol,
      market: h.symbol.endsWith(".TW") || h.symbol.endsWith(".TWO") ? "TW" : "US",
      currency: h.symbol.endsWith(".TW") || h.symbol.endsWith(".TWO") ? "TWD" : "USD",
      sector_tag: "Uncategorized",
      target_price: null,
      stop_loss_price: null,
      notes: "",
    };

    const isUsd = meta.currency === "USD";
    const multiplier = isUsd ? fxRate : 1;

    totalRealizedPnlTwd += h.realized_pnl_twd || 0;
    totalDividendsTwd += (h.total_dividends_native || 0) * multiplier;

    if (h.current_shares <= 0) continue;

    const quote = quotes[h.symbol];
    const hasValidQuote = Boolean(quote && quote.price > 0);
    const quoteStatus: PositionValuation["quote_status"] = !hasValidQuote
      ? "MISSING"
      : quote.market_state === "OFFLINE_FALLBACK"
        ? "OFFLINE_FALLBACK"
        : quotesCached
          ? "CACHED"
          : "LIVE";

    const currentPrice = hasValidQuote ? quote.price : h.avg_cost_native;
    const prevClose = quote?.prev_close && quote.prev_close > 0 ? quote.prev_close : currentPrice;
    const todayChangePct =
      hasValidQuote && quote.change_pct !== undefined
        ? quote.change_pct
        : prevClose > 0
          ? ((currentPrice - prevClose) / prevClose) * 100
          : 0;

    const marketValueNative = h.current_shares * currentPrice;
    const marketValueTwd = marketValueNative * multiplier;
    const prevValueTwd = h.current_shares * prevClose * multiplier;

    const costBasisNative = h.total_invested_native;
    const costBasisTwd = h.total_invested_twd;

    const unrealizedPnlNative = marketValueNative - costBasisNative;
    const unrealizedPnlNativePct =
      costBasisNative > 0 ? (unrealizedPnlNative / costBasisNative) * 100 : 0;

    const unrealizedPnlTwd = marketValueTwd - costBasisTwd;
    const unrealizedPnlTwdPct = costBasisTwd > 0 ? (unrealizedPnlTwd / costBasisTwd) * 100 : 0;

    const todayPnlNative = h.current_shares * (currentPrice - prevClose);
    const todayPnlTwd = todayPnlNative * multiplier;

    totalStockValueTwd += marketValueTwd;
    totalPrevStockValueTwd += prevValueTwd;
    totalCostTwd += costBasisTwd;
    totalTodayPnlTwd += todayPnlTwd;

    const acc = accountMap.get(h.account_id);

    rawPositions.push({
      account_id: h.account_id,
      account_name: acc?.name ?? "未分類帳戶",
      symbol: h.symbol,
      name: meta.name,
      market: meta.market,
      currency: meta.currency,
      sector_tag: meta.sector_tag,
      current_shares: h.current_shares,
      avg_cost_native: h.avg_cost_native,
      avg_cost_twd: h.avg_cost_twd,
      current_price: currentPrice,
      prev_close: prevClose,
      today_change_pct: round2(todayChangePct),
      quote_status: quoteStatus,
      ext_price:
        quote?.ext_session === "PRE"
          ? quote.pre_market_price ?? null
          : quote?.ext_session === "POST"
            ? quote.post_market_price ?? null
            : null,
      ext_change_pct: quote?.ext_change_pct ?? null,
      ext_session: quote?.ext_session ?? null,
      market_value_native: round2(marketValueNative),
      market_value_twd: round2(marketValueTwd),
      cost_basis_native: round2(costBasisNative),
      cost_basis_twd: round2(costBasisTwd),
      unrealized_pnl_native: round2(unrealizedPnlNative),
      unrealized_pnl_native_pct: round2(unrealizedPnlNativePct),
      unrealized_pnl_twd: round2(unrealizedPnlTwd),
      unrealized_pnl_twd_pct: round2(unrealizedPnlTwdPct),
      today_pnl_native: round2(todayPnlNative),
      today_pnl_twd: round2(todayPnlTwd),
      realized_pnl_twd: h.realized_pnl_twd,
      total_dividends_native: h.total_dividends_native,
      target_price: meta.target_price,
      stop_loss_price: meta.stop_loss_price,
      notes: meta.notes,
    });
  }

  const totalEquityTwd = totalStockValueTwd + totalCashTwd;
  const unrealizedPnlTwd = totalStockValueTwd - totalCostTwd;
  const unrealizedPnlPct = totalCostTwd > 0 ? (unrealizedPnlTwd / totalCostTwd) * 100 : 0;
  const prevTotalEquityTwd = totalPrevStockValueTwd + totalCashTwd;
  const todayPnlPct = prevTotalEquityTwd > 0 ? (totalTodayPnlTwd / prevTotalEquityTwd) * 100 : 0;

  const investedRatioPct = totalEquityTwd > 0 ? (totalStockValueTwd / totalEquityTwd) * 100 : 0;
  const cashRatioPct = totalEquityTwd > 0 ? (totalCashTwd / totalEquityTwd) * 100 : 0;

  const positions: PositionValuation[] = rawPositions
    .map((p) => ({
      ...p,
      weight_pct: totalEquityTwd > 0 ? round2((p.market_value_twd / totalEquityTwd) * 100) : 0,
    }))
    .sort((a, b) => b.market_value_twd - a.market_value_twd);

  return {
    total_equity_twd: round2(totalEquityTwd),
    total_stock_value_twd: round2(totalStockValueTwd),
    total_cash_twd: round2(totalCashTwd),
    total_cash_twd_native: round2(totalCashTwdNative),
    total_cash_usd_native: round2(totalCashUsdNative),
    total_cost_twd: round2(totalCostTwd),
    unrealized_pnl_twd: round2(unrealizedPnlTwd),
    unrealized_pnl_pct: round2(unrealizedPnlPct),
    today_pnl_twd: round2(totalTodayPnlTwd),
    today_pnl_pct: round2(todayPnlPct),
    total_realized_pnl_twd: round2(totalRealizedPnlTwd),
    total_dividends_twd: round2(totalDividendsTwd),
    invested_ratio_pct: round1(investedRatioPct),
    cash_ratio_pct: round1(cashRatioPct),
    usd_twd_rate: round4(fxRate),
    positions,
  };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}
function round6(n: number): number {
  return Math.round(n * 1000000) / 1000000;
}
