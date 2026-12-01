"use client";

import { Fragment, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  SlidersHorizontal,
  Target,
  WifiOff,
} from "lucide-react";
import type { PositionValuation } from "@/types/portfolio";
import {
  computeDollarRiskAtStop,
  computePositionFxAttribution,
  evaluatePositionAlerts,
} from "@/lib/quant";
import {
  formatPct,
  formatPrice,
  formatTwd,
  formatUsd,
  pnlBadgeBg,
  pnlTextColor,
} from "./format";

type SortKey =
  | "weight_pct"
  | "today_change_pct"
  | "today_pnl_twd"
  | "unrealized_pnl_twd"
  | "unrealized_pnl_native_pct"
  | "dist_target";

interface Props {
  positions: PositionValuation[];
  usdTwdRate: number;
  twConvention: boolean;
  onReconcile: (pos: PositionValuation) => void;
  onEditTarget: (pos: PositionValuation) => void;
}

export function HoldingsTable({
  positions,
  usdTwdRate,
  twConvention,
  onReconcile,
  onEditTarget,
}: Props) {
  const [sortKey, setSortKey] = useState<SortKey>("weight_pct");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  }

  const sorted = useMemo(() => {
    const mult = sortDir === "desc" ? -1 : 1;
    return [...positions].sort((a, b) => {
      if (sortKey === "dist_target") {
        const da =
          a.target_price && a.current_price > 0
            ? ((a.target_price - a.current_price) / a.current_price) * 100
            : null;
        const db =
          b.target_price && b.current_price > 0
            ? ((b.target_price - b.current_price) / b.current_price) * 100
            : null;
        if (da === null && db === null) return 0;
        if (da === null) return 1;
        if (db === null) return -1;
        return (da - db) * mult;
      }
      return (a[sortKey] - b[sortKey]) * mult;
    });
  }, [positions, sortKey, sortDir]);

  function SortIcon({ col }: { col: SortKey }) {
    if (sortKey !== col) return <ArrowUpDown className="h-3 w-3 text-slate-600" />;
    return sortDir === "desc" ? (
      <ArrowDown className="h-3 w-3 text-sky-400" />
    ) : (
      <ArrowUp className="h-3 w-3 text-sky-400" />
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-800/90 bg-[#111827]">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 bg-[#0d1322] text-[11px] font-semibold text-slate-400">
              <th className="py-2.5 pl-3 pr-2">標的 / 帳戶</th>
              <th className="px-2 py-2.5 text-right">
                <button
                  onClick={() => toggleSort("today_change_pct")}
                  className="inline-flex items-center gap-1 hover:text-white"
                >
                  現價 / 今日% <SortIcon col="today_change_pct" />
                </button>
              </th>
              <th className="px-2 py-2.5 text-right">
                <button
                  onClick={() => toggleSort("today_pnl_twd")}
                  className="inline-flex items-center gap-1 hover:text-white"
                >
                  今日損益 <SortIcon col="today_pnl_twd" />
                </button>
              </th>
              <th className="px-2 py-2.5 text-right">股數 / 均價</th>
              <th className="px-2 py-2.5 text-right">
                <button
                  onClick={() => toggleSort("weight_pct")}
                  className="inline-flex items-center gap-1 hover:text-white"
                >
                  市值 / 權重 <SortIcon col="weight_pct" />
                </button>
              </th>
              <th className="px-2 py-2.5 text-right">
                <button
                  onClick={() => toggleSort("unrealized_pnl_twd")}
                  className="inline-flex items-center gap-1 hover:text-white"
                >
                  未實現 (TWD) <SortIcon col="unrealized_pnl_twd" />
                </button>
              </th>
              <th className="px-2 py-2.5 text-right">
                <button
                  onClick={() => toggleSort("unrealized_pnl_native_pct")}
                  className="inline-flex items-center gap-1 hover:text-white"
                >
                  原幣% <SortIcon col="unrealized_pnl_native_pct" />
                </button>
              </th>
              <th className="px-2 py-2.5 text-right">
                <button
                  onClick={() => toggleSort("dist_target")}
                  className="inline-flex items-center gap-1 hover:text-white"
                >
                  目標 / 停損 <SortIcon col="dist_target" />
                </button>
              </th>
              <th className="py-2.5 pl-2 pr-3 text-right">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {sorted.map((p) => {
              const rowKey = `${p.account_id}-${p.symbol}`;
              const isExpanded = expandedKey === rowKey;
              const isUsd = p.currency === "USD";
              const alerts = evaluatePositionAlerts(p);
              const fxAttr = isUsd ? computePositionFxAttribution(p, usdTwdRate) : null;

              const distTarget =
                p.target_price && p.current_price > 0
                  ? ((p.target_price - p.current_price) / p.current_price) * 100
                  : null;

              return (
                <Fragment key={rowKey}>
                  <tr
                    onClick={() => setExpandedKey(isExpanded ? null : rowKey)}
                    className={`cursor-pointer transition hover:bg-slate-800/40 ${
                      alerts.stopBreached
                        ? "bg-rose-950/20"
                        : alerts.targetReached
                          ? "bg-emerald-950/15"
                          : ""
                    }`}
                  >
                    {/* Symbol / Account / Badges */}
                    <td className="py-2.5 pl-3 pr-2">
                      <div className="flex items-start gap-1.5">
                        <span className="mt-0.5 text-slate-500">
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </span>
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-white">{p.symbol}</span>
                            <span className="text-[11px] text-slate-400">{p.name}</span>
                            {alerts.stopBreached && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300">
                                <AlertTriangle className="h-2.5 w-2.5" /> 跌破停損
                              </span>
                            )}
                            {alerts.targetReached && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                                <CheckCircle2 className="h-2.5 w-2.5" /> 達目標價
                              </span>
                            )}
                            {(p.quote_status === "MISSING" ||
                              p.quote_status === "OFFLINE_FALLBACK") && (
                              <span
                                className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1 py-0.5 text-[10px] text-amber-300"
                                title={
                                  p.quote_status === "MISSING"
                                    ? "無即時報價，暫以均價估算"
                                    : "使用離線範例報價"
                                }
                              >
                                <WifiOff className="h-2.5 w-2.5" />
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[10px]">
                            <span className="text-sky-400">{p.account_name}</span>
                            <span className="text-slate-600">·</span>
                            <span className="text-slate-400">{p.sector_tag}</span>
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Price & Today % */}
                    <td className="tabular-nums px-2 py-2.5 text-right">
                      <div className="font-semibold text-white">
                        {isUsd ? "$" : "NT$"}
                        {formatPrice(p.current_price, p.currency)}
                      </div>
                      <span
                        className={`mt-0.5 inline-block rounded border px-1 py-0.2 text-[10px] font-semibold ${pnlBadgeBg(p.today_change_pct, twConvention)}`}
                      >
                        {formatPct(p.today_change_pct)}
                      </span>
                      {p.ext_session && p.ext_price && (
                        <div className="mt-0.5 text-[9px] text-amber-300">
                          {p.ext_session} {isUsd ? "$" : ""}
                          {formatPrice(p.ext_price, p.currency)}
                          {p.ext_change_pct !== null && p.ext_change_pct !== undefined
                            ? ` (${formatPct(p.ext_change_pct)})`
                            : ""}
                        </div>
                      )}
                    </td>

                    {/* Today P&L */}
                    <td
                      className={`tabular-nums px-2 py-2.5 text-right font-semibold ${pnlTextColor(p.today_pnl_twd, twConvention)}`}
                    >
                      {formatTwd(p.today_pnl_twd, true)}
                    </td>

                    {/* Shares / Avg Cost */}
                    <td className="tabular-nums px-2 py-2.5 text-right">
                      <div className="text-slate-200">{p.current_shares.toLocaleString("en-US")}</div>
                      <div className="text-[10px] text-slate-400">
                        @{isUsd ? "$" : ""}
                        {formatPrice(p.avg_cost_native, p.currency)}
                      </div>
                    </td>

                    {/* Market Value & Weight */}
                    <td className="tabular-nums px-2 py-2.5 text-right">
                      <div className="font-semibold text-slate-100">
                        {formatTwd(p.market_value_twd)}
                      </div>
                      <div className="text-[10px] text-indigo-300">{p.weight_pct.toFixed(1)}%</div>
                    </td>

                    {/* Unrealized TWD */}
                    <td className="tabular-nums px-2 py-2.5 text-right">
                      <div className={`font-bold ${pnlTextColor(p.unrealized_pnl_twd, twConvention)}`}>
                        {formatTwd(p.unrealized_pnl_twd, true)}
                      </div>
                      <div
                        className={`text-[10px] ${pnlTextColor(p.unrealized_pnl_twd_pct, twConvention)}`}
                      >
                        {formatPct(p.unrealized_pnl_twd_pct)}
                      </div>
                    </td>

                    {/* Native % */}
                    <td className="tabular-nums px-2 py-2.5 text-right">
                      <div
                        className={`font-semibold ${pnlTextColor(p.unrealized_pnl_native_pct, twConvention)}`}
                      >
                        {formatPct(p.unrealized_pnl_native_pct)}
                      </div>
                      {isUsd && (
                        <div className="text-[10px] text-slate-400">
                          {formatUsd(p.unrealized_pnl_native, true)}
                        </div>
                      )}
                    </td>

                    {/* Target / Stop + Dollar Risk */}
                    <td className="tabular-nums px-2 py-2.5 text-right">
                      {p.target_price || p.stop_loss_price ? (
                        <div>
                          <div
                            className={`text-[11px] font-medium ${
                              alerts.stopBreached
                                ? "text-rose-400"
                                : alerts.nearStop
                                  ? "text-amber-300"
                                  : alerts.targetReached
                                    ? "text-emerald-400"
                                    : "text-sky-300"
                            }`}
                          >
                            {alerts.stopBreached
                              ? `破停損 ${alerts.stopBreachPct?.toFixed(1)}%`
                              : alerts.nearStop
                                ? `逼近停損 +${alerts.distToStopPct?.toFixed(1)}%`
                                : alerts.targetReached
                                  ? `超目標 +${alerts.targetExceedPct?.toFixed(1)}%`
                                  : distTarget !== null
                                    ? `距目標 +${distTarget.toFixed(1)}%`
                                    : "-"}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {p.stop_loss_price ?? "-"} / {p.target_price ?? "-"}
                          </div>
                          {(() => {
                            const dr = computeDollarRiskAtStop(
                              p,
                              p.weight_pct > 0 ? (p.market_value_twd / p.weight_pct) * 100 : 0,
                              usdTwdRate
                            );
                            if (!dr || dr.risk_twd <= 0) return null;
                            return (
                              <div className="text-[9px] text-rose-400/80">
                                破損 -{formatTwd(dr.risk_twd)} ({dr.risk_equity_pct}%)
                              </div>
                            );
                          })()}
                        </div>
                      ) : (
                        <span className="text-[10px] text-slate-600">未設停損</span>
                      )}
                    </td>

                    {/* Actions */}
                    <td
                      className="py-2.5 pl-2 pr-3 text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1">
                        <button
                          onClick={() => onEditTarget(p)}
                          className="rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-400 transition hover:border-sky-500/40 hover:text-sky-300"
                          title="設定目標價與筆記"
                        >
                          <Target className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => onReconcile(p)}
                          className="rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-400 transition hover:border-amber-500/40 hover:text-amber-300"
                          title="一鍵對帳校準"
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>

                  {/* Expandable Detail Row */}
                  {isExpanded && (
                    <tr className="bg-[#0b101d]">
                      <td colSpan={9} className="px-4 py-3">
                        <div className="grid gap-3 md:grid-cols-3">
                          <div className="rounded-xl border border-slate-800/80 bg-[#111827] p-2.5">
                            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                              投資邏輯筆記
                            </div>
                            <p className="mt-1 text-xs leading-relaxed text-slate-200">
                              {p.notes || "尚未填寫投資筆記，點擊右側「目標」圖示新增。"}
                            </p>
                          </div>

                          <div className="rounded-xl border border-slate-800/80 bg-[#111827] p-2.5">
                            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                              已實現損益 & 累積股利
                            </div>
                            <div className="mt-1.5 space-y-1 text-xs">
                              <div className="flex justify-between">
                                <span className="text-slate-400">已實現損益 (TWD)</span>
                                <span
                                  className={`tabular-nums font-semibold ${pnlTextColor(p.realized_pnl_twd, twConvention)}`}
                                >
                                  {formatTwd(p.realized_pnl_twd, true)}
                                </span>
                              </div>
                              <div className="flex justify-between">
                                <span className="text-slate-400">累積現金股利</span>
                                <span className="tabular-nums font-semibold text-amber-300">
                                  {isUsd
                                    ? formatUsd(p.total_dividends_native)
                                    : formatTwd(p.total_dividends_native)}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="rounded-xl border border-slate-800/80 bg-[#111827] p-2.5">
                            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                              {isUsd ? "FX 匯兌 vs 價差歸因 (TWD)" : "成本結構 (TWD)"}
                            </div>
                            {fxAttr ? (
                              <div className="mt-1.5 space-y-1 text-xs">
                                <div className="flex justify-between">
                                  <span className="text-slate-400">
                                    純股價報酬 ({formatPct(fxAttr.price_return_pct)})
                                  </span>
                                  <span
                                    className={`tabular-nums font-semibold ${pnlTextColor(fxAttr.price_pnl_twd, twConvention)}`}
                                  >
                                    {formatTwd(fxAttr.price_pnl_twd, true)}
                                  </span>
                                </div>
                                <div className="flex justify-between">
                                  <span className="text-slate-400">
                                    匯兌損益 ({fxAttr.cost_fx.toFixed(2)} →{" "}
                                    {fxAttr.current_fx.toFixed(2)})
                                  </span>
                                  <span
                                    className={`tabular-nums font-semibold ${pnlTextColor(fxAttr.fx_pnl_twd, twConvention)}`}
                                  >
                                    {formatTwd(fxAttr.fx_pnl_twd, true)}
                                  </span>
                                </div>
                              </div>
                            ) : (
                              <div className="mt-1.5 space-y-1 text-xs">
                                <div className="flex justify-between">
                                  <span className="text-slate-400">總投入成本</span>
                                  <span className="tabular-nums text-slate-200">
                                    {formatTwd(p.cost_basis_twd)}
                                  </span>
                                </div>
                                <div className="flex justify-between">
                                  <span className="text-slate-400">目前市值</span>
                                  <span className="tabular-nums text-slate-200">
                                    {formatTwd(p.market_value_twd)}
                                  </span>
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
