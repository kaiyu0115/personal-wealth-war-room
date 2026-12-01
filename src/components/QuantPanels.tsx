"use client";

import { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  Gauge,
  HelpCircle,
  RotateCcw,
  ShieldAlert,
  Sliders,
} from "lucide-react";
import type { DailySnapshot, MacroIndicator, PortfolioSummary } from "@/types/portfolio";
import {
  computeConcentrationMetrics,
  computePortfolioFxAttribution,
  computeRiskMetrics,
  computeStressTest,
  type AdrPremiumResult,
} from "@/lib/quant";
import { formatPct, formatTwd, pnlTextColor } from "./format";

function MetricHelp({ tip }: { tip: string }) {
  return (
    <span className="group relative ml-1 inline-flex cursor-help align-middle">
      <HelpCircle className="h-3 w-3 text-slate-500 transition group-hover:text-sky-400" />
      <span className="pointer-events-none absolute bottom-full left-1/2 z-40 mb-1.5 hidden w-48 -translate-x-1/2 rounded-lg border border-slate-700 bg-slate-950 p-2 text-[10px] font-normal leading-relaxed text-slate-200 shadow-xl group-hover:block">
        {tip}
      </span>
    </span>
  );
}

export function QuantMetricsPanel({
  summary,
  snapshots,
  macro,
  adrPremium,
  twConvention,
  compact = false,
}: {
  summary: PortfolioSummary;
  snapshots: DailySnapshot[];
  macro: MacroIndicator[];
  adrPremium: AdrPremiumResult | null;
  twConvention: boolean;
  compact?: boolean;
}) {
  const tnxYield = macro.find((m) => m.symbol === "^TNX")?.price;

  const concentration = useMemo(() => computeConcentrationMetrics(summary), [summary]);
  const fxAttribution = useMemo(
    () => computePortfolioFxAttribution(summary.positions, summary.usd_twd_rate),
    [summary.positions, summary.usd_twd_rate]
  );
  const risk = useMemo(
    () =>
      computeRiskMetrics({
        snapshots,
        currentEquityTwd: summary.total_equity_twd,
        riskFreeRatePct: tnxYield,
      }),
    [snapshots, summary.total_equity_twd, tnxYield]
  );

  const concBadge =
    concentration.level === "HIGH"
      ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
      : concentration.level === "MODERATE"
        ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
        : "border-emerald-500/40 bg-emerald-500/15 text-emerald-300";

  return (
    <div className={compact ? "space-y-3" : "grid gap-3 md:grid-cols-2 xl:grid-cols-4"}>
      {/* 1. Risk & Return (Sharpe / Sortino / MDD / VaR) */}
      <div className="rounded-2xl border border-slate-800/90 bg-[#111827] p-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
            <Activity className="h-3.5 w-3.5 text-sky-400" />
            <span>風險調整報酬指標</span>
          </div>
          <span className="tabular-nums text-[10px] text-slate-400">
            Rf={risk.risk_free_rate_pct}% (^TNX)
          </span>
        </div>

        {risk.insufficient_data ? (
          <p className="mt-3 text-xs text-slate-400">
            歷史快照不足（需 ≥ 3 筆），待每日自動同步累積後自動計算 Sharpe / VaR。
          </p>
        ) : (
          <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-xl bg-[#0d1322] p-2">
              <div className="text-[10px] text-slate-400">
                Sharpe / Sortino
                <MetricHelp tip="每承擔 1 單位風險換得的超額報酬（已採幾何複利年化）。>1 為良好、>2 為優秀；Sortino 僅懲罰下跌波動。" />
              </div>
              <div className="tabular-nums mt-0.5 font-bold text-white">
                {risk.sharpe_ratio ?? "—"} <span className="text-slate-600">/</span>{" "}
                <span className="text-sky-300">{risk.sortino_ratio ?? "—"}</span>
              </div>
            </div>
            <div className="rounded-xl bg-[#0d1322] p-2">
              <div className="text-[10px] text-slate-400">
                年化波動率 σ
                <MetricHelp tip="投組淨值一年內的標準差振幅。大盤約 15~20%，科技成長股投組常落在 25~40%。" />
              </div>
              <div className="tabular-nums mt-0.5 font-bold text-slate-200">
                {risk.annualized_volatility_pct !== null
                  ? `${risk.annualized_volatility_pct}%`
                  : "—"}
              </div>
            </div>
            <div className="rounded-xl bg-[#0d1322] p-2">
              <div className="text-[10px] text-slate-400">
                最大回撤 MDD
                <MetricHelp tip="歷史上從淨值最高點到後續最低點的最大跌幅（已扣除外部出入金干擾）。" />
              </div>
              <div className="tabular-nums mt-0.5 font-bold text-amber-300">
                {risk.max_drawdown_pct.toFixed(2)}%
              </div>
            </div>
            <div className="rounded-xl bg-[#0d1322] p-2">
              <div className="text-[10px] text-slate-400">
                單日 95% VaR
                <MetricHelp tip="在 95% 信賴水準下，正常市場單日可能面臨的最大帳面虧損金額（NT$）。" />
              </div>
              <div className="tabular-nums mt-0.5 font-bold text-rose-300">
                {risk.var_95_1d_twd !== null ? `-${formatTwd(risk.var_95_1d_twd)}` : "—"}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 2. Concentration & HHI */}
      <div className="rounded-2xl border border-slate-800/90 bg-[#111827] p-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
            <Gauge className="h-3.5 w-3.5 text-indigo-400" />
            <span>
              集中度與分散度 (HHI)
              <MetricHelp tip="赫芬達爾指數（0~10000），衡量雞蛋是否放同一籃。<1500 分散良好、1500~2500 中度集中、>2500 高度集中。" />
            </span>
          </div>
          <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${concBadge}`}>
            {concentration.level}
          </span>
        </div>

        <div className="mt-2.5 grid grid-cols-3 gap-2 text-xs">
          <div className="rounded-xl bg-[#0d1322] p-2">
            <div className="text-[10px] text-slate-400">HHI 指數</div>
            <div className="tabular-nums mt-0.5 font-bold text-white">
              {concentration.hhi_points}
            </div>
          </div>
          <div className="rounded-xl bg-[#0d1322] p-2">
            <div className="text-[10px] text-slate-400">等效持股數</div>
            <div className="tabular-nums mt-0.5 font-bold text-indigo-300">
              {concentration.effective_n} 檔
            </div>
          </div>
          <div className="rounded-xl bg-[#0d1322] p-2">
            <div className="text-[10px] text-slate-400">前三大佔比</div>
            <div className="tabular-nums mt-0.5 font-bold text-slate-200">
              {concentration.top3_weight_pct}%
            </div>
          </div>
        </div>

        {concentration.alerts.length > 0 ? (
          <div className="mt-2 space-y-1">
            {concentration.alerts.slice(0, 2).map((a, i) => (
              <div key={i} className="flex items-start gap-1 text-[11px] text-amber-300">
                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                <span>{a}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-[11px] text-slate-400">
            最大單一部位 {concentration.top1_symbol ?? "—"} ({concentration.top1_weight_pct}%)，分散度良好。
          </p>
        )}
      </div>

      {/* 3. FX vs Price Attribution */}
      <div className="rounded-2xl border border-slate-800/90 bg-[#111827] p-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
            <ArrowLeftRight className="h-3.5 w-3.5 text-emerald-400" />
            <span>美股價差 vs 匯兌歸因</span>
          </div>
          <span className="tabular-nums text-[10px] text-slate-400">
            現匯 {summary.usd_twd_rate.toFixed(2)}
          </span>
        </div>

        {fxAttribution.items.length === 0 ? (
          <p className="mt-3 text-xs text-slate-400">目前篩選範圍內無美元計價美股部位。</p>
        ) : (
          <div className="mt-2.5 space-y-1.5 text-xs">
            <div className="flex items-center justify-between rounded-lg bg-[#0d1322] px-2.5 py-1.5">
              <span className="text-slate-400">純股價損益 (Local)</span>
              <span
                className={`tabular-nums font-bold ${pnlTextColor(fxAttribution.total_price_pnl_twd, twConvention)}`}
              >
                {formatTwd(fxAttribution.total_price_pnl_twd, true)}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-lg bg-[#0d1322] px-2.5 py-1.5">
              <span className="text-slate-400">匯兌損益 (FX)</span>
              <span
                className={`tabular-nums font-bold ${pnlTextColor(fxAttribution.total_fx_pnl_twd, twConvention)}`}
              >
                {formatTwd(fxAttribution.total_fx_pnl_twd, true)}
              </span>
            </div>
            <div className="flex items-center justify-between px-1 text-[11px] text-slate-400">
              <span>交互項 + 合計</span>
              <span
                className={`tabular-nums font-semibold ${pnlTextColor(fxAttribution.total_usd_positions_pnl_twd, twConvention)}`}
              >
                {formatTwd(fxAttribution.total_usd_positions_pnl_twd, true)}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* 4. TSM vs 2330.TW ADR Premium Calculator */}
      <div className="rounded-2xl border border-slate-800/90 bg-[#111827] p-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
            <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
            <span>TSM ADR 溢價監控</span>
          </div>
          <span className="text-[10px] text-slate-400">1 ADR = 5 股</span>
        </div>

        {adrPremium ? (
          <div className="mt-2.5 space-y-1.5 text-xs">
            <div className="flex items-baseline justify-between">
              <span className="text-slate-400">目前 ADR 溢價率</span>
              <span
                className={`tabular-nums text-lg font-bold ${
                  adrPremium.premium_pct >= 18
                    ? "text-amber-300"
                    : adrPremium.premium_pct >= 0
                      ? "text-sky-300"
                      : "text-emerald-300"
                }`}
              >
                {formatPct(adrPremium.premium_pct)}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-[11px]">
              <div className="rounded-lg bg-[#0d1322] px-2 py-1.5">
                <div className="text-slate-500">2330.TW / 折合美金</div>
                <div className="tabular-nums font-semibold text-slate-200">
                  NT${adrPremium.tw_price_twd} → ${adrPremium.implied_adr_fair_usd}
                </div>
              </div>
              <div className="rounded-lg bg-[#0d1322] px-2 py-1.5">
                <div className="text-slate-500">TSM ADR 現價</div>
                <div className="tabular-nums font-semibold text-white">
                  ${adrPremium.adr_price_usd}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <p className="mt-3 text-xs text-slate-400">
            持有 2330.TW 或 TSM 時，將自動計算台積電 ADR 溢折價。
          </p>
        )}
      </div>
    </div>
  );
}

export function ExposureRailCard({ summary }: { summary: PortfolioSummary }) {
  const sectorMap = new Map<string, number>();
  let twdAssetTwd = summary.total_cash_twd_native;
  let usdAssetTwd = summary.total_cash_usd_native * summary.usd_twd_rate;

  for (const p of summary.positions) {
    sectorMap.set(p.sector_tag, (sectorMap.get(p.sector_tag) ?? 0) + p.weight_pct);
    if (p.currency === "USD") usdAssetTwd += p.market_value_twd;
    else twdAssetTwd += p.market_value_twd;
  }

  const sectors = Array.from(sectorMap.entries())
    .map(([tag, weight]) => ({ tag, weight: Number(weight.toFixed(1)) }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 5);

  const totalCur = twdAssetTwd + usdAssetTwd;
  const twdPct = totalCur > 0 ? Number(((twdAssetTwd / totalCur) * 100).toFixed(1)) : 0;
  const usdPct = totalCur > 0 ? Number(((usdAssetTwd / totalCur) * 100).toFixed(1)) : 0;

  return (
    <div className="rounded-2xl border border-slate-800/90 bg-[#111827] p-3.5">
      <div className="flex items-center justify-between text-xs font-semibold text-white">
        <span>產業與幣別曝險</span>
        <span className="tabular-nums text-[10px] text-slate-400">
          TWD {twdPct}% / USD {usdPct}%
        </span>
      </div>

      <div className="mt-2 flex h-2 w-full overflow-hidden rounded-full bg-slate-800">
        <div className="h-full bg-sky-500" style={{ width: `${twdPct}%` }} />
        <div className="h-full bg-indigo-400" style={{ width: `${usdPct}%` }} />
      </div>

      <div className="mt-3 space-y-1.5">
        {sectors.map((s) => (
          <div key={s.tag}>
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-300">{s.tag}</span>
              <span className="tabular-nums font-semibold text-sky-300">{s.weight}%</span>
            </div>
            <div className="mt-0.5 h-1 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-sky-500/80"
                style={{ width: `${Math.min(100, Math.max(0, s.weight))}%` }}
              />
            </div>
          </div>
        ))}
        {sectors.length === 0 && <p className="text-[11px] text-slate-500">尚無持倉資料</p>}
      </div>
    </div>
  );
}

export function StressTestPanel({
  summary,
  twConvention,
}: {
  summary: PortfolioSummary;
  twConvention: boolean;
}) {
  const baseFx = Number((summary.usd_twd_rate || 32.3).toFixed(2));
  const [marketShockPct, setMarketShockPct] = useState(0);
  const [customUsdTwd, setCustomUsdTwd] = useState<number | null>(null);
  const [yieldShockBps, setYieldShockBps] = useState(0);

  const targetUsdTwd = customUsdTwd ?? baseFx;

  const result = useMemo(
    () =>
      computeStressTest({
        summary,
        marketShockPct,
        targetUsdTwd,
        yieldShockBps,
      }),
    [summary, marketShockPct, targetUsdTwd, yieldShockBps]
  );

  function reset() {
    setMarketShockPct(0);
    setCustomUsdTwd(null);
    setYieldShockBps(0);
  }

  return (
    <div className="rounded-2xl border border-slate-800/90 bg-[#111827] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-white">
            <Sliders className="h-4 w-4 text-sky-400" />
            互動式情境壓力測試 (Multi-Factor Stress Test)
          </h3>
          <p className="text-[11px] text-slate-400">
            依產業 Beta（半導體/AI 1.35x、大型科技 1.15x、大盤 ETF 1.0x）與殖利率存續期間估算即時資產衝擊
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <button
            onClick={() => {
              setMarketShockPct(-15);
              setCustomUsdTwd(null);
              setYieldShockBps(25);
            }}
            className="rounded-lg border border-slate-700 bg-[#0d1322] px-2.5 py-1 text-slate-300 hover:border-rose-500/50 hover:text-rose-300"
          >
            費半急殺 -15%
          </button>
          <button
            onClick={() => {
              setMarketShockPct(0);
              setCustomUsdTwd(30.5);
              setYieldShockBps(0);
            }}
            className="rounded-lg border border-slate-700 bg-[#0d1322] px-2.5 py-1 text-slate-300 hover:border-amber-500/50 hover:text-amber-300"
          >
            台幣強升 30.5
          </button>
          <button
            onClick={() => {
              setMarketShockPct(-5);
              setCustomUsdTwd(Number((baseFx + 0.8).toFixed(2)));
              setYieldShockBps(75);
            }}
            className="rounded-lg border border-slate-700 bg-[#0d1322] px-2.5 py-1 text-slate-300 hover:border-indigo-500/50 hover:text-indigo-300"
          >
            美債殖利率 +75bps
          </button>
          <button
            onClick={reset}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-800 px-2 py-1 text-slate-400 hover:text-white"
          >
            <RotateCcw className="h-3 w-3" /> 重設
          </button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        {/* Sliders */}
        <div className="space-y-3.5 lg:col-span-6">
          <div>
            <div className="mb-1 flex justify-between text-xs">
              <span className="text-slate-300">大盤 / 費半震盪幅度</span>
              <span
                className={`tabular-nums font-bold ${pnlTextColor(marketShockPct, twConvention)}`}
              >
                {marketShockPct > 0 ? `+${marketShockPct}%` : `${marketShockPct}%`}
              </span>
            </div>
            <input
              type="range"
              min={-25}
              max={25}
              step={1}
              value={marketShockPct}
              onChange={(e) => setMarketShockPct(Number(e.target.value))}
              className="w-full accent-sky-400"
            />
          </div>

          <div>
            <div className="mb-1 flex justify-between text-xs">
              <span className="text-slate-300">USD/TWD 目標匯率（現匯 {baseFx}）</span>
              <span className="tabular-nums font-bold text-sky-300">
                {targetUsdTwd.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={28}
              max={36}
              step={0.1}
              value={targetUsdTwd}
              onChange={(e) => setCustomUsdTwd(Number(e.target.value))}
              className="w-full accent-indigo-400"
            />
          </div>

          <div>
            <div className="mb-1 flex justify-between text-xs">
              <span className="text-slate-300">美債 10Y 殖利率衝擊 (bps)</span>
              <span className="tabular-nums font-bold text-amber-300">
                {yieldShockBps > 0 ? `+${yieldShockBps}` : yieldShockBps} bps
              </span>
            </div>
            <input
              type="range"
              min={-100}
              max={150}
              step={5}
              value={yieldShockBps}
              onChange={(e) => setYieldShockBps(Number(e.target.value))}
              className="w-full accent-amber-400"
            />
          </div>
        </div>

        {/* Impact Summary */}
        <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#0d1322] p-3.5 lg:col-span-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-800 pb-2.5">
            <div>
              <div className="text-[11px] text-slate-400">預估情境後總淨值</div>
              <div className="tabular-nums text-xl font-bold text-white">
                {formatTwd(result.projected_equity_twd)}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[11px] text-slate-400">預估淨值變動</div>
              <div
                className={`tabular-nums text-base font-bold ${pnlTextColor(result.delta_equity_twd, twConvention)}`}
              >
                {formatTwd(result.delta_equity_twd, true)} ({formatPct(result.delta_equity_pct)})
              </div>
            </div>
          </div>

          <div className="mt-2.5 grid grid-cols-3 gap-2 text-xs">
            <div>
              <div className="text-[10px] text-slate-400">股市 Beta 衝擊</div>
              <div
                className={`tabular-nums font-semibold ${pnlTextColor(result.equity_shock_twd, twConvention)}`}
              >
                {formatTwd(result.equity_shock_twd, true)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">匯率衝擊 (含美元現金)</div>
              <div
                className={`tabular-nums font-semibold ${pnlTextColor(result.fx_shock_twd, twConvention)}`}
              >
                {formatTwd(result.fx_shock_twd, true)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">殖利率估值衝擊</div>
              <div
                className={`tabular-nums font-semibold ${pnlTextColor(result.yield_shock_twd, twConvention)}`}
              >
                {formatTwd(result.yield_shock_twd, true)}
              </div>
            </div>
          </div>

          {result.top_impacts.length > 0 && Math.abs(result.delta_equity_twd) > 1 && (
            <div className="mt-3 border-t border-slate-800/80 pt-2">
              <div className="mb-1 text-[10px] text-slate-400">主要受影響部位 (Top 3)</div>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {result.top_impacts.slice(0, 3).map((item) => (
                  <span
                    key={`${item.account_name}-${item.symbol}`}
                    className="rounded-lg border border-slate-800 bg-[#111827] px-2 py-0.5"
                  >
                    <span className="font-semibold text-white">{item.symbol}</span>{" "}
                    <span
                      className={`tabular-nums ${pnlTextColor(item.delta_twd, twConvention)}`}
                    >
                      {formatTwd(item.delta_twd, true)}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
