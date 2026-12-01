import yahooFinance from "yahoo-finance2";
import type { MacroIndicator, QuoteData } from "@/types/portfolio";
import { readLocalDb, writeLocalDb } from "./store";
import { createSupabaseServerClient, isSupabaseConfigured } from "./supabase/server";

export const MACRO_TICKERS: Array<{
  symbol: string;
  label: string;
  is_yield?: boolean;
  is_fx?: boolean;
}> = [
  { symbol: "^TWII", label: "加權指數" },
  { symbol: "^SOX", label: "費半 SOX" },
  { symbol: "^GSPC", label: "S&P 500" },
  { symbol: "^IXIC", label: "Nasdaq" },
  { symbol: "^TNX", label: "美債 10Y", is_yield: true },
  { symbol: "TWD=X", label: "USD/TWD", is_fx: true },
];

const CACHE_TTL_MS = 300 * 1000; // 5 minutes SLA
const FORCE_COOLDOWN_MS = 30 * 1000; // 30s cooldown on manual force refresh

// Fallback quotes for completely offline local testing
const OFFLINE_FALLBACK: Record<string, { price: number; prev_close: number; name: string; currency: string }> = {
  "^TWII": { price: 23680.5, prev_close: 23495.2, name: "加權指數", currency: "TWD" },
  "^SOX": { price: 5412.8, prev_close: 5320.4, name: "費半 SOX", currency: "USD" },
  "^GSPC": { price: 6032.15, prev_close: 5998.4, name: "S&P 500", currency: "USD" },
  "^IXIC": { price: 19240.6, prev_close: 19085.3, name: "Nasdaq", currency: "USD" },
  "^TNX": { price: 4.315, prev_close: 4.342, name: "美債 10Y", currency: "USD" },
  "TWD=X": { price: 32.35, prev_close: 32.28, name: "USD/TWD", currency: "TWD" },
  "2330.TW": { price: 1085, prev_close: 1065, name: "台積電", currency: "TWD" },
  "0050.TW": { price: 198.5, prev_close: 196.8, name: "元大台灣50", currency: "TWD" },
  "2317.TW": { price: 212.5, prev_close: 208.0, name: "鴻海", currency: "TWD" },
  NVDA: { price: 146.8, prev_close: 142.1, name: "NVIDIA", currency: "USD" },
  AAPL: { price: 234.2, prev_close: 232.9, name: "Apple", currency: "USD" },
  TSM: { price: 204.5, prev_close: 199.8, name: "TSMC ADR", currency: "USD" },
};

let memoryLastFetchAt = 0;
const failedSymbolAt = new Map<string, number>();

