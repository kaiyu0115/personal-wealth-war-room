import { computeAllHoldings, computePortfolioValuation } from "./accounting";
import { getQuotesWithCache } from "./quotes";
import { buildDailySnapshot, isTaipeiWeekday, taipeiDateString } from "./snapshot";
import { loadCashFlows, loadPortfolioState, upsertDailySnapshot } from "./store";
import type { DailySnapshot, MacroIndicator, PortfolioSummary } from "@/types/portfolio";

const AUTO_SNAPSHOT_THROTTLE_MS = 5 * 60 * 1000;
let lastAutoSnapshotAt = 0;

/**
 * Local Mode has no GitHub Actions, so the app itself records today's NAV snapshot
 * whenever the dashboard is opened (weekdays only, throttled, never on offline fallback quotes).
 */
export async function maybeAutoSnapshot(params: {
  mode: "supabase" | "local";
  summary: PortfolioSummary;
  macro: MacroIndicator[];
  quoteHealth: string;
  filteredByAccount: boolean;
  existingSnapshots?: DailySnapshot[];
}): Promise<DailySnapshot | null> {
  if (params.filteredByAccount) return null; // Snapshot must cover ALL accounts
  if (params.quoteHealth === "OFFLINE_FALLBACK") return null; // Never persist fake prices
  if (!isTaipeiWeekday()) return null; // Avoid duplicated weekend 0% returns
  if (params.summary.total_equity_twd <= 0) return null;

  const today = taipeiDateString();
  const todayExisting = params.existingSnapshots?.find((s) => s.snapshot_date === today);
  if (todayExisting?.is_final) return null; // Never overwrite post-market final snapshot from GitHub Actions

  const now = Date.now();
  if (now - lastAutoSnapshotAt < AUTO_SNAPSHOT_THROTTLE_MS) return null;
  lastAutoSnapshotAt = now;

  const cashFlows = await loadCashFlows();
  const snap = buildDailySnapshot({
    summary: params.summary,
    macro: params.macro,
    cashFlows,
    date: today,
    source: "LOCAL_APP",
  });
  await upsertDailySnapshot(snap);
  return snap;
}

/** Manually capture today's snapshot (used by POST /api/snapshot and the CLI). */
export async function captureSnapshotNow(opts?: {
  force?: boolean;
  date?: string;
}): Promise<{ snapshot: DailySnapshot; quoteHealth: string }> {
  const state = await loadPortfolioState();
  const holdings = computeAllHoldings(state.transactions, { includeClosed: true });
  const symbols = Array.from(
    new Set(holdings.filter((h) => h.current_shares > 0).map((h) => h.symbol))
  );
  const quotes = await getQuotesWithCache(symbols, { force: opts?.force });

  if (quotes.health === "OFFLINE_FALLBACK") {
    throw new Error("報價目前為離線備援價（OFFLINE_FALLBACK），為避免寫入假數據已中止快照。");
  }

  const summary = computePortfolioValuation({
    accounts: state.accounts,
    assets: state.assets,
    holdings,
    quotes: quotes.quotes,
    usdTwdRate: quotes.usdTwdRate,
    quotesCached: quotes.cached,
  });

  const cashFlows = await loadCashFlows();
  const snapshot = buildDailySnapshot({
    summary,
    macro: quotes.macro,
    cashFlows,
    date: opts?.date ?? taipeiDateString(),
    source: "MANUAL",
  });
  await upsertDailySnapshot(snapshot);
  return { snapshot, quoteHealth: quotes.health };
}
