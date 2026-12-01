import fs from "fs";
import path from "path";
import crypto from "crypto";
import type {
  Account,
  AiBriefRecord,
  AssetMetadata,
  CashFlow,
  DailySnapshot,
  QuoteData,
  Transaction,
} from "@/types/portfolio";
import { computeAllHoldings } from "./accounting";
import { computeCashFlowDelta, taipeiDateString } from "./snapshot";
import { createSupabaseServerClient, isSupabaseConfigured } from "./supabase/server";

export interface LocalDbSchema {
  accounts: Account[];
  assets: Record<string, AssetMetadata>;
  transactions: Transaction[];
  quotes: Record<string, QuoteData>;
  daily_snapshots: DailySnapshot[];
  cash_flows?: CashFlow[];
  ai_briefs?: AiBriefRecord[];
  last_quote_fetch_at: number;
}

const DATA_DIR = path.join(process.cwd(), "data");
const LOCAL_DB_PATH = path.join(DATA_DIR, "local_db.json");

function createSeedData(): LocalDbSchema {
  const now = new Date().toISOString();
  const accYuantaId = "acc-yuanta-tw";
  const accSubBrokerId = "acc-sinopac-sub";
  const accIbkrId = "acc-ibkr-us";

  const accounts: Account[] = [
    {
      id: accYuantaId,
      name: "元大台股",
      broker: "Yuanta",
      market_scope: "TW",
      cash_twd: 320000,
      cash_usd: 0,
      updated_at: now,
    },
    {
      id: accSubBrokerId,
      name: "永豐複委託",
      broker: "SinoPac",
      market_scope: "US",
      cash_twd: 0,
      cash_usd: 4200,
      updated_at: now,
    },
    {
      id: accIbkrId,
      name: "IBKR 美股",
      broker: "IBKR",
      market_scope: "US",
      cash_twd: 0,
      cash_usd: 6800,
      updated_at: now,
    },
  ];

  const assets: Record<string, AssetMetadata> = {
    "2330.TW": {
      symbol: "2330.TW",
      name: "台積電",
      market: "TW",
      currency: "TWD",
      sector_tag: "Semiconductor",
      target_price: 1250,
      stop_loss_price: 920,
      notes: "先進製程壟斷核心持股，觀察 CoWoS 擴產與毛利率維持 >55%。",
    },
    "0050.TW": {
      symbol: "0050.TW",
      name: "元大台灣50",
      market: "TW",
      currency: "TWD",
      sector_tag: "ETF_Index",
      target_price: 220,
      stop_loss_price: 165,
      notes: "台股大盤核心配置，定期定額長期持有。",
    },
    "2317.TW": {
      symbol: "2317.TW",
      name: "鴻海",
      market: "TW",
      currency: "TWD",
      sector_tag: "AI_Hardware",
      target_price: 250,
      stop_loss_price: 160,
      notes: "GB200/GB300 AI 伺服器機櫃主要受惠者。",
    },
    NVDA: {
      symbol: "NVDA",
      name: "NVIDIA",
      market: "US",
      currency: "USD",
      sector_tag: "AI_Hardware",
      target_price: 175,
      stop_loss_price: 105,
      notes: "AI 算力核心龍頭，留意資料中心毛利率與 Blackwell 出貨節奏。",
    },
    AAPL: {
      symbol: "AAPL",
      name: "Apple",
      market: "US",
      currency: "USD",
      sector_tag: "Big_Tech",
      target_price: 265,
      stop_loss_price: 195,
      notes: "高現金流防禦型科技股，觀察服務營收成長。",
    },
    TSM: {
      symbol: "TSM",
      name: "TSMC ADR",
      market: "US",
      currency: "USD",
      sector_tag: "Semiconductor",
      target_price: 230,
      stop_loss_price: 160,
      notes: "美股帳戶溢價配置，追蹤 ADR 溢價率變化。",
    },
  };

  const transactions: Transaction[] = [
    {
      id: "tx-seed-1",
      account_id: accYuantaId,
      symbol: "2330.TW",
      action: "BUY",
      shares: 1000,
      price: 965,
      fee: 1375,
      fx_rate: 1,
      trade_date: "2026-01-15",
      status: "CONFIRMED",
      source: "MANUAL",
      notes: "核心建倉",
      created_at: "2026-01-15T02:00:00Z",
    },
    {
      id: "tx-seed-2",
      account_id: accYuantaId,
      symbol: "0050.TW",
      action: "BUY",
      shares: 3000,
      price: 186.5,
      fee: 797,
      fx_rate: 1,
      trade_date: "2026-02-05",
      status: "CONFIRMED",
      source: "MANUAL",
      notes: "指數配置",
      created_at: "2026-02-05T02:00:00Z",
    },
    {
      id: "tx-seed-3",
      account_id: accYuantaId,
      symbol: "2317.TW",
      action: "BUY",
      shares: 2000,
      price: 188,
      fee: 535,
      fx_rate: 1,
      trade_date: "2026-03-10",
      status: "CONFIRMED",
      source: "MANUAL",
      notes: "AI 伺服器供應鏈",
      created_at: "2026-03-10T02:00:00Z",
    },
    {
      id: "tx-seed-4",
      account_id: accIbkrId,
      symbol: "NVDA",
      action: "BUY",
      shares: 120,
      price: 124.5,
      fee: 1.2,
      fx_rate: 32.15,
      trade_date: "2026-02-18",
      status: "CONFIRMED",
      source: "MANUAL",
      notes: "IBKR 核心 AI 倉位",
      created_at: "2026-02-18T15:00:00Z",
    },
    {
      id: "tx-seed-5",
      account_id: accSubBrokerId,
      symbol: "AAPL",
      action: "BUY",
      shares: 35,
      price: 222.0,
      fee: 15,
      fx_rate: 32.4,
      trade_date: "2026-03-01",
      status: "CONFIRMED",
      source: "MANUAL",
      notes: "複委託長期持有",
      created_at: "2026-03-01T15:00:00Z",
    },
    {
      id: "tx-seed-6",
      account_id: accIbkrId,
      symbol: "TSM",
      action: "BUY",
      shares: 45,
      price: 184.0,
      fee: 1.0,
      fx_rate: 32.2,
      trade_date: "2026-04-02",
      status: "CONFIRMED",
      source: "MANUAL",
      notes: "美股半導體部位",
      created_at: "2026-04-02T15:00:00Z",
    },
    {
      id: "tx-seed-pending-div",
      account_id: accYuantaId,
      symbol: "2330.TW",
      action: "DIVIDEND",
      shares: 1000,
      price: 4.5,
      fee: 0,
      fx_rate: 1,
      trade_date: "2026-11-18",
      status: "PENDING_CONFIRM",
      source: "AUTO_SYNC",
      notes: "系統自動偵測除息草稿，請確認實際入帳金額",
      created_at: now,
    },
  ];

  // Sample 14-day NAV curve vs benchmark for initial chart visualization
  const daily_snapshots: DailySnapshot[] = [
    { snapshot_date: "2026-11-02", total_equity_twd: 3420000, total_cost_twd: 2890000, cash_twd_equiv: 672000, cash_ratio: 0.196, usd_twd_rate: 32.05, twii_close: 22850, sp500_close: 5840, sox_close: 5010 },
    { snapshot_date: "2026-11-04", total_equity_twd: 3465000, total_cost_twd: 2890000, cash_twd_equiv: 672000, cash_ratio: 0.194, usd_twd_rate: 32.10, twii_close: 23020, sp500_close: 5890, sox_close: 5120 },
    { snapshot_date: "2026-11-06", total_equity_twd: 3440000, total_cost_twd: 2890000, cash_twd_equiv: 672000, cash_ratio: 0.195, usd_twd_rate: 32.18, twii_close: 22910, sp500_close: 5870, sox_close: 5060 },
    { snapshot_date: "2026-11-09", total_equity_twd: 3510000, total_cost_twd: 2890000, cash_twd_equiv: 672000, cash_ratio: 0.191, usd_twd_rate: 32.22, twii_close: 23240, sp500_close: 5935, sox_close: 5210 },
    { snapshot_date: "2026-11-11", total_equity_twd: 3558000, total_cost_twd: 2890000, cash_twd_equiv: 672000, cash_ratio: 0.189, usd_twd_rate: 32.25, twii_close: 23410, sp500_close: 5970, sox_close: 5290 },
    { snapshot_date: "2026-11-13", total_equity_twd: 3532000, total_cost_twd: 2890000, cash_twd_equiv: 672000, cash_ratio: 0.190, usd_twd_rate: 32.19, twii_close: 23280, sp500_close: 5940, sox_close: 5230 },
    { snapshot_date: "2026-11-16", total_equity_twd: 3605000, total_cost_twd: 2890000, cash_twd_equiv: 672000, cash_ratio: 0.186, usd_twd_rate: 32.28, twii_close: 23580, sp500_close: 6010, sox_close: 5380 },
    { snapshot_date: "2026-11-18", total_equity_twd: 3648000, total_cost_twd: 2890000, cash_twd_equiv: 672000, cash_ratio: 0.184, usd_twd_rate: 32.30, twii_close: 23720, sp500_close: 6045, sox_close: 5440 },
  ];

  return {
    accounts,
    assets,
    transactions,
    quotes: {},
    daily_snapshots,
    last_quote_fetch_at: 0,
  };
}

