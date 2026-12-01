"use client";

import {
  RefreshCw,
  Bell,
  Wallet,
  Database,
  Briefcase,
  BarChart3,
  History,
  Plus,
  Sparkles,
  TrendingUp,
  LogOut,
} from "lucide-react";
import type { MacroIndicator, PortfolioSummary } from "@/types/portfolio";
import { formatPct, formatTwd, pnlTextColor } from "./format";

interface Props {
  macro: MacroIndicator[];
  summary: PortfolioSummary;
  mode: "supabase" | "local";
  quoteHealth: "LIVE" | "CACHED" | "OFFLINE_FALLBACK";
  twConvention: boolean;
  onToggleTwConvention: () => void;
  activeTab: "POSITIONS" | "ANALYTICS" | "LEDGER";
  onChangeTab: (tab: "POSITIONS" | "ANALYTICS" | "LEDGER") => void;
  lastUpdatedAt: string;
  refreshing: boolean;
  cooldownSec: number;
  pendingCount: number;
  onForceRefresh: () => void;
  onOpenCashModal: () => void;
  onOpenPendingModal: () => void;
  onOpenImportModal: () => void;
  onTriggerAiBrief: () => void;
  onSignOut?: () => void;
}

export function StickyMacroBar({
  macro,
  summary,
  mode,
  quoteHealth,
  twConvention,
  onToggleTwConvention,
  activeTab,
  onChangeTab,
  lastUpdatedAt,
  refreshing,
  cooldownSec,
  pendingCount,
  onForceRefresh,
  onOpenCashModal,
  onOpenPendingModal,
  onOpenImportModal,
  onTriggerAiBrief,
  onSignOut,
}: Props) {
  const timeStr = lastUpdatedAt
    ? new Date(lastUpdatedAt).toLocaleTimeString("zh-TW", {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "--:--";

  const healthMeta =
    quoteHealth === "LIVE"
      ? { label: "LIVE", cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" }
      : quoteHealth === "CACHED"
        ? { label: "CACHED", cls: "bg-sky-500/15 text-sky-300 border-sky-500/30" }
        : { label: "OFFLINE", cls: "bg-amber-500/15 text-amber-300 border-amber-500/30" };

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#090d16]/95 backdrop-blur-md">
      {/* Row 1: Macro Ticker Bar aligned with desktop container */}
      <div className="border-b border-slate-800/60">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-2 px-3 py-1.5 sm:px-5">
          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
            {macro.map((m) => {
              const valText = m.is_yield
                ? `${m.price.toFixed(3)}%`
                : m.is_fx
                  ? m.price.toFixed(2)
                  : m.price.toLocaleString("en-US", { maximumFractionDigits: 1 });
              return (
                <div
                  key={m.symbol}
                  className="flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-800 bg-[#111827] px-2.5 py-1 text-xs"
                >
                  <span className="font-medium text-slate-400">{m.label}</span>
                  <span className="tabular-nums font-semibold text-slate-100">{valText}</span>
                  <span
                    className={`tabular-nums font-semibold ${pnlTextColor(m.change_pct, twConvention)}`}
                  >
                    {formatPct(m.change_pct)}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="hidden shrink-0 items-center gap-1.5 sm:flex">
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold tracking-wider ${healthMeta.cls}`}
              title="報價來源狀態"
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  quoteHealth === "LIVE"
                    ? "bg-emerald-400"
                    : quoteHealth === "CACHED"
                      ? "bg-sky-400"
                      : "bg-amber-400"
                }`}
              />
              {healthMeta.label}
            </span>
            <button
              onClick={onToggleTwConvention}
              className="rounded-full border border-slate-700/80 bg-[#111827] px-2.5 py-0.5 text-[10px] font-semibold text-slate-300 transition hover:border-sky-500/50 hover:text-white"
              title="切換漲跌顏色慣例（台股紅漲綠跌 / 美股綠漲紅跌）"
            >
              {twConvention ? "紅漲綠跌" : "綠漲紅跌"}
            </button>
          </div>
        </div>
      </div>

      {/* Row 2: War Room Brand / Compact Net Worth + Desktop Top Nav + Quick Actions */}
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-3 py-2 sm:px-5">
        {/* Left: Brand (Desktop) or Net Worth (Mobile) */}
        <div className="flex items-center gap-3">
          <div className="hidden items-center gap-2 lg:flex">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400">
              <TrendingUp className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-bold tracking-tight text-white">
                  Wealth War Room
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                    mode === "supabase"
                      ? "bg-emerald-500/15 text-emerald-300"
                      : "bg-amber-500/15 text-amber-300"
                  }`}
                >
                  <Database className="h-2.5 w-2.5" />
                  {mode === "supabase" ? "Cloud" : "Local"}
                </span>
              </div>
              <div className="text-[10px] text-slate-400">台美股雙市場機構級戰情室</div>
            </div>
          </div>

          {/* Mobile compact net worth */}
          <div className="lg:hidden">
            <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
              <span>總淨值</span>
              <span className={`rounded-full border px-1.5 py-0.2 text-[9px] font-bold ${healthMeta.cls}`}>
                {healthMeta.label}
              </span>
              <span
                className={`rounded-full px-1.5 py-0.2 text-[9px] ${
                  mode === "supabase"
                    ? "bg-emerald-500/15 text-emerald-300"
                    : "bg-amber-500/15 text-amber-300"
                }`}
              >
                {mode === "supabase" ? "Cloud" : "Local"}
              </span>
            </div>
            <div className="tabular-nums text-lg font-bold tracking-tight text-white">
              {formatTwd(summary.total_equity_twd)}
            </div>
          </div>

          {/* Desktop Top Navigation Tabs */}
          <nav className="ml-2 hidden items-center gap-1 rounded-xl border border-slate-800 bg-[#0d1322] p-1 md:flex">
            {(
              [
                { id: "POSITIONS", label: "持倉看盤", icon: Briefcase },
                { id: "ANALYTICS", label: "績效量化與壓力測試", icon: BarChart3 },
                { id: "LEDGER", label: "交易流水帳", icon: History },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                onClick={() => onChangeTab(item.id)}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activeTab === item.id
                    ? "bg-sky-500/20 text-sky-300"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <item.icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
        </div>

        {/* Right: Controls */}
        <div className="flex items-center gap-1.5">
          {/* Mobile color convention toggle */}
          <button
            onClick={onToggleTwConvention}
            className="flex h-8 items-center rounded-xl border border-slate-700/80 bg-[#111827] px-2 text-[10px] font-semibold text-slate-300 sm:hidden"
            title="切換紅漲綠跌 / 綠漲紅跌"
          >
            {twConvention ? "紅漲" : "綠漲"}
          </button>

          {pendingCount > 0 && (
            <button
              onClick={onOpenPendingModal}
              className="relative flex h-8 w-8 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-300 transition hover:bg-amber-500/20 sm:h-9 sm:w-9"
              title="待確認除權息草稿"
            >
              <Bell className="h-4 w-4" />
              <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-rose-500 text-[10px] font-bold text-white">
                {pendingCount}
              </span>
            </button>
          )}

          <button
            onClick={onOpenCashModal}
            className="flex h-8 items-center gap-1.5 rounded-xl border border-slate-700/80 bg-[#111827] px-2.5 text-xs font-medium text-slate-200 transition hover:border-sky-500/50 hover:text-sky-300 sm:h-9"
            title="快速更新各帳戶現金餘額"
          >
            <Wallet className="h-3.5 w-3.5 text-sky-400" />
            <span className="hidden sm:inline">現金校準</span>
          </button>

          <button
            onClick={onForceRefresh}
            disabled={refreshing || cooldownSec > 0}
            className="flex h-8 items-center gap-1.5 rounded-xl border border-slate-700/80 bg-[#111827] px-2.5 text-xs font-medium text-slate-200 transition hover:border-sky-500/50 disabled:opacity-50 sm:h-9"
            title="強制刷新報價 (30秒冷卻)"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-sky-400 ${refreshing ? "animate-spin" : ""}`}
            />
            <span className="tabular-nums text-[11px] text-slate-400">
              {cooldownSec > 0 ? `${cooldownSec}s` : timeStr}
            </span>
          </button>

          <button
            onClick={onOpenImportModal}
            className="hidden h-9 items-center gap-1.5 rounded-xl bg-sky-500 px-3 text-xs font-bold text-slate-950 transition hover:bg-sky-400 md:flex"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>快速記帳</span>
          </button>

          <button
            onClick={onTriggerAiBrief}
            className="hidden h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-500 to-sky-500 px-3 text-xs font-bold text-white transition hover:opacity-90 md:flex lg:hidden"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>AI 簡報</span>
          </button>

          {mode === "supabase" && onSignOut && (
            <button
              onClick={onSignOut}
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-700/80 bg-[#111827] text-slate-400 transition hover:border-rose-500/40 hover:text-rose-300 sm:h-9 sm:w-9"
              title="登出 Google 帳號"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
