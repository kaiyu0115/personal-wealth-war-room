"use client";

import { useMemo, useState } from "react";
import { Calculator, CheckCircle2, AlertTriangle, ArrowRightCircle } from "lucide-react";
import type { Account, PortfolioSummary } from "@/types/portfolio";
import { computePositionSize } from "@/lib/quant";
import { taipeiDateString } from "@/lib/snapshot";
import { formatTwd, formatUsd } from "./format";

interface Props {
  accounts: Account[];
  summary: PortfolioSummary;
  onCreateOrderSuccess: () => void;
}

export function PositionSizerPanel({ accounts, summary, onCreateOrderSuccess }: Props) {
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [symbol, setSymbol] = useState("2330.TW");
  const [entryPrice, setEntryPrice] = useState("1080");
  const [stopLossPrice, setStopLossPrice] = useState("1000");
  const [targetPrice, setTargetPrice] = useState("1260");
  const [riskMode, setRiskMode] = useState<"PCT" | "FIXED">("PCT");
  const [riskPct, setRiskPct] = useState("1.0");
  const [riskFixedTwd, setRiskFixedTwd] = useState("30000");
  const [twBoardLotOnly, setTwBoardLotOnly] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const selectedAccount = accounts.find((a) => a.id === accountId) ?? accounts[0];
  const symUpper = symbol.trim().toUpperCase();
  const isTw = /^\d{4,6}$/.test(symUpper) || symUpper.endsWith(".TW") || symUpper.endsWith(".TWO");
  const normalizedSym = /^\d{4,6}$/.test(symUpper) ? `${symUpper}.TW` : symUpper;
  const currency: "TWD" | "USD" = isTw ? "TWD" : "USD";

  const maxRiskTwd = useMemo(() => {
    if (riskMode === "FIXED") return Number(riskFixedTwd) || 0;
    const pct = Number(riskPct) || 0;
    return (summary.total_equity_twd * pct) / 100;
  }, [riskMode, riskFixedTwd, riskPct, summary.total_equity_twd]);

  const existingSymbolValueTwd = useMemo(() => {
    return summary.positions
      .filter((p) => p.symbol === normalizedSym)
      .reduce((acc, p) => acc + p.market_value_twd, 0);
  }, [summary.positions, normalizedSym]);

  const accountCashNative = selectedAccount
    ? currency === "TWD"
      ? selectedAccount.cash_twd
      : selectedAccount.cash_usd
    : 0;

  const result = useMemo(() => {
    return computePositionSize({
      symbol: normalizedSym,
      currency,
      entryPrice: Number(entryPrice) || 0,
      stopLossPrice: Number(stopLossPrice) || 0,
      targetPrice: targetPrice ? Number(targetPrice) : null,
      maxRiskTwd,
      accountCashNative,
      usdTwdRate: summary.usd_twd_rate,
      currentEquityTwd: summary.total_equity_twd,
      existingSymbolValueTwd,
      twBoardLotOnly,
    });
  }, [
    normalizedSym,
    currency,
    entryPrice,
    stopLossPrice,
    targetPrice,
    maxRiskTwd,
    accountCashNative,
    summary.usd_twd_rate,
    summary.total_equity_twd,
    existingSymbolValueTwd,
    twBoardLotOnly,
  ]);

  async function handleCommitAsBuy() {
    if (!result.valid || result.recommended_shares <= 0 || !selectedAccount) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          account_id: selectedAccount.id,
          symbol: normalizedSym,
          action: "BUY",
          shares: result.recommended_shares,
          price: Number(entryPrice),
          fee: 0,
          fx_rate: currency === "TWD" ? 1 : summary.usd_twd_rate,
          trade_date: taipeiDateString(),
          source: "MANUAL",
          target_price: targetPrice ? Number(targetPrice) : null,
          stop_loss_price: Number(stopLossPrice),
          notes: `Position Sizer 試算下單（停損 ${stopLossPrice}，R:R ${result.reward_risk_ratio ?? "-"}）`,
        }),
      });
      if (!res.ok) throw new Error("寫入失敗");
      setFeedback(`已將 ${normalizedSym} ${result.recommended_shares} 股寫入「${selectedAccount.name}」交易帳本。`);
      onCreateOrderSuccess();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "寫入失敗");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="rounded-2xl border border-slate-800/90 bg-[#111827] p-4 sm:p-5">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400">
            <Calculator className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-white">下單前倉位規模與風報比試算 (Position Sizer)</h3>
            <p className="text-[11px] text-slate-400">
              以「單筆最大可承受虧損」反推紀律股數，同步檢查帳戶現金與買後權重
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left Inputs */}
        <div className="space-y-3 text-xs lg:col-span-6">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-slate-400">下單券商帳戶</label>
              <select
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-[#0d1322] px-3 py-2 text-sm text-white outline-none focus:border-sky-500"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}（{a.market_scope}）
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-slate-400">標的代號（自動判斷台/美股）</label>
              <input
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                placeholder="2330.TW 或 NVDA"
                className="w-full rounded-xl border border-slate-700 bg-[#0d1322] px-3 py-2 text-sm text-white outline-none focus:border-sky-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block text-slate-400">預計進場價 ({currency})</label>
              <input
                type="number"
                step="any"
                value={entryPrice}
                onChange={(e) => setEntryPrice(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-[#0d1322] px-3 py-2 text-sm text-white outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-400">紀律停損價 ({currency})</label>
              <input
                type="number"
                step="any"
                value={stopLossPrice}
                onChange={(e) => setStopLossPrice(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-[#0d1322] px-3 py-2 text-sm text-white outline-none focus:border-rose-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-400">停利目標價 (選填)</label>
              <input
                type="number"
                step="any"
                value={targetPrice}
                onChange={(e) => setTargetPrice(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-[#0d1322] px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-medium text-slate-300">單筆最大可承受虧損 (Risk Budget)</span>
              <div className="flex rounded-lg bg-slate-900 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setRiskMode("PCT")}
                  className={`rounded-md px-2 py-0.5 ${
                    riskMode === "PCT" ? "bg-sky-500/20 text-sky-300" : "text-slate-400"
                  }`}
                >
                  總淨值 %
                </button>
                <button
                  type="button"
                  onClick={() => setRiskMode("FIXED")}
                  className={`rounded-md px-2 py-0.5 ${
                    riskMode === "FIXED" ? "bg-sky-500/20 text-sky-300" : "text-slate-400"
                  }`}
                >
                  固定台幣
                </button>
              </div>
            </div>

            {riskMode === "PCT" ? (
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={0.25}
                  max={3}
                  step={0.25}
                  value={riskPct}
                  onChange={(e) => setRiskPct(e.target.value)}
                  className="flex-1 accent-sky-400"
                />
                <span className="tabular-nums w-28 text-right font-semibold text-sky-300">
                  {riskPct}% ({formatTwd(maxRiskTwd)})
                </span>
              </div>
            ) : (
              <input
                type="number"
                step="1000"
                value={riskFixedTwd}
                onChange={(e) => setRiskFixedTwd(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#111827] px-3 py-1.5 text-sm text-white outline-none focus:border-sky-500"
              />
            )}

            {isTw && (
              <label className="mt-2.5 flex cursor-pointer items-center gap-2 text-[11px] text-slate-400">
                <input
                  type="checkbox"
                  checked={twBoardLotOnly}
                  onChange={(e) => setTwBoardLotOnly(e.target.checked)}
                  className="rounded border-slate-600 bg-slate-900 accent-sky-500"
                />
                僅限台股整張（1,000 股倍數，不買零股）
              </label>
            )}
          </div>
        </div>

        {/* Right Output Ticket */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-[#0d1322] p-4 lg:col-span-6">
          {!result.valid ? (
            <div className="flex h-full items-center justify-center text-xs text-rose-300">
              {result.error}
            </div>
          ) : (
            <>
              <div className="space-y-3">
                <div className="flex items-baseline justify-between border-b border-slate-800/80 pb-3">
                  <div>
                    <div className="text-[11px] text-slate-400">建議紀律買進股數</div>
                    <div className="tabular-nums mt-0.5 text-2xl font-bold text-white">
                      {result.recommended_shares.toLocaleString("en-US")}{" "}
                      <span className="text-sm font-normal text-slate-400">股</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[11px] text-slate-400">預期風報比 (R:R)</div>
                    <div
                      className={`tabular-nums mt-0.5 text-xl font-bold ${
                        result.reward_risk_ratio !== null && result.reward_risk_ratio >= 2
                          ? "text-emerald-400"
                          : result.reward_risk_ratio !== null && result.reward_risk_ratio >= 1.5
                            ? "text-amber-300"
                            : "text-rose-400"
                      }`}
                    >
                      {result.reward_risk_ratio !== null ? `1 : ${result.reward_risk_ratio}` : "—"}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-xl bg-[#111827] p-2.5">
                    <div className="text-[10px] text-slate-400">所需資金</div>
                    <div className="tabular-nums mt-0.5 font-semibold text-white">
                      {currency === "USD"
                        ? formatUsd(result.required_capital_native)
                        : formatTwd(result.required_capital_twd)}
                    </div>
                    {currency === "USD" && (
                      <div className="tabular-nums text-[10px] text-slate-400">
                        約 {formatTwd(result.required_capital_twd)}
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl bg-[#111827] p-2.5">
                    <div className="text-[10px] text-slate-400">實際停損風險 (距停損 -{result.stop_distance_pct}%)</div>
                    <div className="tabular-nums mt-0.5 font-semibold text-rose-400">
                      -{formatTwd(result.actual_risk_twd)}
                    </div>
                    <div className="tabular-nums text-[10px] text-slate-400">
                      佔總資產 {result.actual_risk_equity_pct}%
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#111827] p-2.5">
                    <div className="text-[10px] text-slate-400">買入後單一標的權重</div>
                    <div
                      className={`tabular-nums mt-0.5 font-semibold ${
                        result.post_trade_weight_pct >= 30 ? "text-amber-300" : "text-sky-300"
                      }`}
                    >
                      {result.post_trade_weight_pct}%
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#111827] p-2.5">
                    <div className="text-[10px] text-slate-400">
                      {selectedAccount?.name} 可用現金
                    </div>
                    <div className="mt-0.5 flex items-center gap-1 font-semibold">
                      {result.cash_sufficient ? (
                        <span className="inline-flex items-center gap-1 text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" /> 充足
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-rose-400">
                          <AlertTriangle className="h-3.5 w-3.5" /> 缺{" "}
                          {currency === "USD"
                            ? formatUsd(result.cash_shortfall_native)
                            : formatTwd(result.cash_shortfall_native)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-4 space-y-2">
                {feedback && (
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-300">
                    {feedback}
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleCommitAsBuy}
                  disabled={submitting || result.recommended_shares <= 0}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-sky-500 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
                >
                  <ArrowRightCircle className="h-4 w-4" />
                  {submitting
                    ? "寫入帳本中..."
                    : `一鍵記錄為 ${normalizedSym} 買進 (${result.recommended_shares} 股)`}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