export function readLocalDb(): LocalDbSchema {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(LOCAL_DB_PATH)) {
    const seed = createSeedData();
    fs.writeFileSync(LOCAL_DB_PATH, JSON.stringify(seed, null, 2), "utf-8");
    return seed;
  }
  try {
    const raw = fs.readFileSync(LOCAL_DB_PATH, "utf-8");
    return JSON.parse(raw) as LocalDbSchema;
  } catch {
    const seed = createSeedData();
    fs.writeFileSync(LOCAL_DB_PATH, JSON.stringify(seed, null, 2), "utf-8");
    return seed;
  }
}

export function writeLocalDb(db: LocalDbSchema): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${LOCAL_DB_PATH}.${process.pid}.${Date.now()}.${crypto.randomUUID().slice(0, 8)}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), "utf-8");
  fs.renameSync(tmpPath, LOCAL_DB_PATH);
}

export function getStorageMode(): "supabase" | "local" {
  return isSupabaseConfigured() ? "supabase" : "local";
}

function sortTransactionsDesc(txs: Transaction[]): Transaction[] {
  return [...txs].sort((a, b) => {
    if (a.trade_date !== b.trade_date) return b.trade_date.localeCompare(a.trade_date);
    return b.created_at.localeCompare(a.created_at);
  });
}

