"use client";

import { useEffect, useState } from "react";
import Papa from "papaparse";
import {
  X,
  Sparkles,
  Upload,
  FileSpreadsheet,
  MessageSquareText,
  PenLine,
  CheckCircle2,
  Trash2,
  Plus,
} from "lucide-react";
import type {
  Account,
  ParsedTransactionDraft,
  PositionValuation,
  Transaction,
  TxAction,
} from "@/types/portfolio";
import { taipeiDateString } from "@/lib/snapshot";

function normalizeTickerInput(raw: string): { normalized: string; autoAppendedTw: boolean } {
  const upper = raw.trim().toUpperCase();
  if (/^\d{4,6}[A-Z]?$/.test(upper)) {
    return { normalized: `${upper}.TW`, autoAppendedTw: true };
  }
  return { normalized: upper, autoAppendedTw: false };
}

/* ============================================================================
 * 1. Fast Asset Ingestion Modal (Manual / NLP / Screenshot OCR / CSV Batch)
 * ============================================================================ */
export function ImportTransactionModal({
  accounts,
  defaultAccountId,
  usdTwdRate,
  geminiConfigured,
  onClose,
  onSuccess,
  onRequestCreateAccount,
}: {
  accounts: Account[];
  defaultAccountId?: string;
  usdTwdRate: number;
  geminiConfigured: boolean;
  onClose: () => void;
  onSuccess: (message?: string) => void;
  onRequestCreateAccount?: () => void;
}) {
  const [tab, setTab] = useState<"MANUAL" | "NLP" | "OCR" | "CSV">("MANUAL");
  const [accountId, setAccountId] = useState(
    defaultAccountId && defaultAccountId !== "ALL"
      ? defaultAccountId
      : (accounts[0]?.id ?? "")
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Manual fields
  const [symbol, setSymbol] = useState("");
  const [name, setName] = useState("");
  const [action, setAction] = useState<TxAction>("BUY");
  const [shares, setShares] = useState("");
  const [price, setPrice] = useState("");
  const [fee, setFee] = useState("0");
  const [fxRate, setFxRate] = useState(String(usdTwdRate));
  const [tradeDate, setTradeDate] = useState(taipeiDateString());

  // NLP / OCR / CSV states
  const [nlpText, setNlpText] = useState("");
  const [drafts, setDrafts] = useState<ParsedTransactionDraft[]>([]);

  const tickerPreview = normalizeTickerInput(symbol);

  async function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const normalizedSymbol = tickerPreview.normalized;
      const numericShares = action === "SPLIT" ? 0 : Number(shares || 0);
      const numericPrice = Number(price || 0);

      if (action === "SPLIT" && numericPrice <= 0) {
        throw new Error("股票分割倍數必須大於 0（例如 10 代表 1 拆 10）。");
      }
      if ((action === "BUY" || action === "SELL") && numericShares <= 0) {
        throw new Error("買進或賣出股數必須大於 0。");
      }

      const res = await fetch("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          account_id: accountId,
          symbol: normalizedSymbol,
          name: name.trim() || undefined,
          action,
          shares: numericShares,
          price: numericPrice,
          fee: action === "SPLIT" ? 0 : Number(fee || 0),
          fx_rate: Number(fxRate || usdTwdRate),
          trade_date: tradeDate,
          source: "MANUAL",
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "新增失敗");
      onSuccess(`已新增 ${normalizedSymbol} (${action}) 交易紀錄`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "新增失敗");
    } finally {
      setLoading(false);
    }
  }

  async function handleNlpParse() {
    if (!nlpText.trim()) return;
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: nlpText, defaultFxRate: usdTwdRate }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "NLP 解析失敗");
      setDrafts(json.drafts || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "NLP 解析失敗");
    } finally {
      setLoading(false);
    }
  }

  async function processImageFile(file: File) {
    setError(null);
    setLoading(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result || "");
          resolve(result.split(",")[1] || "");
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      const res = await fetch("/api/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: base64,
          imageMimeType: file.type || "image/png",
          defaultFxRate: usdTwdRate,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "截圖 OCR 解析失敗");
      setDrafts(json.drafts || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "截圖 OCR 解析失敗");
    } finally {
      setLoading(false);
    }
  }

  async function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    await processImageFile(file);
  }

  async function processCsvFile(file: File) {
    setError(null);
    try {
      // Auto-detect UTF-8 vs Big5 (Taiwanese broker CSV exports often use Big5)
      const buf = await file.arrayBuffer();
      let csvText = new TextDecoder("utf-8").decode(buf);
      if (csvText.includes("\uFFFD")) {
        try {
          csvText = new TextDecoder("big5").decode(buf);
        } catch {
          // Fallback to utf-8 string if big5 decoder unavailable
        }
      }

      Papa.parse<Record<string, string>>(csvText, {
        header: true,
        skipEmptyLines: true,
        complete: (results) => {
          const parsed: ParsedTransactionDraft[] = [];
          for (const row of results.data) {
            const rawSym = (
              row.symbol ||
              row.Symbol ||
              row.Ticker ||
              row["代號"] ||
              row["股票代號"] ||
              row["商品代號"] ||
              ""
            ).trim();
            const { normalized: sym } = normalizeTickerInput(rawSym);
            const rawQtyStr = (
              row.shares ||
              row.Shares ||
              row.Quantity ||
              row["股數"] ||
              row["成交股數"] ||
              row["數量"] ||
              "0"
            ).replace(/,/g, "");
            const rawSh = Number(rawQtyStr);
            const actRaw = (
              row.action ||
              row.Action ||
              row["Buy/Sell"] ||
              row["買賣別"] ||
              row["交易類別"] ||
              (rawSh < 0 ? "SELL" : "BUY")
            ).toUpperCase();
            const act: TxAction =
              actRaw.includes("SELL") || actRaw.includes("賣") || rawSh < 0
                ? "SELL"
                : actRaw.includes("DIV") || actRaw.includes("股利") || actRaw.includes("配息")
                  ? "DIVIDEND"
                  : actRaw.includes("SPLIT") || actRaw.includes("分割")
                    ? "SPLIT"
                    : "BUY";
            const sh = Math.abs(rawSh);
            const pr = Math.abs(
              Number(
                (
                  row.price ||
                  row.Price ||
                  row["T. Price"] ||
                  row["TradePrice"] ||
                  row["成交價"] ||
                  row["成交單價"] ||
                  row["均價"] ||
                  "0"
                ).replace(/,/g, "")
              )
            );
            const fe = Math.abs(
              Number(
                (
                  row.fee ||
                  row.Fee ||
                  row["Comm/Fee"] ||
                  row["IBCommission"] ||
                  row["手續費"] ||
                  "0"
                ).replace(/,/g, "")
              )
            );
            const taxVal = Math.abs(
              Number((row.tax || row.Tax || row["交易稅"] || row["證交稅"] || "0").replace(/,/g, ""))
            );
            const totalFee = (Number.isFinite(fe) ? fe : 0) + (Number.isFinite(taxVal) ? taxVal : 0);
            const fxRaw = (row.fx_rate || row.FxRate || row.FX || row["匯率"] || "").replace(/,/g, "").trim();
            const parsedFx = fxRaw ? Number(fxRaw) : NaN;
            const dtRaw = (
              row.trade_date ||
              row.Date ||
              row["Date/Time"]?.slice(0, 10) ||
              row["TradeDate"] ||
              row["日期"] ||
              row["成交日期"] ||
              tradeDate
            )
              .trim()
              .replace(/\//g, "-");
            const isTw = sym.endsWith(".TW") || sym.endsWith(".TWO");

            // Allow DIVIDEND / SPLIT rows with shares === 0 when price > 0
            const validRow =
              Boolean(sym) &&
              (act === "DIVIDEND" || act === "SPLIT" ? pr > 0 : sh > 0);

            if (validRow) {
              parsed.push({
                symbol: sym,
                action: act,
                shares: Number.isFinite(sh) ? sh : 0,
                price: Number.isFinite(pr) ? pr : 0,
                fee: totalFee,
                fx_rate: isTw
                  ? 1
                  : Number.isFinite(parsedFx) && parsedFx > 0
                    ? parsedFx
                    : usdTwdRate,
                trade_date: dtRaw,
              });
            }
          }
          if (parsed.length === 0) {
            setError(
              "未能從 CSV 辨識出有效欄位（支援台股 Big5/UTF-8 對帳單與 IBKR/Firstrade；若欄位特殊可切至「語音/文字」貼上內容由 AI 解析）。"
            );
          } else {
            setDrafts(parsed);
          }
        },
        error: (err: Error) => setError(`CSV 讀取失敗: ${err.message}`),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "CSV 讀取失敗");
    }
  }

  function handleCsvUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    void processCsvFile(file);
  }

  async function handleConfirmDrafts() {
    if (drafts.length === 0) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transactions: drafts.map((d) => ({
            ...d,
            account_id: accountId,
            source: tab,
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "批次寫入失敗");
      onSuccess(`已批次寫入 ${drafts.length} 筆交易紀錄`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "批次寫入失敗");
    } finally {
      setLoading(false);
    }
  }

  return (
    <ModalShell title="快速記帳與資產匯入" onClose={onClose}>
      {/* Account selector */}
      <div className="mb-3">
        <label className="mb-1 block text-xs text-slate-400">歸屬券商帳戶</label>
        {accounts.length === 0 ? (
          <div className="flex items-center justify-between rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-200">
            <span>尚未建立任何券商帳戶，請先建立帳戶再記帳。</span>
            {onRequestCreateAccount && (
              <button
                type="button"
                onClick={onRequestCreateAccount}
                className="shrink-0 rounded-lg bg-amber-500 px-2.5 py-1 font-bold text-slate-950 hover:bg-amber-400"
              >
                立即建立帳戶
              </button>
            )}
          </div>
        ) : (
          <select
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-[#0d1322] px-3 py-2 text-sm text-white outline-none focus:border-sky-500"
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.market_scope})
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Mode Tabs */}
      <div className="mb-4 grid grid-cols-4 gap-1 rounded-xl bg-[#0d1322] p-1 text-xs">
        {[
          { id: "MANUAL", label: "手動", icon: PenLine },
          { id: "NLP", label: "語音/文字", icon: MessageSquareText },
          { id: "OCR", label: "截圖 OCR", icon: Upload },
          { id: "CSV", label: "CSV 批次", icon: FileSpreadsheet },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setTab(t.id as typeof tab);
              setError(null);
            }}
            className={`flex items-center justify-center gap-1 rounded-lg py-2 font-medium transition ${
              tab === t.id
                ? "bg-sky-500/20 text-sky-300"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <t.icon className="h-3.5 w-3.5" />
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {error && (
        <div className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
          {error}
        </div>
      )}

      {tab === "MANUAL" && (
        <form onSubmit={handleManualSubmit} className="space-y-3 text-sm">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs text-slate-400">
                代號 (純數字自動補 .TW)
              </label>
              <input
                required
                placeholder="2330 或 NVDA"
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-[#0d1322] px-3 py-2 text-white outline-none focus:border-sky-500"
              />
              {tickerPreview.autoAppendedTw && (
                <div className="mt-1 text-[10px] text-sky-400">
                  將自動正規化為 <span className="font-bold">{tickerPreview.normalized}</span>
                  （上櫃請手動加 .TWO）
                </div>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">交易類型</label>
              <select
                value={action}
                onChange={(e) => setAction(e.target.value as TxAction)}
                className="w-full rounded-xl border border-slate-700 bg-[#0d1322] px-3 py-2 text-white outline-none focus:border-sky-500"
              >
                <option value="BUY">買進 (BUY)</option>
                <option value="SELL">賣出 (SELL)</option>
                <option value="DIVIDEND">現金股利 (DIVIDEND)</option>
                <option value="SPLIT">股票分割 (SPLIT)</option>
              </select>
            </div>
          </div>

          {action === "SPLIT" ? (
            <div className="rounded-xl border border-sky-500/20 bg-sky-500/5 p-3">
              <label className="mb-1 block text-xs text-sky-300">
                股票分割倍數（例：1 拆 10 請輸入 10，系統會自動乘股數並除均價）
              </label>
              <input
                required
                type="number"
                step="any"
                placeholder="10"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-[#0d1322] px-3 py-2 text-white outline-none focus:border-sky-500"
              />
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  {action === "DIVIDEND" ? "配息股數 (可填 0)" : "股數"}
                </label>
                <input
                  required={action !== "DIVIDEND"}
                  type="number"
                  step="any"
                  placeholder={action === "DIVIDEND" ? "0 或股數" : "100"}
                  value={shares}
                  onChange={(e) => setShares(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-[#0d1322] px-3 py-2 text-white outline-none focus:border-sky-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  {action === "DIVIDEND" ? "每股股利/總額" : "成交單價"}
                </label>
                <input
                  required
                  type="number"
                  step="any"
                  placeholder={action === "DIVIDEND" ? "4.5" : "1050"}
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-[#0d1322] px-3 py-2 text-white outline-none focus:border-sky-500"
                />
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs text-slate-400">手續費/稅</label>
                  {(tickerPreview.normalized.endsWith(".TW") ||
                    tickerPreview.normalized.endsWith(".TWO")) &&
                    (action === "BUY" || action === "SELL") && (
                      <button
                        type="button"
                        onClick={() => {
                          const gross = (Number(shares) || 0) * (Number(price) || 0);
                          if (gross <= 0) return;
                          const isEtf = /^00\d{2,4}\./.test(tickerPreview.normalized);
                          const brokerFee = Math.max(1, Math.floor(gross * 0.001425 * 0.28));
                          const tax =
                            action === "SELL" ? Math.floor(gross * (isEtf ? 0.001 : 0.003)) : 0;
                          setFee(String(brokerFee + tax));
                        }}
                        className="text-[10px] text-sky-400 hover:underline"
                        title="依 0.1425% × 2.8折 + 賣出證交稅試算"
                      >
                        台股試算
                      </button>
                    )}
                </div>
                <input
                  type="number"
                  step="any"
                  value={fee}
                  onChange={(e) => setFee(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-[#0d1322] px-3 py-2 text-white outline-none focus:border-sky-500"
                />
              </div>
            </div>
          )}

          <div
            className={`grid gap-2 ${
              tickerPreview.normalized.endsWith(".TW") ||
              tickerPreview.normalized.endsWith(".TWO")
                ? "grid-cols-2"
                : "grid-cols-3"
            }`}
          >
            <div>
              <label className="mb-1 block text-xs text-slate-400">標的名稱(選填)</label>
              <input
                placeholder="台積電"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-[#0d1322] px-3 py-2 text-white outline-none focus:border-sky-500"
              />
            </div>
            {!(
              tickerPreview.normalized.endsWith(".TW") ||
              tickerPreview.normalized.endsWith(".TWO")
            ) && (
              <div>
                <label className="mb-1 block text-xs text-slate-400">美股匯率</label>
                <input
                  type="number"
                  step="any"
                  value={fxRate}
                  onChange={(e) => setFxRate(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-[#0d1322] px-3 py-2 text-white outline-none focus:border-sky-500"
                />
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs text-slate-400">交易日期</label>
              <input
                type="date"
                value={tradeDate}
                onChange={(e) => setTradeDate(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-[#0d1322] px-2.5 py-2 text-white outline-none focus:border-sky-500"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-sky-500 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
          >
            {loading ? "寫入中..." : "確認寫入交易"}
          </button>
        </form>
      )}

      {tab === "NLP" && (
        <div className="space-y-3">
          {!geminiConfigured && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-200">
              請於 <code>.env.local</code> 設定 <code>GEMINI_API_KEY</code> 以啟用自然語言解析。
            </div>
          )}
          <textarea
            rows={3}
            placeholder="例如：今天買進 2330 500股 均價 1020 手續費 726，另外賣出 NVDA 10股 145美元"
            value={nlpText}
            onChange={(e) => setNlpText(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-[#0d1322] p-3 text-sm text-white outline-none focus:border-sky-500"
          />
          <button
            type="button"
            onClick={handleNlpParse}
            disabled={loading || !nlpText.trim()}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-500 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-400 disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" />
            {loading ? "Gemini 解析中..." : "解析為預覽確認卡"}
          </button>
        </div>
      )}

      {tab === "OCR" && (
        <div className="space-y-3">
          {!geminiConfigured && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-200">
              請於 <code>.env.local</code> 設定 <code>GEMINI_API_KEY</code> 以啟用券商截圖 OCR。
            </div>
          )}
          <label
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f) void processImageFile(f);
            }}
            className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-700 bg-[#0d1322] p-6 text-center transition hover:border-sky-500/60"
          >
            <Upload className="mb-2 h-7 w-7 text-sky-400" />
            <span className="text-sm font-medium text-slate-200">
              點擊或拖拉上傳券商成交回報 / 庫存截圖
            </span>
            <span className="mt-1 text-xs text-slate-500">支援 PNG / JPG / WebP</span>
            <input
              type="file"
              accept="image/*"
              onChange={handleImageUpload}
              className="hidden"
            />
          </label>
          {loading && <p className="text-center text-xs text-sky-400">Gemini Vision 解析中...</p>}
        </div>
      )}

      {tab === "CSV" && (
        <div className="space-y-3">
          <label
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f) void processCsvFile(f);
            }}
            className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-700 bg-[#0d1322] p-6 text-center transition hover:border-sky-500/60"
          >
            <FileSpreadsheet className="mb-2 h-7 w-7 text-emerald-400" />
            <span className="text-sm font-medium text-slate-200">點擊或拖拉上傳券商對帳單 CSV</span>
            <span className="mt-1 text-xs text-slate-500">
              自動相容台股 Big5 / UTF-8 編碼（元大、永豐、富邦）與美股 IBKR / Firstrade
            </span>
            <input type="file" accept=".csv,text/csv" onChange={handleCsvUpload} className="hidden" />
          </label>
        </div>
      )}

      {/* Preview & Confirm Card for NLP / OCR / CSV */}
      {drafts.length > 0 && (
        <div className="mt-4 space-y-2 border-t border-slate-800 pt-3">
          <div className="flex items-center justify-between text-xs font-semibold text-sky-300">
            <span>預覽確認卡（共 {drafts.length} 筆）</span>
            <button onClick={() => setDrafts([])} className="text-slate-400 hover:text-white">
              清除
            </button>
          </div>
          <div className="max-h-44 space-y-1.5 overflow-y-auto">
            {drafts.map((d, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between rounded-xl border border-slate-800 bg-[#0d1322] px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-bold text-white">{d.symbol}</span>{" "}
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-sky-300">
                    {d.action}
                  </span>
                  <div className="mt-0.5 text-slate-400">
                    {d.shares} 股 @ {d.price}（費 {d.fee}）· {d.trade_date}
                  </div>
                </div>
                <button
                  onClick={() => setDrafts((prev) => prev.filter((_, i) => i !== idx))}
                  className="text-slate-500 hover:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
          <button
            onClick={handleConfirmDrafts}
            disabled={loading}
            className="w-full rounded-xl bg-emerald-500 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            {loading ? "批次入庫中..." : `一鍵確認入庫 (${drafts.length} 筆)`}
          </button>
        </div>
      )}
    </ModalShell>
  );
}

/* ============================================================================
 * 2. Cash Balances & Broker Accounts Modal (Option A: Lightweight Independent)
 * ============================================================================ */
export function CashAccountsModal({
  accounts,
  usdTwdRate,
  onClose,
  onSuccess,
}: {
  accounts: Account[];
  usdTwdRate?: number;
  onClose: () => void;
  onSuccess: (message?: string) => void;
}) {
  const [values, setValues] = useState<Record<string, { twd: string; usd: string }>>(() => {
    const init: Record<string, { twd: string; usd: string }> = {};
    for (const a of accounts) {
      init[a.id] = { twd: String(a.cash_twd), usd: String(a.cash_usd) };
    }
    return init;
  });
  const [externalFlows, setExternalFlows] = useState<Record<string, boolean>>({});
  const [flowNotes, setFlowNotes] = useState<Record<string, string>>({});
  const [newName, setNewName] = useState("");
  const [newScope, setNewScope] = useState<"TW" | "US" | "MULTI">("MULTI");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSaveCash(acc: Account) {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/accounts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: acc.id,
          cash_twd: Number(values[acc.id]?.twd || 0),
          cash_usd: Number(values[acc.id]?.usd || 0),
          external_flow: Boolean(externalFlows[acc.id]),
          usd_twd_rate: usdTwdRate,
          note: flowNotes[acc.id]?.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "更新現金餘額失敗");
      onSuccess(`已更新「${acc.name}」現金餘額${externalFlows[acc.id] ? " (已記錄入金/出金現金流)" : ""}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "更新現金餘額失敗");
    } finally {
      setSaving(false);
    }
  }

  async function handleAddAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newName.trim(),
          broker: newName.trim(),
          market_scope: newScope,
          cash_twd: 0,
          cash_usd: 0,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "新增券商帳戶失敗");
      const createdName = newName.trim();
      setNewName("");
      onSuccess(`已新增券商帳戶「${createdName}」`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "新增券商帳戶失敗");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalShell title="券商帳戶與現金餘額校準" onClose={onClose}>
      <p className="mb-3 text-xs text-slate-400">
        採用輕量獨立現金管理：買賣股票不自動扣現金，直接依券商 App 餘額快速更新即可。
      </p>
      {error && (
        <div className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
          {error}
        </div>
      )}
      <div className="space-y-3">
        {accounts.map((acc) => (
          <div
            key={acc.id}
            className="rounded-xl border border-slate-800 bg-[#0d1322] p-3 text-xs"
          >
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-semibold text-white">{acc.name}</span>
              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-sky-300">
                {acc.market_scope}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] text-slate-400">台幣現金 (TWD)</label>
                <input
                  type="number"
                  step="any"
                  value={values[acc.id]?.twd ?? "0"}
                  onChange={(e) =>
                    setValues((prev) => ({
                      ...prev,
                      [acc.id]: { ...prev[acc.id], twd: e.target.value },
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-sm text-white outline-none focus:border-sky-500"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400">美金現金 (USD)</label>
                <input
                  type="number"
                  step="any"
                  value={values[acc.id]?.usd ?? "0"}
                  onChange={(e) =>
                    setValues((prev) => ({
                      ...prev,
                      [acc.id]: { ...prev[acc.id], usd: e.target.value },
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-sm text-white outline-none focus:border-sky-500"
                />
              </div>
            </div>
            <label className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(externalFlows[acc.id])}
                onChange={(e) =>
                  setExternalFlows((prev) => ({ ...prev, [acc.id]: e.target.checked }))
                }
                className="rounded border-slate-700 bg-slate-900 text-sky-500 focus:ring-0"
              />
              <span>標記為外部入金/出金（記錄現金流修正 TWR 報酬率）</span>
            </label>
            {externalFlows[acc.id] && (
              <input
                type="text"
                placeholder="備註（如：薪資定期入金、換匯出金等）"
                value={flowNotes[acc.id] || ""}
                onChange={(e) =>
                  setFlowNotes((prev) => ({ ...prev, [acc.id]: e.target.value }))
                }
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#111827] px-2.5 py-1 text-xs text-white outline-none focus:border-sky-500"
              />
            )}
            <button
              onClick={() => handleSaveCash(acc)}
              disabled={saving}
              className="mt-2.5 w-full rounded-lg bg-sky-500/20 py-1.5 font-semibold text-sky-300 transition hover:bg-sky-500/30 disabled:opacity-50"
            >
              更新 {acc.name} 現金
            </button>
          </div>
        ))}
      </div>

      <form onSubmit={handleAddAccount} className="mt-4 border-t border-slate-800 pt-3">
        <div className="mb-2 text-xs font-semibold text-slate-300">新增券商帳戶</div>
        <div className="flex gap-2">
          <input
            placeholder="例：富邦台股、Firstrade"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            className="flex-1 rounded-xl border border-slate-700 bg-[#0d1322] px-3 py-2 text-xs text-white outline-none focus:border-sky-500"
          />
          <select
            value={newScope}
            onChange={(e) => setNewScope(e.target.value as "TW" | "US" | "MULTI")}
            className="rounded-xl border border-slate-700 bg-[#0d1322] px-2 text-xs text-white"
          >
            <option value="TW">TW</option>
            <option value="US">US</option>
            <option value="MULTI">MULTI</option>
          </select>
          <button
            type="submit"
            disabled={saving}
            className="flex items-center gap-1 rounded-xl bg-slate-800 px-3 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" /> 新增
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

/* ============================================================================
 * 3. Quick Reconcile Modal (ADJUSTMENT entry)
 * ============================================================================ */
export function ReconcileModal({
  position,
  usdTwdRate,
  onClose,
  onSuccess,
}: {
  position: PositionValuation;
  usdTwdRate: number;
  onClose: () => void;
  onSuccess: (message?: string) => void;
}) {
  const impliedCostFx =
    position.currency === "USD" &&
    position.avg_cost_native > 0 &&
    position.avg_cost_twd > 0
      ? Number((position.avg_cost_twd / position.avg_cost_native).toFixed(4))
      : usdTwdRate;

  const [shares, setShares] = useState(String(position.current_shares));
  const [avgCost, setAvgCost] = useState(String(position.avg_cost_native));
  const [fxRate, setFxRate] = useState(
    position.currency === "TWD" ? "1" : String(impliedCostFx)
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          account_id: position.account_id,
          symbol: position.symbol,
          action: "ADJUSTMENT",
          shares: Number(shares),
          price: Number(avgCost),
          fee: 0,
          fx_rate: Number(fxRate || 1),
          trade_date: taipeiDateString(),
          source: "MANUAL",
          notes: "一鍵對帳校準",
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "對帳校準寫入失敗");
      onSuccess(`已完成 ${position.symbol} 對帳校準`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "對帳校準寫入失敗");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalShell title={`一鍵對帳校準 · ${position.symbol}`} onClose={onClose}>
      <p className="mb-3 text-xs text-slate-400">
        直接輸入「{position.account_name}」券商 App 顯示的實際股數與均價，系統將寫入一筆{" "}
        <code>ADJUSTMENT</code> 校準分錄，維持帳務 100% 吻合。
      </p>
      {error && (
        <div className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
          {error}
        </div>
      )}
      <form onSubmit={handleSubmit} className="space-y-3 text-sm">
        <div>
          <label className="mb-1 block text-xs text-slate-400">實際持有股數</label>
          <input
            required
            type="number"
            step="any"
            value={shares}
            onChange={(e) => setShares(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-[#0d1322] px-3 py-2 text-white outline-none focus:border-sky-500"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-slate-400">
            實際均價 ({position.currency})
          </label>
          <input
            required
            type="number"
            step="any"
            value={avgCost}
            onChange={(e) => setAvgCost(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-[#0d1322] px-3 py-2 text-white outline-none focus:border-sky-500"
          />
        </div>
        {position.currency === "USD" && (
          <div>
            <label className="mb-1 block text-xs text-slate-400">
              成本基準匯率 (預設保留原隱含匯率 {impliedCostFx}，現匯 {usdTwdRate})
            </label>
            <input
              type="number"
              step="any"
              value={fxRate}
              onChange={(e) => setFxRate(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-[#0d1322] px-3 py-2 text-white outline-none focus:border-sky-500"
            />
          </div>
        )}
        <button
          type="submit"
          disabled={saving}
          className="w-full rounded-xl bg-amber-500 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
        >
          {saving ? "校準中..." : "確認寫入校準分錄"}
        </button>
      </form>
    </ModalShell>
  );
}

/* ============================================================================
 * 4. Edit Valuation Targets & Notes Modal
 * ============================================================================ */
export function AssetTargetModal({
  position,
  onClose,
  onSuccess,
}: {
  position: PositionValuation;
  onClose: () => void;
  onSuccess: (message?: string) => void;
}) {
  const [sectorTag, setSectorTag] = useState(position.sector_tag);
  const [targetPrice, setTargetPrice] = useState(
    position.target_price !== null ? String(position.target_price) : ""
  );
  const [stopLossPrice, setStopLossPrice] = useState(
    position.stop_loss_price !== null ? String(position.stop_loss_price) : ""
  );
  const [notes, setNotes] = useState(position.notes || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/assets", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol: position.symbol,
          name: position.name,
          market: position.market,
          currency: position.currency,
          sector_tag: sectorTag,
          target_price: targetPrice ? Number(targetPrice) : null,
          stop_loss_price: stopLossPrice ? Number(stopLossPrice) : null,
          notes,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "儲存估值設定失敗");
      onSuccess(`已更新 ${position.symbol} 估值目標與投資筆記`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "儲存估值設定失敗");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalShell title={`估值設定與投資筆記 · ${position.symbol}`} onClose={onClose}>
      {error && (
        <div className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
          {error}
        </div>
      )}
      <form onSubmit={handleSubmit} className="space-y-3 text-sm">
        <div>
          <label className="mb-1 block text-xs text-slate-400">自訂產業標籤</label>
          <input
            value={sectorTag}
            onChange={(e) => setSectorTag(e.target.value)}
            placeholder="AI_Hardware / Semiconductor / Shipping"
            className="w-full rounded-xl border border-slate-700 bg-[#0d1322] px-3 py-2 text-white outline-none focus:border-sky-500"
          />
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="mb-1 block text-xs text-slate-400">
              停利 / 目標價 ({position.currency})
            </label>
            <input
              type="number"
              step="any"
              value={targetPrice}
              onChange={(e) => setTargetPrice(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-[#0d1322] px-3 py-2 text-white outline-none focus:border-sky-500"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">
              停損 / 警戒價 ({position.currency})
            </label>
            <input
              type="number"
              step="any"
              value={stopLossPrice}
              onChange={(e) => setStopLossPrice(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-[#0d1322] px-3 py-2 text-white outline-none focus:border-sky-500"
            />
          </div>
        </div>
        <div>
          <label className="mb-1 block text-xs text-slate-400">
            投資邏輯筆記（供 AI 戰情簡報讀取）
          </label>
          <textarea
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-[#0d1322] p-3 text-xs text-white outline-none focus:border-sky-500"
          />
        </div>
        <button
          type="submit"
          disabled={saving}
          className="w-full rounded-xl bg-sky-500 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
        >
          {saving ? "儲存中..." : "儲存估值與筆記"}
        </button>
      </form>
    </ModalShell>
  );
}

/* ============================================================================
 * 5. Pending Corporate Actions (Dividends) Confirmation Modal
 * ============================================================================ */
export function PendingDividendsModal({
  pending,
  onClose,
  onSuccess,
}: {
  pending: Transaction[];
  onClose: () => void;
  onSuccess: (message?: string) => void;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, { price: string; fee: string }>>(() => {
    const init: Record<string, { price: string; fee: string }> = {};
    for (const tx of pending) {
      init[tx.id] = { price: String(tx.price), fee: String(tx.fee || 0) };
    }
    return init;
  });

  async function handleConfirm(tx: Transaction) {
    setBusyId(tx.id);
    setError(null);
    const ed = edits[tx.id];
    try {
      const res = await fetch("/api/transactions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: tx.id,
          price: ed ? Number(ed.price) : tx.price,
          fee: ed ? Number(ed.fee) : tx.fee,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "確認入帳失敗");
      onSuccess(`已確認 ${tx.symbol} 除權息入帳`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "確認入帳失敗");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(tx: Transaction) {
    setBusyId(tx.id);
    setError(null);
    try {
      const res = await fetch(`/api/transactions?id=${encodeURIComponent(tx.id)}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "忽略草稿失敗");
      onSuccess(`已忽略 ${tx.symbol} 除權息草稿`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "忽略草稿失敗");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <ModalShell title="待確認除權息草稿（可微調稅費）" onClose={onClose}>
      {error && (
        <div className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
          {error}
        </div>
      )}
      <div className="space-y-2.5">
        {pending.map((tx) => {
          const edPrice = Number(edits[tx.id]?.price ?? tx.price) || 0;
          const edFee = Number(edits[tx.id]?.fee ?? tx.fee) || 0;
          const gross = tx.shares > 0 ? tx.shares * edPrice : edPrice;
          const net = Math.max(0, gross - edFee);
          return (
            <div
              key={tx.id}
              className="rounded-xl border border-amber-500/25 bg-[#0d1322] p-3 text-xs"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-white">{tx.symbol}</span>
                <span className="text-slate-400">{tx.trade_date}</span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-slate-400">每股股利</label>
                  <input
                    type="number"
                    step="any"
                    value={edits[tx.id]?.price ?? String(tx.price)}
                    onChange={(e) =>
                      setEdits((prev) => ({
                        ...prev,
                        [tx.id]: { price: e.target.value, fee: prev[tx.id]?.fee ?? String(tx.fee) },
                      }))
                    }
                    className="mt-0.5 w-full rounded-lg border border-slate-700 bg-[#111827] px-2 py-1 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400">預扣稅/匯費 (如美股30%)</label>
                  <input
                    type="number"
                    step="any"
                    value={edits[tx.id]?.fee ?? String(tx.fee)}
                    onChange={(e) =>
                      setEdits((prev) => ({
                        ...prev,
                        [tx.id]: { price: prev[tx.id]?.price ?? String(tx.price), fee: e.target.value },
                      }))
                    }
                    className="mt-0.5 w-full rounded-lg border border-slate-700 bg-[#111827] px-2 py-1 text-xs text-white"
                  />
                </div>
              </div>
              <div className="mt-2 text-slate-300">
                實領淨額：{" "}
                <span className="tabular-nums font-semibold text-amber-300">
                  {net.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                </span>{" "}
                <span className="text-[10px] text-slate-500">({tx.shares} 股)</span>
              </div>
              {tx.notes && <div className="mt-1 text-[11px] text-slate-400">{tx.notes}</div>}
              <div className="mt-2.5 flex gap-2">
                <button
                  onClick={() => handleConfirm(tx)}
                  disabled={busyId === tx.id}
                  className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-emerald-500/20 py-1.5 font-semibold text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> 確認入帳
                </button>
                <button
                  onClick={() => handleDelete(tx)}
                  disabled={busyId === tx.id}
                  className="rounded-lg bg-slate-800 px-3 py-1.5 text-slate-400 hover:text-rose-400 disabled:opacity-50"
                >
                  忽略
                </button>
              </div>
            </div>
          );
        })}
        {pending.length === 0 && (
          <p className="py-4 text-center text-xs text-slate-400">目前沒有待確認草稿。</p>
        )}
      </div>
    </ModalShell>
  );
}

/* ============================================================================
 * 5b. Edit Existing Ledger Transaction Modal
 * ============================================================================ */
export function EditTransactionModal({
  tx,
  accounts,
  onClose,
  onSuccess,
}: {
  tx: Transaction;
  accounts: Account[];
  onClose: () => void;
  onSuccess: (message?: string) => void;
}) {
  const [accountId, setAccountId] = useState(tx.account_id);
  const [shares, setShares] = useState(String(tx.shares));
  const [price, setPrice] = useState(String(tx.price));
  const [fee, setFee] = useState(String(tx.fee));
  const [fxRate, setFxRate] = useState(String(tx.fx_rate));
  const [tradeDate, setTradeDate] = useState(tx.trade_date);
  const [notes, setNotes] = useState(tx.notes || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isTw = tx.symbol.endsWith(".TW") || tx.symbol.endsWith(".TWO");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/transactions", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: tx.id,
          account_id: accountId,
          shares: Number(shares),
          price: Number(price),
          fee: Number(fee || 0),
          fx_rate: isTw ? 1 : Number(fxRate || 32.3),
          trade_date: tradeDate,
          notes,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "更新交易失敗");
      onSuccess(`已更新 ${tx.symbol} 交易紀錄`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "更新交易失敗");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalShell title={`編輯交易 · ${tx.symbol} (${tx.action})`} onClose={onClose}>
      {error && (
        <div className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
          {error}
        </div>
      )}
      <form onSubmit={handleSubmit} className="space-y-3 text-sm">
        <div>
          <label className="mb-1 block text-xs text-slate-400">券商帳戶</label>
          <select
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-[#0d1322] px-3 py-2 text-white outline-none focus:border-sky-500"
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="mb-1 block text-xs text-slate-400">股數</label>
            <input
              type="number"
              step="any"
              value={shares}
              onChange={(e) => setShares(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-[#0d1322] px-3 py-2 text-white outline-none focus:border-sky-500"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">單價</label>
            <input
              type="number"
              step="any"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-[#0d1322] px-3 py-2 text-white outline-none focus:border-sky-500"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">手續費/稅</label>
            <input
              type="number"
              step="any"
              value={fee}
              onChange={(e) => setFee(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-[#0d1322] px-3 py-2 text-white outline-none focus:border-sky-500"
            />
          </div>
        </div>
        <div className={`grid gap-2 ${isTw ? "grid-cols-1" : "grid-cols-2"}`}>
          {!isTw && (
            <div>
              <label className="mb-1 block text-xs text-slate-400">匯率 (USD/TWD)</label>
              <input
                type="number"
                step="any"
                value={fxRate}
                onChange={(e) => setFxRate(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-[#0d1322] px-3 py-2 text-white outline-none focus:border-sky-500"
              />
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs text-slate-400">交易日期</label>
            <input
              type="date"
              value={tradeDate}
              onChange={(e) => setTradeDate(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-[#0d1322] px-3 py-2 text-white outline-none focus:border-sky-500"
            />
          </div>
        </div>
        <div>
          <label className="mb-1 block text-xs text-slate-400">備註</label>
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-[#0d1322] px-3 py-2 text-white outline-none focus:border-sky-500"
          />
        </div>
        <button
          type="submit"
          disabled={saving}
          className="w-full rounded-xl bg-sky-500 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
        >
          {saving ? "儲存中..." : "儲存交易修改"}
        </button>
      </form>
    </ModalShell>
  );
}

/* ============================================================================
 * 6. AI War Room Brief Modal (Mobile & Tablet)
 * ============================================================================ */
export function AiBriefModal({
  brief,
  scopeLabel,
  loading,
  error,
  onRegenerate,
  onClose,
}: {
  brief: string | null;
  scopeLabel: string;
  loading: boolean;
  error: string | null;
  onRegenerate: () => void;
  onClose: () => void;
}) {
  return (
    <ModalShell title={`AI 戰情室即時簡報 · ${scopeLabel}`} onClose={onClose}>
      {loading ? (
        <div className="flex flex-col items-center justify-center py-10 text-center">
          <Sparkles className="mb-3 h-8 w-8 animate-pulse text-sky-400" />
          <p className="text-sm font-medium text-slate-200">
            正在計算停損/目標價警戒、HHI 集中度與匯兌歸因...
          </p>
          <p className="mt-1 text-xs text-slate-400">Quant-Grounded War Room 分析中</p>
        </div>
      ) : error ? (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
          {error}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="whitespace-pre-wrap rounded-xl border border-slate-800 bg-[#0d1322] p-4 text-xs leading-relaxed text-slate-200">
            {brief}
          </div>
          <button
            onClick={onRegenerate}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-sky-500/20 py-2.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/30"
          >
            <Sparkles className="h-3.5 w-3.5" /> 重新生成最新簡報
          </button>
        </div>
      )}
    </ModalShell>
  );
}

function ModalShell({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-slate-800 bg-[#111827] p-5 shadow-2xl sm:rounded-2xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-bold text-white">{title}</h2>
          <button
            onClick={onClose}
            aria-label="關閉視窗"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-800/80 text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
