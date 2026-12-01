-- ============================================================================
-- 002 — Data Pipeline: external cash flows (for Modified Dietz TWR) + snapshot fields
-- Safe to run multiple times.
-- ============================================================================

-- External deposits / withdrawals (NOT internal stock buys/sells).
-- amount_twd_equiv > 0 = deposit (入金), < 0 = withdrawal (出金)
CREATE TABLE IF NOT EXISTS public.cash_flows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  flow_date DATE NOT NULL,
  amount_twd NUMERIC(18, 2) NOT NULL DEFAULT 0,
  amount_usd NUMERIC(18, 2) NOT NULL DEFAULT 0,
  fx_rate NUMERIC(12, 6) NOT NULL DEFAULT 1,
  amount_twd_equiv NUMERIC(18, 2) NOT NULL DEFAULT 0,
  note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cash_flows_user_date
  ON public.cash_flows (user_id, flow_date);

ALTER TABLE public.cash_flows ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'cash_flows' AND policyname = 'cash_flows_owner_all'
  ) THEN
    CREATE POLICY "cash_flows_owner_all" ON public.cash_flows
      FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
  END IF;
END $$;

-- Snapshot fields (no-op if 001 already contains them)
ALTER TABLE public.daily_snapshots
  ADD COLUMN IF NOT EXISTS net_cash_flow_twd NUMERIC(18, 2) NOT NULL DEFAULT 0;
ALTER TABLE public.daily_snapshots
  ADD COLUMN IF NOT EXISTS is_final BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.daily_snapshots
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'GITHUB_ACTIONS';

-- Extended hours (Pre/Post market) fields for shared 5-min quote cache
ALTER TABLE public.quote_cache
  ADD COLUMN IF NOT EXISTS pre_market_price NUMERIC(18, 6);
ALTER TABLE public.quote_cache
  ADD COLUMN IF NOT EXISTS post_market_price NUMERIC(18, 6);
ALTER TABLE public.quote_cache
  ADD COLUMN IF NOT EXISTS ext_change_pct NUMERIC(10, 4);
ALTER TABLE public.quote_cache
  ADD COLUMN IF NOT EXISTS ext_session TEXT;