async function recomputeSupabaseHoldings(
  supabase: NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>,
  userId: string
): Promise<void> {
  const now = new Date().toISOString();
  const { data: allTxs } = await supabase
    .from("transactions")
    .select("*")
    .eq("user_id", userId);

  const normalized = (allTxs ?? []).map((t) => ({
    ...t,
    shares: Number(t.shares),
    price: Number(t.price),
    fee: Number(t.fee),
    fx_rate: Number(t.fx_rate),
  })) as Transaction[];

  const activeHoldings = computeAllHoldings(normalized);

  // Clear stale/closed-out positions (current_shares === 0) and rebuild active summary
  await supabase.from("holdings_summary").delete().eq("user_id", userId);

  if (activeHoldings.length > 0) {
    await supabase.from("holdings_summary").upsert(
      activeHoldings.map((h) => ({ ...h, user_id: userId, updated_at: now })),
      { onConflict: "user_id,account_id,symbol" }
    );
  }
}

export async function loadPortfolioState(): Promise<{
  mode: "supabase" | "local";
  accounts: Account[];
  assets: Record<string, AssetMetadata>;
  transactions: Transaction[];
  daily_snapshots: DailySnapshot[];
}> {
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const [accRes, assetRes, txRes, snapRes] = await Promise.all([
        supabase.from("accounts").select("*").order("created_at", { ascending: true }),
        supabase.from("asset_metadata").select("*"),
        supabase
          .from("transactions")
          .select("*")
          .order("trade_date", { ascending: false })
          .order("created_at", { ascending: false }),
        supabase
          .from("daily_snapshots")
          .select("*")
          .order("snapshot_date", { ascending: false })
          .limit(90),
      ]);

      const assetsMap: Record<string, AssetMetadata> = {};
      for (const a of assetRes.data ?? []) {
        assetsMap[a.symbol] = {
          symbol: a.symbol,
          name: a.name,
          market: a.market,
          currency: a.currency,
          sector_tag: a.sector_tag,
          target_price: a.target_price !== null ? Number(a.target_price) : null,
          stop_loss_price: a.stop_loss_price !== null ? Number(a.stop_loss_price) : null,
          notes: a.notes ?? "",
        };
      }

      const latestSnapshots = [...(snapRes.data ?? [])].reverse().map((s) => ({
        ...s,
        total_equity_twd: Number(s.total_equity_twd),
        total_cost_twd: Number(s.total_cost_twd),
        cash_twd_equiv: Number(s.cash_twd_equiv),
        cash_ratio: Number(s.cash_ratio),
        usd_twd_rate: Number(s.usd_twd_rate),
        net_cash_flow_twd: Number(s.net_cash_flow_twd ?? 0),
        twii_close: s.twii_close !== null ? Number(s.twii_close) : null,
        sp500_close: s.sp500_close !== null ? Number(s.sp500_close) : null,
        sox_close: s.sox_close !== null ? Number(s.sox_close) : null,
      }));

      return {
        mode: "supabase",
        accounts: (accRes.data ?? []).map((a) => ({
          ...a,
          cash_twd: Number(a.cash_twd),
          cash_usd: Number(a.cash_usd),
        })),
        assets: assetsMap,
        transactions: (txRes.data ?? []).map((t) => ({
          ...t,
          shares: Number(t.shares),
          price: Number(t.price),
          fee: Number(t.fee),
          fx_rate: Number(t.fx_rate),
        })),
        daily_snapshots: latestSnapshots,
      };
    }
  }

  const db = readLocalDb();
  return {
    mode: "local",
    accounts: db.accounts,
    assets: db.assets,
    transactions: sortTransactionsDesc(db.transactions),
    daily_snapshots: [...db.daily_snapshots]
      .sort((a, b) => a.snapshot_date.localeCompare(b.snapshot_date))
      .slice(-90),
  };
}

