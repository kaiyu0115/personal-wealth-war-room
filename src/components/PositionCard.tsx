"use client";

import { AlertTriangle, CheckCircle2, SlidersHorizontal, Target, WifiOff } from "lucide-react";
import type { PositionValuation } from "@/types/portfolio";
import { evaluatePositionAlerts } from "@/lib/quant";
import {
  formatPct,
  formatPrice,
  formatTwd,
  formatUsd,
  pnlBadgeBg,
  pnlTextColor,
} from "./format";

interface Props {
  position: PositionValuation;
  twConvention?: boolean;
  onReconcile: (pos: PositionValuation) => void;
  onEditTarget: (pos: PositionValuation) => void;
}

export function PositionCard({
  position: p,
  twConvention = true,
  onReconcile,
  onEditTarget,
}: Props) {
  const isUsd = p.currency === "USD";
  const alerts = evaluatePositionAlerts(p);

  // Visual progress bar between stop_loss_price and target_price
  const hasRange =
    p.stop_loss_price !== null &&
    p.target_price !== null &&
    p.target_price > p.stop_loss_price;

  let progressPct = 50;
  let distToTargetPct: number | null = null;
  if (p.target_price && p.current_price > 0) {
    distToTargetPct = ((p.target_price - p.current_price) / p.current_price) * 100;
  }
  if (hasRange && p.stop_loss_price !== null && p.target_price !== null) {
    const raw =
      ((p.current_price - p.stop_loss_price) / (p.target_price - p.stop_loss_price)) * 100;
    progressPct = Math.min(100, Math.max(0, raw));
  }

  const borderClass = alerts.stopBreached
    ? "border-rose-500/70 bg-rose-950/15"
    : alerts.targetReached
      ? "border-emerald-500/60 bg-emerald-950/10"
      : "border-slate-800/90 bg-[#111827]";

  return (
    <div className={`rounded-2xl border p-3.5 transition hover:border-slate-600 ${borderClass}`}>
      {/* Alert / Health Ribbon */}
      {(alerts.stopBreached ||
        alerts.targetReached ||
        alerts.nearStop ||
        p.quote_status === "MISSING" ||
        p.quote_status === "OFFLINE_FALLBACK") && (
        <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
          {alerts.stopBreached && (
            <span className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/20 px-1.5 py-0.5 text-rose-300">
              <AlertTriangle className="h-3 w-3" />
              已跌破停損 ({alerts.stopBreachPct?.toFixed(1)}%)
            </span>
          )}
          {!alerts.stopBreached && alerts.nearStop && (
            <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
              <AlertTriangle className="h-3 w-3" />
              逼近停損 (+{alerts.distToStopPct?.toFixed(1)}%)
            </span>
          )}
          {alerts.targetReached && (
            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/20 px-1.5 py-0.5 text-emerald-300">
              <CheckCircle2 className="h-3 w-3" />
              已達目標價 (+{alerts.targetExceedPct?.toFixed(1)}%)
            </span>
          )}
          {p.quote_status === "MISSING" && (
            <span className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-slate-300">
              <WifiOff className="h-3 w-3 text-amber-400" />
              無即時報價（暫以均價估算）
            </span>
          )}
          {p.quote_status === "OFFLINE_FALLBACK" && (
            <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-amber-300">
              <WifiOff className="h-3 w-3" />
              離線範例價
            </span>
          )}
        </div>
      )}

      {/* Top Row: Symbol + Badges + Current Price / Today % */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-base font-bold tracking-tight text-white">{p.symbol}</span>
            <span className="truncate text-xs text-slate-400">{p.name}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
            <span className="rounded-md bg-slate-800 px-1.5 py-0.5 font-medium text-sky-300">
              {p.account_name}
            </span>
            <span className="rounded-md bg-slate-800/80 px-1.5 py-0.5 text-slate-400">
              {p.sector_tag}
            </span>
            <span className="tabular-nums rounded-md bg-indigo-500/15 px-1.5 py-0.5 font-medium text-indigo-300">
              權重 {p.weight_pct.toFixed(1)}%
            </span>
          </div>
        </div>

        <div className="shrink-0 text-right">
          <div className="tabular-nums text-base font-bold text-white">
            {isUsd ? "$" : "NT$"}
            {formatPrice(p.current_price, p.currency)}
          </div>
          <div className="mt-0.5 flex items-center justify-end gap-1.5">
            <span
              className={`tabular-nums rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${pnlBadgeBg(p.today_change_pct, twConvention)}`}
            >
              {formatPct(p.today_change_pct)}
            </span>
            <span
              className={`tabular-nums text-[11px] ${pnlTextColor(p.today_pnl_twd, twConvention)}`}
            >
              {formatTwd(p.today_pnl_twd, true)}
            </span>
          </div>
          {p.ext_session && p.ext_price && (
            <div className="tabular-nums mt-0.5 text-[10px] font-medium text-amber-300">
              {p.ext_session === "PRE" ? "盤前" : "盤後"} {isUsd ? "$" : ""}
              {formatPrice(p.ext_price, p.currency)}
              {p.ext_change_pct !== null && p.ext_change_pct !== undefined
                ? ` (${formatPct(p.ext_change_pct)})`
                : ""}
            </div>
          )}
        </div>
      </div>

      {/* Middle Row: Holdings + Dual-Currency Unrealized P&L */}
      <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-[#0d1322] p-2.5 text-xs">
        <div>
          <div className="text-[10px] text-slate-400">持有股數 / 均價</div>
          <div className="tabular-nums mt-0.5 font-semibold text-slate-200">
            {p.current_shares.toLocaleString("en-US")} 股
            <span className="mx-1 text-slate-600">@</span>
            {isUsd ? "$" : ""}
            {formatPrice(p.avg_cost_native, p.currency)}
          </div>
          <div className="tabular-nums mt-0.5 text-[11px] text-slate-400">
            市值 {formatTwd(p.market_value_twd)}
            {isUsd && ` (${formatUsd(p.market_value_native)})`}
          </div>
        </div>

        <div className="text-right">
          <div className="text-[10px] text-slate-400">
            {isUsd ? "總未實現損益 (台幣含匯 / 原幣)" : "總未實現損益 (TWD)"}
          </div>
          <div
            className={`tabular-nums mt-0.5 font-bold ${pnlTextColor(p.unrealized_pnl_twd, twConvention)}`}
          >
            {formatTwd(p.unrealized_pnl_twd, true)}{" "}
            <span className="text-[11px] font-semibold">
              ({formatPct(p.unrealized_pnl_twd_pct)})
            </span>
          </div>
          {isUsd && (
            <div
              className={`tabular-nums mt-0.5 text-[11px] ${pnlTextColor(p.unrealized_pnl_native, twConvention)}`}
            >
              原幣 {formatUsd(p.unrealized_pnl_native, true)} (
              {formatPct(p.unrealized_pnl_native_pct)})
            </div>
          )}
        </div>
      </div>

      {/* Bottom Row: Target / Stop-Loss Progress Bar + Actions */}
      <div className="mt-2.5 flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          {hasRange ? (
            <div>
              <div className="flex items-center justify-between text-[10px] text-slate-400">
                <span className={`tabular-nums ${alerts.stopBreached ? "font-bold text-rose-400" : ""}`}>
                  停損 {p.stop_loss_price}
                </span>
                <span
                  className={`tabular-nums ${
                    alerts.stopBreached
                      ? "font-bold text-rose-400"
                      : alerts.targetReached
                        ? "font-bold text-emerald-400"
                        : "text-sky-400"
                  }`}
                >
                  {alerts.stopBreached
                    ? "已跌破停損"
                    : alerts.targetReached
                      ? "已達目標價"
                      : distToTargetPct !== null
                        ? `距目標 +${distToTargetPct.toFixed(1)}%`
                        : ""}
                </span>
                <span className={`tabular-nums ${alerts.targetReached ? "font-bold text-emerald-400" : ""}`}>
                  目標 {p.target_price}
                </span>
              </div>
              <div className="relative mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className={`h-full rounded-full ${
                    alerts.stopBreached
                      ? "bg-rose-500"
                      : alerts.targetReached
                        ? "bg-emerald-400"
                        : "bg-gradient-to-r from-emerald-500 via-sky-400 to-rose-400"
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          ) : (
            <span className="text-[11px] text-slate-500">尚未設定停損 / 目標價區間</span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            onClick={() => onEditTarget(p)}
            className="flex h-7 items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2 text-[11px] text-slate-300 transition hover:border-sky-500/40 hover:text-sky-300"
            title="設定目標價與投資筆記"
          >
            <Target className="h-3 w-3" />
            估值
          </button>
          <button
            onClick={() => onReconcile(p)}
            className="flex h-7 items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2 text-[11px] text-slate-300 transition hover:border-amber-500/40 hover:text-amber-300"
            title="一鍵對帳校準"
          >
            <SlidersHorizontal className="h-3 w-3" />
            校準
          </button>
        </div>
      </div>
    </div>
  );
}