export async function getQuotesWithCache(
  portfolioSymbols: string[],
  options?: { force?: boolean }
): Promise<{
  quotes: Record<string, QuoteData>;
  macro: MacroIndicator[];
  usdTwdRate: number;
  cached: boolean;
  health: "LIVE" | "CACHED" | "OFFLINE_FALLBACK";
  lastUpdatedAt: string;
  cooldownRemainingSec: number;
}> {
  const expandedPortfolio = [...portfolioSymbols.filter(Boolean)];
  // Auto-include TSM / 2330.TW pair if either is held so ADR premium calculator has live data
  if (expandedPortfolio.includes("2330.TW") && !expandedPortfolio.includes("TSM")) {
    expandedPortfolio.push("TSM");
  }
  if (expandedPortfolio.includes("TSM") && !expandedPortfolio.includes("2330.TW")) {
    expandedPortfolio.push("2330.TW");
  }

  const allSymbols = Array.from(
    new Set([...MACRO_TICKERS.map((m) => m.symbol), ...expandedPortfolio])
  );
  const nowMs = Date.now();

  // Load existing cache (Supabase or Local)
  let cachedQuotes: Record<string, QuoteData> = {};
  let latestCachedMs = 0;

  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const { data } = await supabase
        .from("quote_cache")
        .select("*")
        .in("symbol", allSymbols);
      for (const row of data ?? []) {
        cachedQuotes[row.symbol] = {
          symbol: row.symbol,
          name: row.name,
          price: Number(row.price),
          prev_close: Number(row.prev_close),
          change: Number(row.change),
          change_pct: Number(row.change_pct),
          currency: row.currency,
          market_state: row.market_state,
          pre_market_price: row.pre_market_price !== null && row.pre_market_price !== undefined ? Number(row.pre_market_price) : null,
          post_market_price: row.post_market_price !== null && row.post_market_price !== undefined ? Number(row.post_market_price) : null,
          ext_change_pct: row.ext_change_pct !== null && row.ext_change_pct !== undefined ? Number(row.ext_change_pct) : null,
          ext_session: row.ext_session === "PRE" || row.ext_session === "POST" ? row.ext_session : null,
          updated_at: row.updated_at,
        };
        const ts = new Date(row.updated_at).getTime();
        if (ts > latestCachedMs) latestCachedMs = ts;
      }
    }
  } else {
    const db = readLocalDb();
    cachedQuotes = db.quotes ?? {};
    latestCachedMs = db.last_quote_fetch_at || 0;
  }

  const effectiveLastFetch = Math.max(latestCachedMs, memoryLastFetchAt);
  const ageMs = nowMs - effectiveLastFetch;
  const missingSymbols = allSymbols.filter((s) => !cachedQuotes[s]);
  // Newly added symbols (not recently failed) fetch immediately; recently failed unknown symbols wait CACHE_TTL_MS
  const retryableMissing = missingSymbols.filter((s) => {
    const lastFail = failedSymbolAt.get(s) ?? 0;
    return nowMs - lastFail >= CACHE_TTL_MS;
  });

  const forceRequested = Boolean(options?.force);
  const inCooldown = forceRequested && ageMs < FORCE_COOLDOWN_MS;
  const needsFetch =
    effectiveLastFetch === 0 ||
    retryableMissing.length > 0 ||
    ageMs >= CACHE_TTL_MS ||
    (forceRequested && !inCooldown);

  let quotes = { ...cachedQuotes };
  let wasCached = true;
  let fetchedLiveCount = 0;

  if (needsFetch) {
    const fetched = await fetchFromYahoo(allSymbols);
    const nowIso = new Date().toISOString();

    for (const sym of allSymbols) {
      if (fetched[sym]) {
        quotes[sym] = fetched[sym];
        failedSymbolAt.delete(sym);
        fetchedLiveCount += 1;
      } else {
        failedSymbolAt.set(sym, nowMs);
        if (!quotes[sym]) {
          // Fallback so UI never crashes if offline or rate-limited
          const fb = OFFLINE_FALLBACK[sym];
          if (fb) {
            const chg = fb.price - fb.prev_close;
            const pct = fb.prev_close > 0 ? (chg / fb.prev_close) * 100 : 0;
            quotes[sym] = {
              symbol: sym,
              name: fb.name,
              price: fb.price,
              prev_close: fb.prev_close,
              change: Number(chg.toFixed(4)),
              change_pct: Number(pct.toFixed(2)),
              currency: fb.currency,
              market_state: "OFFLINE_FALLBACK",
              updated_at: nowIso,
            };
          }
        }
      }
    }

    memoryLastFetchAt = nowMs;
    wasCached = false;

    // Persist updated quotes (only non-fallback quotes to Supabase cache, with fallback gracefully handled)
    if (isSupabaseConfigured()) {
      const supabase = await createSupabaseServerClient();
      if (supabase) {
        const rows = Object.values(quotes)
          .filter((q) => q.market_state !== "OFFLINE_FALLBACK")
          .map((q) => ({
            symbol: q.symbol,
            name: q.name,
            price: q.price,
            prev_close: q.prev_close,
            change: q.change,
            change_pct: q.change_pct,
            currency: q.currency,
            market_state: q.market_state,
            pre_market_price: q.pre_market_price ?? null,
            post_market_price: q.post_market_price ?? null,
            ext_change_pct: q.ext_change_pct ?? null,
            ext_session: q.ext_session ?? null,
            updated_at: q.updated_at,
          }));
        if (rows.length > 0) {
          const { error: cacheErr } = await supabase
            .from("quote_cache")
            .upsert(rows, { onConflict: "symbol" });
          if (cacheErr) {
            // Backward compatibility if 002 extended columns weren't migrated yet
            const minimalRows = rows.map(
              ({ symbol, name, price, prev_close, change, change_pct, currency, market_state, updated_at }) => ({
                symbol,
                name,
                price,
                prev_close,
                change,
                change_pct,
                currency,
                market_state,
                updated_at,
              })
            );
            await supabase.from("quote_cache").upsert(minimalRows, { onConflict: "symbol" });
          }
        }
      }
    } else {
      const db = readLocalDb();
      db.quotes = quotes;
      db.last_quote_fetch_at = nowMs;
      writeLocalDb(db);
    }
  }

  const macro: MacroIndicator[] = MACRO_TICKERS.map((m) => {
    const q = quotes[m.symbol];
    return {
      symbol: m.symbol,
      label: m.label,
      price: q?.price ?? 0,
      change_pct: q?.change_pct ?? 0,
      is_yield: m.is_yield,
      is_fx: m.is_fx,
      updated_at: q?.updated_at ?? new Date().toISOString(),
    };
  });

  const nonFallbackCount = allSymbols.filter(
    (s) => quotes[s] && quotes[s].market_state !== "OFFLINE_FALLBACK"
  ).length;
  const health: "LIVE" | "CACHED" | "OFFLINE_FALLBACK" =
    nonFallbackCount === 0
      ? "OFFLINE_FALLBACK"
      : wasCached
        ? "CACHED"
        : fetchedLiveCount > 0
          ? "LIVE"
          : "OFFLINE_FALLBACK";

  const usdTwdRate = quotes["TWD=X"]?.price && quotes["TWD=X"].price > 0 ? quotes["TWD=X"].price : 32.3;
  const lastUpdatedAt = new Date(wasCached && effectiveLastFetch > 0 ? effectiveLastFetch : nowMs).toISOString();
  const cooldownRemainingSec = inCooldown
    ? Math.ceil((FORCE_COOLDOWN_MS - ageMs) / 1000)
    : 0;

  return {
    quotes,
    macro,
    usdTwdRate,
    cached: wasCached,
    health,
    lastUpdatedAt,
    cooldownRemainingSec,
  };
}