export async function addTransactionsAndRecalculate(
  newTxs: Array<Omit<Transaction, "id" | "created_at">>,
  newAssets?: AssetMetadata[]
): Promise<{ inserted: Transaction[] }> {
  const now = new Date().toISOString();

  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Unauthorized");

      // Ensure every referenced symbol exists in asset_metadata to satisfy FK constraint
      const explicitMap = new Map<string, AssetMetadata>();
      for (const asset of newAssets ?? []) {
        const sym = asset.symbol.toUpperCase().trim();
        explicitMap.set(sym, { ...asset, symbol: sym });
      }

      const defaultAssetMap = new Map<string, AssetMetadata>();
      for (const tx of newTxs) {
        const sym = tx.symbol.toUpperCase().trim();
        if (!explicitMap.has(sym) && !defaultAssetMap.has(sym)) {
          const isTw = sym.endsWith(".TW") || sym.endsWith(".TWO");
          defaultAssetMap.set(sym, {
            symbol: sym,
            name: sym,
            market: isTw ? "TW" : "US",
            currency: isTw ? "TWD" : "USD",
            sector_tag: "Uncategorized",
            target_price: null,
            stop_loss_price: null,
            notes: "",
          });
        }
      }

      if (defaultAssetMap.size > 0) {
        await supabase
          .from("asset_metadata")
          .upsert(Array.from(defaultAssetMap.values()), {
            onConflict: "symbol",
            ignoreDuplicates: true,
          });
      }
      if (explicitMap.size > 0) {
        await supabase
          .from("asset_metadata")
          .upsert(Array.from(explicitMap.values()), { onConflict: "symbol" });
      }

      const payload = newTxs.map((tx) => ({
        ...tx,
        symbol: tx.symbol.toUpperCase().trim(),
        user_id: user.id,
      }));
      const { data: inserted, error } = await supabase
        .from("transactions")
        .insert(payload)
        .select("*");
      if (error) throw error;

      await recomputeSupabaseHoldings(supabase, user.id);

      return { inserted: (inserted ?? []) as Transaction[] };
    }
  }

  const db = readLocalDb();
  if (newAssets) {
    for (const asset of newAssets) {
      const sym = asset.symbol.toUpperCase().trim();
      db.assets[sym] = {
        ...(db.assets[sym] ?? {}),
        ...asset,
        symbol: sym,
      };
    }
  }

  const inserted: Transaction[] = newTxs.map((tx) => {
    const sym = tx.symbol.toUpperCase().trim();
    if (!db.assets[sym]) {
      const isTw = sym.endsWith(".TW") || sym.endsWith(".TWO");
      db.assets[sym] = {
        symbol: sym,
        name: sym,
        market: isTw ? "TW" : "US",
        currency: isTw ? "TWD" : "USD",
        sector_tag: "Uncategorized",
        target_price: null,
        stop_loss_price: null,
        notes: "",
      };
    }
    return {
      ...tx,
      symbol: sym,
      id: `tx-${crypto.randomUUID().slice(0, 8)}`,
      created_at: now,
    };
  });

  db.transactions = sortTransactionsDesc([...inserted, ...db.transactions]);
  writeLocalDb(db);
  return { inserted };
}

