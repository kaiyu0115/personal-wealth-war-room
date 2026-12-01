import { NextResponse } from "next/server";
import { computeAllHoldings, computePortfolioValuation } from "@/lib/accounting";
import { generateWarRoomBrief, isGeminiConfigured } from "@/lib/gemini";
import { computeRiskMetrics, computeTsAdrPremium } from "@/lib/quant";
import { getQuotesWithCache } from "@/lib/quotes";
import { loadAiBriefs, loadPortfolioState, saveAiBrief } from "@/lib/store";

export const dynamic = "force-dynamic";

async function fetchRssFromUrl(url: string, limit = 6): Promise<string[]> {
  try {
    const res = await fetch(url, { next: { revalidate: 600 } });
    if (!res.ok) return [];
    const xml = await res.text();
    const matches = Array.from(
      xml.matchAll(/<item>[\s\S]*?<title>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?<\/title>/g)
    );
    return matches
      .map((m) => m[1]?.trim())
      .filter((t): t is string => Boolean(t))
      .slice(0, limit);
  } catch {
    return [];
  }
}

async function fetchMultiMarketHeadlines(): Promise<string[]> {
  const [usNews, twNews] = await Promise.all([
    fetchRssFromUrl("https://finance.yahoo.com/news/rssindex", 5),
    fetchRssFromUrl("https://tw.stock.yahoo.com/rss?category=tw-market", 5),
  ]);
  return [...twNews, ...usNews].slice(0, 10);
}

export async function GET() {
  try {
    const briefs = await loadAiBriefs();
    return NextResponse.json({ ok: true, briefs });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load briefs" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    let accountId: string | undefined;
    try {
      const body = await request.json();
      if (body && typeof body.accountId === "string" && body.accountId !== "ALL") {
        accountId = body.accountId;
      }
    } catch {
      // Empty body is valid
    }

    const state = await loadPortfolioState();
    const holdings = computeAllHoldings(state.transactions, { includeClosed: true });
    const symbols = Array.from(
      new Set(holdings.filter((h) => h.current_shares > 0).map((h) => h.symbol))
    );
    const quoteResult = await getQuotesWithCache(symbols);

    const summary = computePortfolioValuation({
      accounts: state.accounts,
      assets: state.assets,
      holdings,
      quotes: quoteResult.quotes,
      usdTwdRate: quoteResult.usdTwdRate,
      filterAccountId: accountId,
      quotesCached: quoteResult.cached,
    });

    const tnx = quoteResult.macro.find((m) => m.symbol === "^TNX")?.price;
    const riskMetrics = computeRiskMetrics({
      snapshots: state.daily_snapshots,
      currentEquityTwd: summary.total_equity_twd,
      riskFreeRatePct: tnx,
    });
    const adrPremium = computeTsAdrPremium({
      positions: summary.positions,
      quotes: quoteResult.quotes,
      usdTwdRate: quoteResult.usdTwdRate,
    });

    const headlines = await fetchMultiMarketHeadlines();
    const brief = await generateWarRoomBrief({
      summary,
      macro: quoteResult.macro,
      headlines,
      adrPremium,
      riskMetrics,
    });

    const saved = await saveAiBrief({
      content: brief,
      source: isGeminiConfigured() ? "GEMINI_API" : "LOCAL_QUANT",
      account_id: accountId ?? "ALL",
    });

    return NextResponse.json({
      ok: true,
      brief: saved.content,
      record: saved,
      accountId: saved.account_id,
      generatedAt: saved.created_at,
    });
  } catch (err) {
    console.error("[api/brief] error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "戰情簡報生成失敗" },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/brief — Allows desktop Antigravity / Claude Code War Room Skill
 * to persist a web-verified institutional brief directly into the UI.
 */
export async function PUT(request: Request) {
  try {
    const body = await request.json();
    const content = typeof body.content === "string" ? body.content.trim() : "";
    if (!content) {
      return NextResponse.json({ error: "簡報內容不可為空" }, { status: 400 });
    }
    const saved = await saveAiBrief({
      content,
      source: "AGENT_SKILL",
      account_id: typeof body.accountId === "string" ? body.accountId : "ALL",
    });
    return NextResponse.json({ ok: true, record: saved });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "儲存簡報失敗" },
      { status: 500 }
    );
  }
}