async function fetchFromYahoo(symbols: string[]): Promise<Record<string, QuoteData>> {
  const result: Record<string, QuoteData> = {};
  const nowIso = new Date().toISOString();

  try {
    // Suppress noisy console notices from yahoo-finance2
    const yf = yahooFinance as unknown as {
      suppressNotices?: (notices: string[]) => void;
      quote: (syms: string[]) => Promise<Array<Record<string, unknown>>>;
    };
    if (typeof yf.suppressNotices === "function") {
      yf.suppressNotices(["yahooSurvey"]);
    }

    const rawQuotes = await yf.quote(symbols);
    const list = Array.isArray(rawQuotes) ? rawQuotes : [rawQuotes];

    for (const q of list) {
      if (!q || typeof q.symbol !== "string") continue;
      const price = Number(q.regularMarketPrice ?? 0);
      const prevClose = Number(q.regularMarketPreviousClose ?? price);
      const change = Number(q.regularMarketChange ?? price - prevClose);
      const changePct = Number(
        q.regularMarketChangePercent ??
          (prevClose > 0 ? ((price - prevClose) / prevClose) * 100 : 0)
      );

      if (price > 0) {
        const marketState = String(q.marketState ?? "REGULAR");
        const prePrice = Number(q.preMarketPrice ?? 0);
        const postPrice = Number(q.postMarketPrice ?? 0);
        const prePct = Number(q.preMarketChangePercent ?? 0);
        const postPct = Number(q.postMarketChangePercent ?? 0);

        let extSession: "PRE" | "POST" | null = null;
        let extChangePct: number | null = null;
        if (marketState.startsWith("PRE") && prePrice > 0) {
          extSession = "PRE";
          extChangePct = Number(prePct.toFixed(2));
        } else if ((marketState.startsWith("POST") || marketState === "CLOSED") && postPrice > 0) {
          extSession = "POST";
          extChangePct = Number(postPct.toFixed(2));
        }

        result[q.symbol] = {
          symbol: q.symbol,
          name: String(q.shortName ?? q.longName ?? q.symbol),
          price,
          prev_close: prevClose,
          change: Number(change.toFixed(4)),
          change_pct: Number(changePct.toFixed(2)),
          currency: String(q.currency ?? "USD"),
          market_state: marketState,
          pre_market_price: prePrice > 0 ? prePrice : null,
          post_market_price: postPrice > 0 ? postPrice : null,
          ext_change_pct: extChangePct,
          ext_session: extSession,
          updated_at: nowIso,
        };
      }
    }
  } catch (err) {
    console.warn("[quotes] yahoo-finance2 batch fetch failed, trying Yahoo v8 chart fallback:", err);
  }

  // Fallback for any symbol missed by yahoo-finance2 (e.g. serverless crumb/401 issue):
  // Yahoo v8 chart endpoint works without crumb cookies.
  const missed = symbols.filter((s) => !result[s]);
  if (missed.length > 0) {
    await Promise.all(
      missed.map(async (sym) => {
        try {
          const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&range=5d&includePrePost=true`;
          const res = await fetch(url, {
            headers: { "User-Agent": "Mozilla/5.0" },
            cache: "no-store",
          });
          if (!res.ok) return;
          const json = await res.json();
          const meta = json?.chart?.result?.[0]?.meta;
          if (!meta) return;
          const price = Number(meta.regularMarketPrice ?? 0);
          if (price <= 0) return;
          const prevClose = Number(meta.chartPreviousClose ?? meta.previousClose ?? price);
          const change = price - prevClose;
          const changePct = prevClose > 0 ? (change / prevClose) * 100 : 0;
          const prePrice = Number(meta.preMarketPrice ?? 0);
          const postPrice = Number(meta.postMarketPrice ?? 0);
          let extSession: "PRE" | "POST" | null = null;
          let extChangePct: number | null = null;
          if (prePrice > 0 && (!postPrice || meta.marketState === "PRE")) {
            extSession = "PRE";
            extChangePct = Number((((prePrice - price) / price) * 100).toFixed(2));
          } else if (postPrice > 0) {
            extSession = "POST";
            extChangePct = Number((((postPrice - price) / price) * 100).toFixed(2));
          }

          result[sym] = {
            symbol: sym,
            name: String(meta.shortName ?? meta.longName ?? sym),
            price,
            prev_close: prevClose,
            change: Number(change.toFixed(4)),
            change_pct: Number(changePct.toFixed(2)),
            currency: String(meta.currency ?? (sym.endsWith(".TW") || sym.endsWith(".TWO") ? "TWD" : "USD")),
            market_state: String(meta.marketState ?? "REGULAR"),
            pre_market_price: prePrice > 0 ? prePrice : null,
            post_market_price: postPrice > 0 ? postPrice : null,
            ext_change_pct: extChangePct,
            ext_session: extSession,
            updated_at: nowIso,
          };
        } catch {
          // Ignore individual fallback errors; OFFLINE_FALLBACK handles offline state
        }
      })
    );
  }

  return result;
}