export async function confirmPendingTransaction(
  txId: string,
  overrides?: { shares?: number; price?: number; fee?: number; notes?: string }
): Promise<void> {
  const patch: Record<string, unknown> = { status: "CONFIRMED" };
  if (overrides?.shares !== undefined && Number.isFinite(overrides.shares)) {
    patch.shares = overrides.shares;
  }
  if (overrides?.price !== undefined && Number.isFinite(overrides.price)) {
    patch.price = overrides.price;
  }
  if (overrides?.fee !== undefined && Number.isFinite(overrides.fee)) {
    patch.fee = overrides.fee;
  }
  if (overrides?.notes !== undefined) {
    patch.notes = overrides.notes;
  }

  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Unauthorized");
      const { error } = await supabase
        .from("transactions")
        .update(patch)
        .eq("id", txId)
        .eq("user_id", user.id);
      if (error) throw error;
      await recomputeSupabaseHoldings(supabase, user.id);
      return;
    }
  }
  const db = readLocalDb();
  const target = db.transactions.find((t) => t.id === txId);
  if (target) {
    target.status = "CONFIRMED";
    if (overrides?.shares !== undefined && Number.isFinite(overrides.shares)) {
      target.shares = overrides.shares;
    }
    if (overrides?.price !== undefined && Number.isFinite(overrides.price)) {
      target.price = overrides.price;
    }
    if (overrides?.fee !== undefined && Number.isFinite(overrides.fee)) {
      target.fee = overrides.fee;
    }
    if (overrides?.notes !== undefined) {
      target.notes = overrides.notes;
    }
    writeLocalDb(db);
  }
}

export async function updateTransaction(
  txId: string,
  updates: {
    account_id?: string;
    shares?: number;
    price?: number;
    fee?: number;
    fx_rate?: number;
    trade_date?: string;
    notes?: string;
  }
): Promise<void> {
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Unauthorized");
      const { error } = await supabase
        .from("transactions")
        .update(updates)
        .eq("id", txId)
        .eq("user_id", user.id);
      if (error) throw error;
      await recomputeSupabaseHoldings(supabase, user.id);
      return;
    }
  }
  const db = readLocalDb();
  const target = db.transactions.find((t) => t.id === txId);
  if (target) {
    if (updates.account_id) target.account_id = updates.account_id;
    if (updates.shares !== undefined && Number.isFinite(updates.shares)) target.shares = updates.shares;
    if (updates.price !== undefined && Number.isFinite(updates.price)) target.price = updates.price;
    if (updates.fee !== undefined && Number.isFinite(updates.fee)) target.fee = updates.fee;
    if (updates.fx_rate !== undefined && Number.isFinite(updates.fx_rate) && updates.fx_rate > 0) {
      target.fx_rate = updates.fx_rate;
    }
    if (updates.trade_date) target.trade_date = updates.trade_date;
    if (updates.notes !== undefined) target.notes = updates.notes;
    writeLocalDb(db);
  }
}

