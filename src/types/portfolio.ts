export type Market = "TW" | "US" | "CASH";
export type Currency = "TWD" | "USD";
export type MarketScope = "TW" | "US" | "MULTI";
export type TxAction = "BUY" | "SELL" | "DIVIDEND" | "SPLIT" | "ADJUSTMENT";
export type TxStatus = "CONFIRMED" | "PENDING_CONFIRM";
export type TxSource = "MANUAL" | "CSV" | "OCR" | "NLP" | "AUTO_SYNC";

export interface Account {
  id: string;
  name: string;
  broker: string;
  market_scope: MarketScope;
  cash_twd: number;
  cash_usd: number;
  updated_at: string;
}

export interface AssetMetadata {
  symbol: string;
  name: string;
  market: Market;
  currency: Currency;
  sector_tag: string;
  target_price: number | null;
  stop_loss_price: number | null;
  notes: string;
}

export interface Transaction {
  id: string;
  account_id: string;
  symbol: string;
  action: TxAction;
  shares: number;
  price: number;
  fee: number;
  fx_rate: number;
  trade_date: string; // YYYY-MM-DD
  status: TxStatus;
  source: TxSource;
  notes?: string;
  created_at: string;
}

export interface HoldingSummary {
  account_id: string;
  symbol: string;
  current_shares: number;
  avg_cost_native: number;
  avg_cost_twd: number;
  total_invested_native: number;
  total_invested_twd: number;
  realized_pnl_native: number;
  realized_pnl_twd: number;
  total_dividends_native: number;
}

export interface QuoteData {
  symbol: string;
  name: string;
  price: number;
  prev_close: number;
  change: number;
  change_pct: number;
  currency: string;
  market_state: string;
  pre_market_price?: number | null;
  post_market_price?: number | null;
  ext_change_pct?: number | null;
  ext_session?: "PRE" | "POST" | null;
  updated_at: string;
}

export interface MacroIndicator {
  symbol: string;
  label: string;
  price: number;
  change_pct: number;
  is_yield?: boolean;
  is_fx?: boolean;
  updated_at: string;
}

export interface DailySnapshot {
  snapshot_date: string;
  total_equity_twd: number;
  total_cost_twd: number;
  cash_twd_equiv: number;
  cash_ratio: number;
  usd_twd_rate: number;
  net_cash_flow_twd?: number;
  twii_close: number | null;
  sp500_close: number | null;
  sox_close: number | null;
  is_final?: boolean;
  source?: "LOCAL_APP" | "MANUAL" | "GITHUB_ACTIONS";
}

/** External deposit (+) / withdrawal (-). Internal stock buys/sells are NOT cash flows. */
export interface CashFlow {
  id: string;
  account_id: string;
  flow_date: string; // YYYY-MM-DD (Asia/Taipei)
  amount_twd: number;
  amount_usd: number;
  fx_rate: number;
  amount_twd_equiv: number;
  note?: string;
  created_at: string;
}

export interface AiBriefRecord {
  id: string;
  content: string;
  source: "GEMINI_API" | "LOCAL_QUANT" | "AGENT_SKILL";
  account_id: string;
  created_at: string;
}

export type QuoteHealth = "LIVE" | "CACHED" | "OFFLINE_FALLBACK" | "MISSING";

export interface PositionValuation {
  account_id: string;
  account_name: string;
  symbol: string;
  name: string;
  market: Market;
  currency: Currency;
  sector_tag: string;
  current_shares: number;
  avg_cost_native: number;
  avg_cost_twd: number;
  current_price: number;
  prev_close: number;
  today_change_pct: number;
  quote_status?: QuoteHealth;
  ext_price?: number | null;
  ext_change_pct?: number | null;
  ext_session?: "PRE" | "POST" | null;
  // Market value
  market_value_native: number;
  market_value_twd: number;
  // Cost basis
  cost_basis_native: number;
  cost_basis_twd: number;
  // Dual-currency Unrealized P&L
  unrealized_pnl_native: number;
  unrealized_pnl_native_pct: number;
  unrealized_pnl_twd: number;
  unrealized_pnl_twd_pct: number;
  // Today's P&L
  today_pnl_native: number;
  today_pnl_twd: number;
  // Dividends & Realized
  realized_pnl_twd: number;
  total_dividends_native: number;
  // Portfolio weight (0..100)
  weight_pct: number;
  // Valuation targets
  target_price: number | null;
  stop_loss_price: number | null;
  notes: string;
}

export interface PortfolioSummary {
  total_equity_twd: number;
  total_stock_value_twd: number;
  total_cash_twd: number;
  total_cash_twd_native: number;
  total_cash_usd_native: number;
  total_cost_twd: number;
  unrealized_pnl_twd: number;
  unrealized_pnl_pct: number;
  today_pnl_twd: number;
  today_pnl_pct: number;
  total_realized_pnl_twd: number;
  total_dividends_twd: number;
  invested_ratio_pct: number;
  cash_ratio_pct: number;
  usd_twd_rate: number;
  positions: PositionValuation[];
}

export interface ParsedTransactionDraft {
  symbol: string;
  name?: string;
  market?: Market;
  currency?: Currency;
  action: TxAction;
  shares: number;
  price: number;
  fee: number;
  fx_rate?: number;
  trade_date: string;
  account_name?: string;
  notes?: string;
}
