-- ============================================================================
-- Personal Wealth War Room — Initial Supabase Schema (v1.0)
-- Designed for single-user TW/US portfolio with multi-broker accounts,
-- lightweight independent cash tracking, 5-min shared quote cache,
-- and deterministic moving-weighted-average holdings calculation.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Broker / Investment Accounts (supports per-account cash balances)
CREATE TABLE IF NOT EXISTS public.accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  broker TEXT NOT NULL DEFAULT '',
  market_scope TEXT NOT NULL DEFAULT 'MULTI' CHECK (market_scope IN ('TW', 'US', 'MULTI')),
  cash_twd NUMERIC(18, 2) NOT NULL DEFAULT 0,
  cash_usd NUMERIC(18, 2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, name)
);

-- 2. Asset Static Metadata & Valuation Targets
CREATE TABLE IF NOT EXISTS public.asset_metadata (
  symbol TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  market TEXT NOT NULL CHECK (market IN ('TW', 'US', 'CASH')),
  currency TEXT NOT NULL CHECK (currency IN ('TWD', 'USD')),
  sector_tag TEXT NOT NULL DEFAULT 'Uncategorized',
  target_price NUMERIC(18, 4),
  stop_loss_price NUMERIC(18, 4),
  notes TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Transactions Ledger (Single Source of Truth)
CREATE TABLE IF NOT EXISTS public.transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL REFERENCES public.asset_metadata(symbol) ON UPDATE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('BUY', 'SELL', 'DIVIDEND', 'SPLIT', 'ADJUSTMENT')),
  shares NUMERIC(18, 6) NOT NULL DEFAULT 0,
  price NUMERIC(18, 6) NOT NULL DEFAULT 0,
  fee NUMERIC(18, 4) NOT NULL DEFAULT 0,
  fx_rate NUMERIC(12, 6) NOT NULL DEFAULT 1,
  trade_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'CONFIRMED' CHECK (status IN ('CONFIRMED', 'PENDING_CONFIRM')),
  source TEXT NOT NULL DEFAULT 'MANUAL' CHECK (source IN ('MANUAL', 'CSV', 'OCR', 'NLP', 'AUTO_SYNC')),
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_transactions_user_account_symbol
  ON public.transactions (user_id, account_id, symbol, trade_date, created_at);

CREATE INDEX IF NOT EXISTS idx_transactions_status
  ON public.transactions (user_id, status);

-- 4. Materialized Holdings Summary (Recomputed deterministically on every tx write)
CREATE TABLE IF NOT EXISTS public.holdings_summary (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL REFERENCES public.asset_metadata(symbol) ON UPDATE CASCADE,
  current_shares NUMERIC(18, 6) NOT NULL DEFAULT 0,
  avg_cost_native NUMERIC(18, 6) NOT NULL DEFAULT 0,
  avg_cost_twd NUMERIC(18, 6) NOT NULL DEFAULT 0,
  total_invested_native NUMERIC(18, 4) NOT NULL DEFAULT 0,
  total_invested_twd NUMERIC(18, 4) NOT NULL DEFAULT 0,
  realized_pnl_native NUMERIC(18, 4) NOT NULL DEFAULT 0,
  realized_pnl_twd NUMERIC(18, 4) NOT NULL DEFAULT 0,
  total_dividends_native NUMERIC(18, 4) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, account_id, symbol)
);

-- 5. Shared 5-Minute Quote Cache (avoids Yahoo rate-limit across serverless cold starts)
CREATE TABLE IF NOT EXISTS public.quote_cache (
  symbol TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  price NUMERIC(18, 6) NOT NULL DEFAULT 0,
  prev_close NUMERIC(18, 6) NOT NULL DEFAULT 0,
  change NUMERIC(18, 6) NOT NULL DEFAULT 0,
  change_pct NUMERIC(10, 4) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  market_state TEXT NOT NULL DEFAULT 'REGULAR',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. Daily NAV & Benchmark Snapshots (populated by GitHub Actions)
CREATE TABLE IF NOT EXISTS public.daily_snapshots (
  snapshot_date DATE NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  total_equity_twd NUMERIC(18, 2) NOT NULL DEFAULT 0,
  total_cost_twd NUMERIC(18, 2) NOT NULL DEFAULT 0,
  cash_twd_equiv NUMERIC(18, 2) NOT NULL DEFAULT 0,
  cash_ratio NUMERIC(8, 6) NOT NULL DEFAULT 0,
  usd_twd_rate NUMERIC(10, 4) NOT NULL DEFAULT 32.0,
  net_cash_flow_twd NUMERIC(18, 2) NOT NULL DEFAULT 0,
  twii_close NUMERIC(14, 2),
  sp500_close NUMERIC(14, 2),
  sox_close NUMERIC(14, 2),
  holdings_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (snapshot_date, user_id)
);

-- 7. AI War Room Briefs History
CREATE TABLE IF NOT EXISTS public.ai_briefs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  context_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- Row Level Security (RLS) Policies
-- ============================================================================

ALTER TABLE public.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asset_metadata ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.holdings_summary ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quote_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_briefs ENABLE ROW LEVEL SECURITY;

-- User-owned tables: strict auth.uid() = user_id
CREATE POLICY "accounts_owner_all" ON public.accounts
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "transactions_owner_all" ON public.transactions
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "holdings_summary_owner_all" ON public.holdings_summary
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "daily_snapshots_owner_all" ON public.daily_snapshots
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "ai_briefs_owner_all" ON public.ai_briefs
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Shared reference tables: authenticated single user can read/write
CREATE POLICY "asset_metadata_auth_all" ON public.asset_metadata
  FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');

CREATE POLICY "quote_cache_auth_all" ON public.quote_cache
  FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');