export async function saveAiBrief(record: Omit<AiBriefRecord, "id" | "created_at">): Promise<AiBriefRecord> {
  const now = new Date().toISOString();
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        const { data } = await supabase
          .from("ai_briefs")
          .insert({
            user_id: user.id,
            content: record.content,
            context_json: { source: record.source, account_id: record.account_id },
          })
          .select("*")
          .single();
        if (data) {
          return {
            id: data.id,
            content: data.content,
            source: record.source,
            account_id: record.account_id,
            created_at: data.created_at,
          };
        }
      }
    }
  }
  const db = readLocalDb();
  const saved: AiBriefRecord = {
    id: `brief-${crypto.randomUUID().slice(0, 8)}`,
    ...record,
    created_at: now,
  };
  db.ai_briefs = [saved, ...(db.ai_briefs ?? [])].slice(0, 20);
  writeLocalDb(db);
  return saved;
}

export async function loadAiBriefs(): Promise<AiBriefRecord[]> {
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const { data } = await supabase
        .from("ai_briefs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(10);
      return (data ?? []).map((row) => ({
        id: row.id,
        content: row.content,
        source: (row.context_json?.source as AiBriefRecord["source"]) || "GEMINI_API",
        account_id: String(row.context_json?.account_id || "ALL"),
        created_at: row.created_at,
      }));
    }
  }
  const db = readLocalDb();
  return db.ai_briefs ?? [];
}

export async function deleteTransaction(txId: string): Promise<void> {
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Unauthorized");
      const { error } = await supabase
        .from("transactions")
        .delete()
        .eq("id", txId)
        .eq("user_id", user.id);
      if (error) throw error;
      await recomputeSupabaseHoldings(supabase, user.id);
      return;
    }
  }
  const db = readLocalDb();
  db.transactions = db.transactions.filter((t) => t.id !== txId);
  writeLocalDb(db);
}

export async function updateAccountCash(
  accountId: string,
  cashTwd: number,
  cashUsd: number,
  opts?: { externalFlow?: boolean; usdTwdRate?: number; note?: string }
): Promise<{ account: Account; cashFlow: CashFlow | null } | null> {
  const now = new Date().toISOString();
  const fx = opts?.usdTwdRate && opts.usdTwdRate > 0 ? opts.usdTwdRate : 32;

  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Unauthorized");

      const { data: prev, error: prevErr } = await supabase
        .from("accounts")
        .select("cash_twd, cash_usd")
        .eq("id", accountId)
        .single();
      if (prevErr) throw prevErr;

      const { data, error } = await supabase
        .from("accounts")
        .update({ cash_twd: cashTwd, cash_usd: cashUsd, updated_at: now })
        .eq("id", accountId)
        .select("*")
        .single();
      if (error) throw error;

      let cashFlow: CashFlow | null = null;
      if (opts?.externalFlow) {
        const delta = computeCashFlowDelta({
          prevTwd: Number(prev.cash_twd),
          prevUsd: Number(prev.cash_usd),
          nextTwd: cashTwd,
          nextUsd: cashUsd,
          usdTwdRate: fx,
        });
        if (Math.abs(delta.amount_twd_equiv) >= 0.01) {
          const { data: cf, error: cfErr } = await supabase
            .from("cash_flows")
            .insert({
              user_id: user.id,
              account_id: accountId,
              flow_date: taipeiDateString(),
              ...delta,
              fx_rate: fx,
              note: opts.note ?? (delta.amount_twd_equiv > 0 ? "入金" : "出金"),
            })
            .select("*")
            .single();
          if (cfErr) throw cfErr;
          cashFlow = cf as CashFlow;
        }
      }
      return { account: data as Account, cashFlow };
    }
  }

  const db = readLocalDb();
  const acc = db.accounts.find((a) => a.id === accountId);
  if (!acc) return null;

  let cashFlow: CashFlow | null = null;
  if (opts?.externalFlow) {
    const delta = computeCashFlowDelta({
      prevTwd: acc.cash_twd,
      prevUsd: acc.cash_usd,
      nextTwd: cashTwd,
      nextUsd: cashUsd,
      usdTwdRate: fx,
    });
    if (Math.abs(delta.amount_twd_equiv) >= 0.01) {
      cashFlow = {
        id: `cf-${crypto.randomUUID().slice(0, 8)}`,
        account_id: accountId,
        flow_date: taipeiDateString(),
        ...delta,
        fx_rate: fx,
        note: opts.note ?? (delta.amount_twd_equiv > 0 ? "入金" : "出金"),
        created_at: now,
      };
      db.cash_flows = [...(db.cash_flows ?? []), cashFlow];
    }
  }

  acc.cash_twd = cashTwd;
  acc.cash_usd = cashUsd;
  acc.updated_at = now;
  writeLocalDb(db);
  return { account: acc, cashFlow };
}

