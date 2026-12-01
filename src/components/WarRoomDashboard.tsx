"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Plus,
  Sparkles,
  BarChart3,
  Briefcase,
  History,
  Trash2,
  Pencil,
  Search,
  LayoutGrid,
  Table2,
  AlertCircle,
  RefreshCw,
  CheckCircle2,
  Sliders,
  Calculator,
  Layers,
} from "lucide-react";
import type {
  Account,
  AiBriefRecord,
  DailySnapshot,
  MacroIndicator,
  PortfolioSummary,
  PositionValuation,
  Transaction,
} from "@/types/portfolio";
import type { AdrPremiumResult } from "@/lib/quant";
import { createSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { StickyMacroBar } from "./StickyMacroBar";
import { PositionCard } from "./PositionCard";
import { HoldingsTable } from "./HoldingsTable";
import { PerformanceChart } from "./PerformanceChart";
import { ExposureRailCard, QuantMetricsPanel, StressTestPanel } from "./QuantPanels";
import { PositionSizerPanel } from "./PositionSizerPanel";
import {
  AiBriefModal,
  AssetTargetModal,
  CashAccountsModal,
  EditTransactionModal,
  ImportTransactionModal,
  PendingDividendsModal,
  ReconcileModal,
} from "./QuickModals";
import { formatPct, formatTwd, pnlTextColor } from "./format";

interface ApiPayload {
  mode: "supabase" | "local";
  geminiConfigured: boolean;
  accounts: Account[];
  summary: PortfolioSummary;
  macro: MacroIndicator[];
  adrPremium: AdrPremiumResult | null;
  dailySnapshots: DailySnapshot[];
  pendingTransactions: Transaction[];
  recentTransactions: Transaction[];
  quoteMeta: {
    cached: boolean;
    health: "LIVE" | "CACHED" | "OFFLINE_FALLBACK";
    lastUpdatedAt: string;
    cooldownRemainingSec: number;
  };
}

export function WarRoomDashboard() {
  const [data, setData] = useState<ApiPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  // Display preferences (persisted in localStorage across commute sessions)
  const [twConvention, setTwConvention] = useState(true);
  const [desktopView, setDesktopView] = useState<"TABLE" | "CARDS">("TABLE");
  const [proLayout, setProLayout] = useState(true);
  const [toolSubTab, setToolSubTab] = useState<"PERF" | "STRESS" | "SIZER">("PERF");
  const [capturingSnapshot, setCapturingSnapshot] = useState(false);
  const [seedingAccounts, setSeedingAccounts] = useState(false);

  useEffect(() => {
    try {
      const savedTw = window.localStorage.getItem("wr_tw_convention");
      if (savedTw !== null) setTwConvention(savedTw === "1");
      const savedView = window.localStorage.getItem("wr_desktop_view");
      if (savedView === "TABLE" || savedView === "CARDS") setDesktopView(savedView);
      const savedPro = window.localStorage.getItem("wr_pro_layout");
      if (savedPro !== null) setProLayout(savedPro === "1");
    } catch {
      // Ignore storage restrictions in private mode
    }
  }, []);

  // Filters & active tab
  const [activeTab, setActiveTab] = useState<"POSITIONS" | "ANALYTICS" | "LEDGER">("POSITIONS");
  const [selectedAccountId, setSelectedAccountId] = useState<string>("ALL");
  const [selectedMarket, setSelectedMarket] = useState<"ALL" | "TW" | "US">("ALL");
  const [selectedSector, setSelectedSector] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  // Modals
  const [showImportModal, setShowImportModal] = useState(false);
  const [showCashModal, setShowCashModal] = useState(false);
  const [showPendingModal, setShowPendingModal] = useState(false);
  const [reconcileTarget, setReconcileTarget] = useState<PositionValuation | null>(null);
  const [editTarget, setEditTarget] = useState<PositionValuation | null>(null);
  const [editTxTarget, setEditTxTarget] = useState<Transaction | null>(null);

  // AI Brief state
  const [showBriefModal, setShowBriefModal] = useState(false);
  const [briefText, setBriefText] = useState<string | null>(null);
  const [briefSource, setBriefSource] = useState<AiBriefRecord["source"] | null>(null);
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);
  const [briefScopeLabel, setBriefScopeLabel] = useState<string>("全部帳戶");

  const showToast = useCallback((msg?: string) => {
    if (!msg) return;
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const fetchPortfolio = useCallback(
    async (opts?: { force?: boolean; accountId?: string }) => {
      const accParam = opts?.accountId ?? selectedAccountId;
      const params = new URLSearchParams();
      if (opts?.force) params.set("force", "1");
      if (accParam && accParam !== "ALL") params.set("accountId", accParam);

      try {
        if (opts?.force) setRefreshing(true);
        setLoadError(null);
        const res = await fetch(`/api/portfolio?${params.toString()}`, { cache: "no-store" });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json?.error || `伺服器回應錯誤 (${res.status})`);
        }
        const payload = json as ApiPayload;
        setData(payload);
        if (payload.quoteMeta?.cooldownRemainingSec > 0) {
          setCooldownSec(payload.quoteMeta.cooldownRemainingSec);
        } else if (opts?.force) {
          setCooldownSec(30);
        }
      } catch (err) {
        console.error("Failed to fetch portfolio:", err);
        setLoadError(err instanceof Error ? err.message : "無法載入投資組合資料");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [selectedAccountId]
  );

  useEffect(() => {
    fetchPortfolio({ accountId: selectedAccountId });
  }, [selectedAccountId, fetchPortfolio]);

  // Load latest persisted brief (supports Antigravity / Claude Code Skill saved briefs)
  useEffect(() => {
    fetch("/api/brief", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        const latest = json?.briefs?.[0] as AiBriefRecord | undefined;
        if (latest && latest.content) {
          setBriefText(latest.content);
          setBriefSource(latest.source);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = setInterval(() => {
      setCooldownSec((c) => Math.max(0, c - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSec]);

  const currentScopeLabel = useMemo(() => {
    if (selectedAccountId === "ALL" || !data) return "全部帳戶";
    return data.accounts.find((a) => a.id === selectedAccountId)?.name ?? "單一帳戶";
  }, [selectedAccountId, data]);

  async function triggerAiBrief(openModal = false) {
    if (openModal) setShowBriefModal(true);
    setBriefLoading(true);
    setBriefError(null);
    setBriefScopeLabel(currentScopeLabel);
    try {
      const res = await fetch("/api/brief", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId: selectedAccountId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "簡報生成失敗");
      setBriefText(json.brief);
      if (json.record?.source) setBriefSource(json.record.source);
    } catch (err) {
      setBriefError(err instanceof Error ? err.message : "簡報生成失敗");
    } finally {
      setBriefLoading(false);
    }
  }

  async function handleCaptureSnapshotNow() {
    setCapturingSnapshot(true);
    try {
      const res = await fetch("/api/snapshot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force: false }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "快照寫入失敗");
      showToast(`已記錄今日 (${json.snapshot?.snapshot_date}) 淨值快照`);
      fetchPortfolio();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "快照寫入失敗");
    } finally {
      setCapturingSnapshot(false);
    }
  }

  async function handleSeedDefaultAccounts() {
    setSeedingAccounts(true);
    try {
      const defaults: Array<{ name: string; broker: string; market_scope: "TW" | "US" | "MULTI" }> = [
        { name: "元大台股", broker: "Yuanta", market_scope: "TW" },
        { name: "永豐複委託", broker: "SinoPac", market_scope: "US" },
        { name: "IBKR 美股", broker: "IBKR", market_scope: "US" },
      ];
      for (const item of defaults) {
        await fetch("/api/accounts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...item, cash_twd: 0, cash_usd: 0 }),
        });
      }
      showToast("已建立預設台美股券商帳戶，現在可開始匯入持倉或更新現金！");
      fetchPortfolio();
    } catch {
      showToast("建立預設帳戶失敗，請稍後再試");
    } finally {
      setSeedingAccounts(false);
    }
  }

  async function handleSignOut() {
    if (!isSupabaseConfigured()) return;
    try {
      const supabase = createSupabaseBrowserClient();
      await supabase.auth.signOut();
      window.location.href = "/login";
    } catch {
      window.location.href = "/login";
    }
  }

  async function handleDeleteTx(tx: Transaction) {
    const confirmed = window.confirm(
      `確定要刪除這筆交易紀錄嗎？\n${tx.trade_date} · ${tx.symbol} (${tx.action}) ${tx.shares} 股 @ ${tx.price}\n刪除後將自動重算持股成本與損益。`
    );
    if (!confirmed) return;

    try {
      const res = await fetch(`/api/transactions?id=${encodeURIComponent(tx.id)}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "刪除失敗");
      showToast(`已刪除 ${tx.symbol} (${tx.action}) 交易紀錄`);
      fetchPortfolio();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "刪除交易失敗");
    }
  }

  const sectorOptions = useMemo(() => {
    if (!data) return [];
    return Array.from(new Set(data.summary.positions.map((p) => p.sector_tag))).sort();
  }, [data]);

  useEffect(() => {
    if (selectedSector !== "ALL" && !sectorOptions.includes(selectedSector)) {
      setSelectedSector("ALL");
    }
  }, [sectorOptions, selectedSector]);

  const filteredPositions = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    return data.summary.positions.filter((p) => {
      if (selectedMarket !== "ALL" && p.market !== selectedMarket) return false;
      if (selectedSector !== "ALL" && p.sector_tag !== selectedSector) return false;
      if (q) {
        const hay = `${p.symbol} ${p.name} ${p.sector_tag} ${p.account_name}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data, selectedMarket, selectedSector, searchQuery]);

  if (loading && !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#090d16] text-sm text-slate-400">
        載入個人投資戰情室中...
      </div>
    );
  }

  if (loadError && !data) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#090d16] px-4 text-center">
        <AlertCircle className="h-10 w-10 text-rose-400" />
        <h2 className="text-base font-bold text-white">無法載入投資戰情室</h2>
        <p className="max-w-md text-xs text-slate-400">{loadError}</p>
        <button
          onClick={() => fetchPortfolio()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400"
        >
          <RefreshCw className="h-3.5 w-3.5" /> 重新載入
        </button>
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="min-h-screen bg-[#090d16] pb-32 md:pb-10">
      <StickyMacroBar
        macro={data.macro}
        summary={data.summary}
        mode={data.mode}
        quoteHealth={data.quoteMeta.health}
        twConvention={twConvention}
        onToggleTwConvention={() =>
          setTwConvention((v) => {
            const next = !v;
            try {
              window.localStorage.setItem("wr_tw_convention", next ? "1" : "0");
            } catch {}
            return next;
          })
        }
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        lastUpdatedAt={data.quoteMeta.lastUpdatedAt}
        refreshing={refreshing}
        cooldownSec={cooldownSec}
        pendingCount={data.pendingTransactions.length}
        onForceRefresh={() => fetchPortfolio({ force: true })}
        onOpenCashModal={() => setShowCashModal(true)}
        onOpenPendingModal={() => setShowPendingModal(true)}
        onOpenImportModal={() => setShowImportModal(true)}
        onTriggerAiBrief={() => triggerAiBrief(true)}
        onSignOut={data.mode === "supabase" ? handleSignOut : undefined}
      />

      {/* Toast Feedback */}
      {toast && (
        <div className="fixed right-4 top-24 z-50 flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-[#0f172a] px-3.5 py-2.5 text-xs font-medium text-emerald-300 shadow-2xl">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* Non-fatal inline error banner if refresh failed while stale data exists */}
      {loadError && (
        <div className="mx-auto max-w-[1440px] px-3 pt-3 sm:px-5">
          <div className="flex items-center justify-between rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            <span>更新資料時發生錯誤：{loadError}</span>
            <button
              onClick={() => fetchPortfolio()}
              className="rounded-lg bg-rose-500/20 px-2.5 py-1 font-semibold hover:bg-rose-500/30"
            >
              重試
            </button>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-[1440px] space-y-4 px-3 pt-3 sm:px-5">
        {/* Cloud First-Login Onboarding Card when zero accounts exist */}
        {data.accounts.length === 0 && (
          <section className="rounded-2xl border border-sky-500/40 bg-gradient-to-r from-sky-500/10 via-indigo-500/10 to-slate-900 p-4 sm:p-5">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-sm font-bold text-white">
                  歡迎進入雲端正式戰情室！請先建立券商帳戶以開始記帳
                </h2>
                <p className="mt-1 text-xs text-slate-300">
                  可一鍵建立常用台美股三帳戶（元大台股、永豐複委託、IBKR 美股），或自訂你的券商帳戶與初始現金餘額。
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={handleSeedDefaultAccounts}
                  disabled={seedingAccounts}
                  className="rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
                >
                  {seedingAccounts ? "建立中..." : "一鍵建立預設台美股帳戶"}
                </button>
                <button
                  onClick={() => setShowCashModal(true)}
                  className="rounded-xl border border-slate-700 bg-[#111827] px-3.5 py-2 text-xs font-semibold text-white hover:border-sky-500/50"
                >
                  自訂新增帳戶
                </button>
              </div>
            </div>
          </section>
        )}

        {/* Institutional KPI Strip (scrolls naturally on mobile, 5-col grid on desktop) */}
        <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
          <div className="col-span-2 rounded-2xl border border-slate-800/90 bg-[#111827] p-3.5 sm:col-span-1">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>總資產淨值 ({currentScopeLabel})</span>
              <span className="tabular-nums text-[10px] text-slate-500">
                FX {data.summary.usd_twd_rate.toFixed(2)}
              </span>
            </div>
            <div className="tabular-nums mt-1 text-2xl font-bold tracking-tight text-white">
              {formatTwd(data.summary.total_equity_twd)}
            </div>
            <div className="tabular-nums mt-0.5 text-[11px] text-slate-400">
              股票 {formatTwd(data.summary.total_stock_value_twd)}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800/90 bg-[#111827] p-3.5">
            <div className="text-[11px] text-slate-400">今日損益 (TWD)</div>
            <div
              className={`tabular-nums mt-1 text-lg font-bold ${pnlTextColor(data.summary.today_pnl_twd, twConvention)}`}
            >
              {formatTwd(data.summary.today_pnl_twd, true)}
            </div>
            <div
              className={`tabular-nums text-xs font-semibold ${pnlTextColor(data.summary.today_pnl_pct, twConvention)}`}
            >
              {formatPct(data.summary.today_pnl_pct)}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800/90 bg-[#111827] p-3.5">
            <div className="text-[11px] text-slate-400">未實現總損益</div>
            <div
              className={`tabular-nums mt-1 text-lg font-bold ${pnlTextColor(data.summary.unrealized_pnl_twd, twConvention)}`}
            >
              {formatTwd(data.summary.unrealized_pnl_twd, true)}
            </div>
            <div
              className={`tabular-nums text-xs font-semibold ${pnlTextColor(data.summary.unrealized_pnl_pct, twConvention)}`}
            >
              {formatPct(data.summary.unrealized_pnl_pct)}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800/90 bg-[#111827] p-3.5">
            <div className="text-[11px] text-slate-400">已實現損益 / 累積股利</div>
            <div
              className={`tabular-nums mt-1 text-base font-bold ${pnlTextColor(data.summary.total_realized_pnl_twd, twConvention)}`}
            >
              {formatTwd(data.summary.total_realized_pnl_twd, true)}
            </div>
            <div className="tabular-nums mt-0.5 text-[11px] text-amber-300">
              股利入帳 {formatTwd(data.summary.total_dividends_twd)}
            </div>
          </div>

          <button
            onClick={() => setShowCashModal(true)}
            className="rounded-2xl border border-slate-800/90 bg-[#111827] p-3.5 text-left transition hover:border-sky-500/40"
          >
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>持股 / 現金水位</span>
              <span className="tabular-nums font-semibold text-sky-400">
                {data.summary.invested_ratio_pct}%
              </span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-500 to-indigo-400 transition-all"
                style={{
                  width: `${Math.min(100, Math.max(0, data.summary.invested_ratio_pct))}%`,
                }}
              />
            </div>
            <div className="tabular-nums mt-1.5 text-[11px] text-slate-400">
              現金 {data.summary.cash_ratio_pct}% ({formatTwd(data.summary.total_cash_twd)})
            </div>
          </button>
        </section>

        {/* Account Filter Pills */}
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <button
            onClick={() => setSelectedAccountId("ALL")}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              selectedAccountId === "ALL"
                ? "bg-sky-500 text-slate-950"
                : "border border-slate-800 bg-[#111827] text-slate-300 hover:border-slate-700"
            }`}
          >
            全部帳戶
          </button>
          {data.accounts.map((acc) => (
            <button
              key={acc.id}
              onClick={() => setSelectedAccountId(acc.id)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                selectedAccountId === acc.id
                  ? "bg-sky-500 font-semibold text-slate-950"
                  : "border border-slate-800 bg-[#111827] text-slate-300 hover:border-slate-700"
              }`}
            >
              {acc.name}
            </button>
          ))}
        </div>

        {/* TAB 1: POSITIONS — Desktop Multi-Pane War Room */}
        {activeTab === "POSITIONS" && (
          <div className="grid gap-4 lg:grid-cols-12">
            {/* Main Holdings Workspace */}
            <div className={proLayout ? "space-y-3 lg:col-span-8 xl:col-span-9" : "space-y-3 lg:col-span-12"}>
              {/* Filter Bar + Search + Table/Card Toggle */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
                  {(["ALL", "TW", "US"] as const).map((mkt) => (
                    <button
                      key={mkt}
                      onClick={() => setSelectedMarket(mkt)}
                      className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition ${
                        selectedMarket === mkt
                          ? "bg-slate-700 text-white"
                          : "bg-[#111827] text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {mkt === "ALL" ? "全市場" : mkt === "TW" ? "台股 TW" : "美股 US"}
                    </button>
                  ))}
                  <span className="mx-1 h-4 w-px bg-slate-800" />
                  <button
                    onClick={() => setSelectedSector("ALL")}
                    className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-medium ${
                      selectedSector === "ALL"
                        ? "bg-indigo-500/20 text-indigo-300"
                        : "bg-[#111827] text-slate-400"
                    }`}
                  >
                    全產業
                  </button>
                  {sectorOptions.map((sec) => (
                    <button
                      key={sec}
                      onClick={() => setSelectedSector(sec)}
                      className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-medium ${
                        selectedSector === sec
                          ? "bg-indigo-500/20 text-indigo-300"
                          : "bg-[#111827] text-slate-400"
                      }`}
                    >
                      {sec}
                    </button>
                  ))}
                </div>

                <div className="flex w-full items-center gap-2 sm:w-auto">
                  <div className="relative flex-1 sm:w-48">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                    <input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="搜尋代號 / 名稱..."
                      className="w-full rounded-xl border border-slate-800 bg-[#111827] py-1.5 pl-8 pr-3 text-xs text-white outline-none focus:border-sky-500"
                    />
                  </div>
                  <div className="hidden items-center rounded-xl border border-slate-800 bg-[#111827] p-0.5 md:flex">
                    <button
                      onClick={() => {
                        setDesktopView("TABLE");
                        try {
                          window.localStorage.setItem("wr_desktop_view", "TABLE");
                        } catch {}
                      }}
                      className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium ${
                        desktopView === "TABLE"
                          ? "bg-sky-500/20 text-sky-300"
                          : "text-slate-400 hover:text-white"
                      }`}
                      title="高密度表格檢視"
                    >
                      <Table2 className="h-3.5 w-3.5" /> 表格
                    </button>
                    <button
                      onClick={() => {
                        setDesktopView("CARDS");
                        try {
                          window.localStorage.setItem("wr_desktop_view", "CARDS");
                        } catch {}
                      }}
                      className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium ${
                        desktopView === "CARDS"
                          ? "bg-sky-500/20 text-sky-300"
                          : "text-slate-400 hover:text-white"
                      }`}
                      title="卡片檢視"
                    >
                      <LayoutGrid className="h-3.5 w-3.5" /> 卡片
                    </button>
                  </div>
                  <button
                    onClick={() =>
                      setProLayout((v) => {
                        const next = !v;
                        try {
                          window.localStorage.setItem("wr_pro_layout", next ? "1" : "0");
                        } catch {}
                        return next;
                      })
                    }
                    className={`hidden items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition lg:inline-flex ${
                      proLayout
                        ? "border-indigo-500/40 bg-indigo-500/15 text-indigo-300"
                        : "border-slate-800 bg-[#111827] text-slate-400 hover:text-white"
                    }`}
                    title="切換日常精簡視圖 / 專業雙欄戰情工作台"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    {proLayout ? "專業雙欄" : "精簡模式"}
                  </button>
                </div>
              </div>

              {/* Desktop Table View */}
              {filteredPositions.length > 0 && desktopView === "TABLE" && (
                <div className="hidden md:block">
                  <HoldingsTable
                    positions={filteredPositions}
                    usdTwdRate={data.summary.usd_twd_rate}
                    twConvention={twConvention}
                    onReconcile={setReconcileTarget}
                    onEditTarget={setEditTarget}
                  />
                </div>
              )}

              {/* Card View (always on mobile; optional on desktop) */}
              {filteredPositions.length > 0 && (
                <div
                  className={
                    desktopView === "CARDS"
                      ? "grid gap-2.5 sm:grid-cols-2"
                      : "grid gap-2.5 sm:grid-cols-2 md:hidden"
                  }
                >
                  {filteredPositions.map((pos) => (
                    <PositionCard
                      key={`${pos.account_id}-${pos.symbol}`}
                      position={pos}
                      twConvention={twConvention}
                      onReconcile={setReconcileTarget}
                      onEditTarget={setEditTarget}
                    />
                  ))}
                </div>
              )}

              {filteredPositions.length === 0 && (
                <div className="rounded-2xl border border-slate-800 bg-[#111827] p-8 text-center text-sm text-slate-400">
                  目前篩選條件下無持倉，點擊「快速記帳」新增第一筆交易。
                </div>
              )}
            </div>

            {/* Desktop Right Intelligence Rail (shown in Pro Layout) */}
            {proLayout && (
              <aside className="hidden space-y-3 lg:col-span-4 lg:block xl:col-span-3">
                {/* Integrated AI War Room Panel */}
                <div className="rounded-2xl border border-sky-500/30 bg-[#111827] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="flex items-center gap-1.5 text-sm font-bold text-white">
                        <Sparkles className="h-4 w-4 text-sky-400" />
                        AI 量化戰情幕僚
                      </h3>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-400">
                        <span>範圍：{currentScopeLabel}</span>
                        {briefSource && (
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] text-sky-300">
                            {briefSource === "AGENT_SKILL"
                              ? "Desktop Agent Skill"
                              : briefSource === "GEMINI_API"
                                ? "Gemini 2.5"
                                : "量化規則"}
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      onClick={() => triggerAiBrief(false)}
                      disabled={briefLoading}
                      className="rounded-lg bg-sky-500/20 px-2.5 py-1 text-[11px] font-semibold text-sky-300 transition hover:bg-sky-500/30 disabled:opacity-50"
                    >
                      {briefLoading ? "分析中..." : briefText ? "重新分析" : "生成簡報"}
                    </button>
                  </div>

                  {briefError && (
                    <div className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
                      {briefError}
                    </div>
                  )}

                  {briefText ? (
                    <div className="mt-3 max-h-80 overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-800 bg-[#0d1322] p-3 text-xs leading-relaxed text-slate-200">
                      {briefText}
                    </div>
                  ) : (
                    <p className="mt-3 rounded-xl border border-slate-800/80 bg-[#0d1322] p-3 text-xs leading-relaxed text-slate-400">
                      點擊「生成簡報」，或於電腦版使用 Antigravity / Claude Code 執行 <code>wealth-war-room</code> Skill 結合即時新聞查證並回寫簡報。
                    </p>
                  )}
                </div>

                {/* Sector & Currency Exposure */}
                <ExposureRailCard summary={data.summary} />

                {/* Compact Quant Risk & ADR Premium Cards */}
                <QuantMetricsPanel
                  summary={data.summary}
                  snapshots={data.dailySnapshots}
                  macro={data.macro}
                  adrPremium={data.adrPremium}
                  twConvention={twConvention}
                  compact
                />
              </aside>
            )}
          </div>
        )}

        {/* TAB 2: ADVANCED TOOLS (Clean 3 Sub-Tabs: Performance/Risk | Stress Test | Position Sizer) */}
        {activeTab === "ANALYTICS" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-800 bg-[#111827] p-1.5">
              <button
                onClick={() => setToolSubTab("PERF")}
                className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  toolSubTab === "PERF"
                    ? "bg-sky-500/20 text-sky-300"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                <BarChart3 className="h-3.5 w-3.5" />
                績效曲線與風控指標
              </button>
              <button
                onClick={() => setToolSubTab("STRESS")}
                className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  toolSubTab === "STRESS"
                    ? "bg-sky-500/20 text-sky-300"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                <Sliders className="h-3.5 w-3.5" />
                情境壓力測試
              </button>
              <button
                onClick={() => setToolSubTab("SIZER")}
                className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  toolSubTab === "SIZER"
                    ? "bg-sky-500/20 text-sky-300"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                <Calculator className="h-3.5 w-3.5" />
                下單前倉位試算 (R:R)
              </button>
            </div>

            {toolSubTab === "PERF" && (
              <div className="space-y-4">
                <PerformanceChart
                  snapshots={data.dailySnapshots}
                  positions={data.summary.positions}
                  onCaptureSnapshot={handleCaptureSnapshotNow}
                  capturingSnapshot={capturingSnapshot}
                />
                <QuantMetricsPanel
                  summary={data.summary}
                  snapshots={data.dailySnapshots}
                  macro={data.macro}
                  adrPremium={data.adrPremium}
                  twConvention={twConvention}
                />
              </div>
            )}

            {toolSubTab === "STRESS" && (
              <StressTestPanel summary={data.summary} twConvention={twConvention} />
            )}

            {toolSubTab === "SIZER" && (
              <PositionSizerPanel
                accounts={data.accounts}
                summary={data.summary}
                onCreateOrderSuccess={() => {
                  showToast("已將試算單寫入交易流水帳");
                  fetchPortfolio();
                }}
              />
            )}
          </div>
        )}

        {/* TAB 3: TRANSACTION LEDGER */}
        {activeTab === "LEDGER" && (
          <div className="rounded-2xl border border-slate-800 bg-[#111827] p-4">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  交易流水帳 (SSOT) · {currentScopeLabel}
                </h3>
                <p className="text-[11px] text-slate-400">
                  依交易日期由新到舊排序（共顯示 {data.recentTransactions.length} 筆）
                </p>
              </div>
              <button
                onClick={() => setShowImportModal(true)}
                className="flex items-center gap-1 rounded-lg bg-sky-500/20 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/30"
              >
                <Plus className="h-3.5 w-3.5" /> 新增 / 匯入
              </button>
            </div>
            <div className="space-y-2">
              {data.recentTransactions.map((tx) => {
                const accName =
                  data.accounts.find((a) => a.id === tx.account_id)?.name ?? "帳戶";
                return (
                  <div
                    key={tx.id}
                    className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-[#0d1322] px-3 py-2.5 text-xs"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-white">{tx.symbol}</span>
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-sky-300">
                          {tx.action}
                        </span>
                        <span className="text-[10px] text-slate-400">{accName}</span>
                        {tx.status === "PENDING_CONFIRM" && (
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                            待確認
                          </span>
                        )}
                      </div>
                      <div className="tabular-nums mt-0.5 text-slate-400">
                        {tx.trade_date} ·{" "}
                        {tx.action === "SPLIT"
                          ? `分割倍數 ${tx.price}x`
                          : `${tx.shares} 股 @ ${tx.price} (費 ${tx.fee})`}
                        {tx.notes ? ` · ${tx.notes}` : ""}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => setEditTxTarget(tx)}
                        className="p-1.5 text-slate-500 transition hover:text-sky-400"
                        title="編輯交易"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => handleDeleteTx(tx)}
                        className="p-1.5 text-slate-500 transition hover:text-rose-400"
                        title="刪除交易"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
              {data.recentTransactions.length === 0 && (
                <p className="py-6 text-center text-xs text-slate-500">此帳戶尚無交易紀錄。</p>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Mobile/Tablet Floating Action Button: On-Demand AI Morning Brief (hidden on lg+ where right rail exists) */}
      <button
        onClick={() => triggerAiBrief(true)}
        className="fixed bottom-20 right-4 z-40 flex h-12 items-center gap-2 rounded-full bg-gradient-to-r from-sky-500 to-indigo-500 px-4 text-xs font-bold text-white shadow-lg shadow-sky-500/25 transition hover:scale-105 active:scale-95 md:bottom-6 lg:hidden"
      >
        <Sparkles className="h-4 w-4" />
        <span>AI 戰情簡報</span>
      </button>

      {/* Mobile-Only Thumb Bottom Navigation (hidden on md+) */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 border-t border-slate-800/90 bg-[#090d16]/95 backdrop-blur-md md:hidden">
        <div className="mx-auto grid max-w-md grid-cols-4 py-2 text-[11px]">
          <button
            onClick={() => setActiveTab("POSITIONS")}
            className={`flex flex-col items-center gap-1 ${
              activeTab === "POSITIONS" ? "text-sky-400" : "text-slate-400"
            }`}
          >
            <Briefcase className="h-5 w-5" />
            <span>持倉看盤</span>
          </button>
          <button
            onClick={() => setActiveTab("ANALYTICS")}
            className={`flex flex-col items-center gap-1 ${
              activeTab === "ANALYTICS" ? "text-sky-400" : "text-slate-400"
            }`}
          >
            <BarChart3 className="h-5 w-5" />
            <span>績效量化</span>
          </button>
          <button
            onClick={() => setActiveTab("LEDGER")}
            className={`flex flex-col items-center gap-1 ${
              activeTab === "LEDGER" ? "text-sky-400" : "text-slate-400"
            }`}
          >
            <History className="h-5 w-5" />
            <span>流水帳</span>
          </button>
          <button
            onClick={() => setShowImportModal(true)}
            className="flex flex-col items-center gap-1 text-emerald-400"
          >
            <Plus className="h-5 w-5" />
            <span>快速記帳</span>
          </button>
        </div>
      </nav>

      {/* Modals */}
      {showImportModal && (
        <ImportTransactionModal
          accounts={data.accounts}
          defaultAccountId={selectedAccountId}
          usdTwdRate={data.summary.usd_twd_rate}
          geminiConfigured={data.geminiConfigured}
          onClose={() => setShowImportModal(false)}
          onRequestCreateAccount={() => {
            setShowImportModal(false);
            setShowCashModal(true);
          }}
          onSuccess={(msg) => {
            showToast(msg);
            fetchPortfolio();
          }}
        />
      )}

      {showCashModal && (
        <CashAccountsModal
          accounts={data.accounts}
          usdTwdRate={data.summary.usd_twd_rate}
          onClose={() => setShowCashModal(false)}
          onSuccess={(msg) => {
            showToast(msg);
            fetchPortfolio();
          }}
        />
      )}

      {showPendingModal && (
        <PendingDividendsModal
          pending={data.pendingTransactions}
          onClose={() => setShowPendingModal(false)}
          onSuccess={(msg) => {
            showToast(msg);
            fetchPortfolio();
          }}
        />
      )}

      {reconcileTarget && (
        <ReconcileModal
          position={reconcileTarget}
          usdTwdRate={data.summary.usd_twd_rate}
          onClose={() => setReconcileTarget(null)}
          onSuccess={(msg) => {
            showToast(msg);
            fetchPortfolio();
          }}
        />
      )}

      {editTarget && (
        <AssetTargetModal
          position={editTarget}
          onClose={() => setEditTarget(null)}
          onSuccess={(msg) => {
            showToast(msg);
            fetchPortfolio();
          }}
        />
      )}

      {editTxTarget && (
        <EditTransactionModal
          tx={editTxTarget}
          accounts={data.accounts}
          onClose={() => setEditTxTarget(null)}
          onSuccess={(msg) => {
            showToast(msg);
            fetchPortfolio();
          }}
        />
      )}

      {showBriefModal && (
        <AiBriefModal
          brief={briefText}
          scopeLabel={briefScopeLabel}
          loading={briefLoading}
          error={briefError}
          onRegenerate={() => triggerAiBrief(true)}
          onClose={() => setShowBriefModal(false)}
        />
      )}
    </div>
  );
}
