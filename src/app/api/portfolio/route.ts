import { NextRequest, NextResponse } from "next/server";
import { computeAllHoldings, computePortfolioValuation } from "@/lib/accounting";
import { getQuotesWithCache } from "@/lib/quotes";
import { loadPortfolioState } from "@/lib/store";
import { isGeminiConfigured } from "@/lib/gemini";
import { computeTsAdrPremium } from "@/lib/quant";
import { maybeAutoSnapshot } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const force = request.nextUrl.searchParams.get("force") === "1";
    const accountId = request.nextUrl.searchParams.get("accountId") || undefined;

    const state = await loadPortfolioState();
    const allHoldings = computeAllHoldings(state.transactions, { includeClosed: true });
    const activeSymbols = Array.from(
      new Set(allHoldings.filter((h) => h.current_shares > 0).map((h) => h.symbol))
    );

    const quoteResult = await getQuotesWithCache(activeSymbols, { force });

    const summary = computePortfolioValuation({
      accounts: state.accounts,
      assets: state.assets,
      holdings: allHoldings,
      quotes: quoteResult.quotes,
      usdTwdRate: quoteResult.usdTwdRate,
      filterAccountId: accountId,
      quotesCached: quoteResult.cached,
    });

    const scopedTxs = accountId
      ? state.transactions.filter((t) => t.account_id === accountId)
      : state.transactions;

    const pendingTransactions = scopedTxs.filter((t) => t.status === "PENDING_CONFIRM");
    const adrPremium = computeTsAdrPremium({
      quotes: quoteResult.quotes,
      positions: summary.positions,
      usdTwdRate: quoteResult.usdTwdRate,
    });

    // Local Mode: record today's NAV snapshot automatically (cloud mode uses GitHub Actions)
    let dailySnapshots = state.daily_snapshots;
    try {
      const snap = await maybeAutoSnapshot({
        mode: state.mode,
        summary,
        macro: quoteResult.macro,
        quoteHealth: quoteResult.health,
        filteredByAccount: Boolean(accountId),
        existingSnapshots: dailySnapshots,
      });
      if (snap) {
        dailySnapshots = [
          ...dailySnapshots.filter((s) => s.snapshot_date !== snap.snapshot_date),
          snap,
        ].sort((a, b) => a.snapshot_date.localeCompare(b.snapshot_date));
      }
    } catch (snapErr) {
      console.warn("[api/portfolio] auto snapshot skipped:", snapErr);
    }

    return NextResponse.json({
      mode: state.mode,
      geminiConfigured: isGeminiConfigured(),
      accounts: state.accounts,
      assets: state.assets,
      summary,
      macro: quoteResult.macro,
      adrPremium,
      dailySnapshots,
      pendingTransactions,
      recentTransactions: scopedTxs.slice(0, 80),
      quoteMeta: {
        cached: quoteResult.cached,
        health: quoteResult.health,
        lastUpdatedAt: quoteResult.lastUpdatedAt,
        cooldownRemainingSec: quoteResult.cooldownRemainingSec,
      },
    });
  } catch (err) {
    console.error("[api/portfolio] error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load portfolio" },
      { status: 500 }
    );
  }
}