export async function loadCashFlows(): Promise<CashFlow[]> {
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const { data } = await supabase
        .from("cash_flows")
        .select("*")
        .order("flow_date", { ascending: false })
        .limit(500);
      return (data ?? []).map((r) => ({
        ...r,
        amount_twd: Number(r.amount_twd),
        amount_usd: Number(r.amount_usd),
        fx_rate: Number(r.fx_rate),
        amount_twd_equiv: Number(r.amount_twd_equiv),
      })) as CashFlow[];
    }
  }
  return readLocalDb().cash_flows ?? [];
}

/** Insert or overwrite the snapshot for snapshot_date (one row per Taipei day). */
export async function upsertDailySnapshot(snap: DailySnapshot): Promise<void> {
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Unauthorized");
      const { error } = await supabase
        .from("daily_snapshots")
        .upsert({ ...snap, user_id: user.id }, { onConflict: "snapshot_date,user_id" });
      if (error) throw error;
      return;
    }
  }
  const db = readLocalDb();
  const others = db.daily_snapshots.filter((s) => s.snapshot_date !== snap.snapshot_date);
  db.daily_snapshots = [...others, snap].sort((a, b) =>
    a.snapshot_date.localeCompare(b.snapshot_date)
  );
  writeLocalDb(db);
}

export async function createAccount(input: {
  name: string;
  broker: string;
  market_scope: "TW" | "US" | "MULTI";
  cash_twd: number;
  cash_usd: number;
}): Promise<Account> {
  const now = new Date().toISOString();
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Unauthorized");
      const { data, error } = await supabase
        .from("accounts")
        .insert({ ...input, user_id: user.id })
        .select("*")
        .single();
      if (error) throw new Error(`${error.message}${error.code ? ` (${error.code})` : ""}`);
      return data as Account;
    }
  }
  const db = readLocalDb();
  const acc: Account = {
    id: `acc-${crypto.randomUUID().slice(0, 8)}`,
    ...input,
    updated_at: now,
  };
  db.accounts.push(acc);
  writeLocalDb(db);
  return acc;
}

export async function upsertAssetMetadata(meta: AssetMetadata): Promise<AssetMetadata> {
  const normalized: AssetMetadata = {
    ...meta,
    symbol: meta.symbol.toUpperCase().trim(),
  };
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      await supabase.from("asset_metadata").upsert(normalized, { onConflict: "symbol" });
      return normalized;
    }
  }
  const db = readLocalDb();
  db.assets[normalized.symbol] = normalized;
  writeLocalDb(db);
  return normalized;
}
