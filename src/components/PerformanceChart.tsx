"use client";

import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { Camera } from "lucide-react";
import type { DailySnapshot, PositionValuation } from "@/types/portfolio";
import { computeTwrChartSeries } from "@/lib/quant";

interface Props {
  snapshots: DailySnapshot[];
  positions: PositionValuation[];
  onCaptureSnapshot?: () => void;
  capturingSnapshot?: boolean;
}

export function PerformanceChart({
  snapshots,
  positions,
  onCaptureSnapshot,
  capturingSnapshot = false,
}: Props) {
  // Modified Dietz TWR return series + TWD-normalized S&P 500 & SOX benchmarks
  const chartData = computeTwrChartSeries(snapshots);

  const sectorMap = new Map<string, number>();
  for (const p of positions) {
    sectorMap.set(p.sector_tag, (sectorMap.get(p.sector_tag) ?? 0) + p.weight_pct);
  }
  const sectors = Array.from(sectorMap.entries())
    .map(([tag, weight]) => ({ tag, weight: Number(weight.toFixed(1)) }))
    .sort((a, b) => b.weight - a.weight);

  return (
    <div className="grid gap-3 md:grid-cols-3">
      <div className="rounded-2xl border border-slate-800/90 bg-[#111827] p-4 md:col-span-2">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white">時間加權報酬 (TWR) vs 大盤基準 (%)</h3>
            <p className="text-[11px] text-slate-400">
              Modified Dietz TWR · S&amp;P 500 與費半 SOX 已統一折算台幣計價基準
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            <span className="flex items-center gap-1 text-sky-400">
              <span className="h-2 w-2 rounded-full bg-sky-400" /> 個人 TWR
            </span>
            <span className="flex items-center gap-1 text-rose-400">
              <span className="h-2 w-2 rounded-full bg-rose-400" /> TWII
            </span>
            <span className="flex items-center gap-1 text-amber-400">
              <span className="h-2 w-2 rounded-full bg-amber-400" /> S&amp;P500 (TWD)
            </span>
            <span className="flex items-center gap-1 text-violet-400">
              <span className="h-2 w-2 rounded-full bg-violet-400" /> SOX (TWD)
            </span>
            {onCaptureSnapshot && (
              <button
                type="button"
                onClick={onCaptureSnapshot}
                disabled={capturingSnapshot}
                className="inline-flex items-center gap-1 rounded-lg border border-sky-500/30 bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-300 transition hover:bg-sky-500/25 disabled:opacity-50"
                title="以當前即時報價與外部現金流記錄今日淨值快照"
              >
                <Camera className="h-3 w-3" />
                {capturingSnapshot ? "記錄中..." : "記錄今日快照"}
              </button>
            )}
          </div>
        </div>

        <div className="h-52 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 5, right: 8, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="date" tick={{ fill: "#94a3b8", fontSize: 11 }} />
              <YAxis
                tick={{ fill: "#94a3b8", fontSize: 11 }}
                tickFormatter={(v) => `${v}%`}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#0f172a",
                  border: "1px solid #334155",
                  borderRadius: "10px",
                  fontSize: "12px",
                }}
                formatter={(value: unknown) => {
                  if (typeof value !== "number") return ["—"];
                  return [`${value > 0 ? "+" : ""}${value.toFixed(2)}%`];
                }}
              />
              <Line
                type="monotone"
                dataKey="portfolio"
                name="個人 TWR"
                stroke="#38bdf8"
                strokeWidth={2.5}
                dot={false}
                connectNulls
              />
              <Line
                type="monotone"
                dataKey="twii"
                name="加權指數"
                stroke="#fb7185"
                strokeWidth={1.5}
                dot={false}
                connectNulls
              />
              <Line
                type="monotone"
                dataKey="sp500_twd"
                name="S&P 500 (TWD)"
                stroke="#fbbf24"
                strokeWidth={1.5}
                dot={false}
                connectNulls
              />
              <Line
                type="monotone"
                dataKey="sox_twd"
                name="費半 SOX (TWD)"
                stroke="#a78bfa"
                strokeWidth={1.5}
                dot={false}
                connectNulls
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-800/90 bg-[#111827] p-4">
        <h3 className="text-sm font-semibold text-white">產業曝險權重</h3>
        <p className="mb-3 text-[11px] text-slate-400">依總資產（含現金）實際比例</p>
        <div className="space-y-2.5">
          {sectors.map((s) => (
            <div key={s.tag}>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300">{s.tag}</span>
                <span className="tabular-nums font-semibold text-sky-300">{s.weight}%</span>
              </div>
              <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-sky-500/80"
                  style={{ width: `${Math.min(100, Math.max(0, s.weight))}%` }}
                />
              </div>
            </div>
          ))}
          {sectors.length === 0 && (
            <p className="text-xs text-slate-500">尚無持倉資料</p>
          )}
        </div>
      </div>
    </div>
  );
}
