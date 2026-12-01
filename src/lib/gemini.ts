import { GoogleGenAI, Type } from "@google/genai";
import type {
  MacroIndicator,
  ParsedTransactionDraft,
  PortfolioSummary,
} from "@/types/portfolio";
import {
  computeConcentrationMetrics,
  computePortfolioFxAttribution,
  evaluatePositionAlerts,
} from "./quant";
import { taipeiDateString } from "./snapshot";

const MODEL_NAME = process.env.GEMINI_MODEL || "gemini-2.5-flash";

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({ apiKey });
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

/**
 * Parse natural language text OR broker screenshot (base64 image) into structured transactions.
 */
export async function parseTransactionsWithGemini(input: {
  text?: string;
  imageBase64?: string;
  imageMimeType?: string;
  defaultFxRate: number;
}): Promise<ParsedTransactionDraft[]> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error("尚未設定 GEMINI_API_KEY，請於 .env.local 加入金鑰後再使用 AI 記帳功能。");
  }

  const today = taipeiDateString();
  const systemPrompt = `你是台灣與美股個人投資帳務解析專家。
請從使用者提供的文字或券商成交回報/庫存截圖中，精準擷取所有交易紀錄並輸出 JSON 陣列。
規則：
1. 台股代號請統一加上 .TW（上市）或 .TWO（上櫃），例如 2330 -> 2330.TW、0050 -> 0050.TW。
2. 美股代號統一大寫，例如 NVDA、AAPL、TSM。
3. action 只能是 BUY, SELL, DIVIDEND, SPLIT, ADJUSTMENT。
4. 若未註明交易日期，預設使用今天 ${today}。
5. 若為台股，currency 為 TWD、fx_rate 為 1；若為美股，currency 為 USD、未提供匯率則預設 ${input.defaultFxRate}。
6. fee 若未註明則填 0。`;

  const contents: Array<string | { inlineData: { data: string; mimeType: string } }> = [
    systemPrompt,
  ];
  if (input.text) {
    contents.push(`使用者輸入：${input.text}`);
  }
  if (input.imageBase64 && input.imageMimeType) {
    contents.push({
      inlineData: {
        data: input.imageBase64,
        mimeType: input.imageMimeType,
      },
    });
  }

  const response = await ai.models.generateContent({
    model: MODEL_NAME,
    contents,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            symbol: { type: Type.STRING },
            name: { type: Type.STRING },
            market: { type: Type.STRING, enum: ["TW", "US"] },
            currency: { type: Type.STRING, enum: ["TWD", "USD"] },
            action: { type: Type.STRING, enum: ["BUY", "SELL", "DIVIDEND", "SPLIT", "ADJUSTMENT"] },
            shares: { type: Type.NUMBER },
            price: { type: Type.NUMBER },
            fee: { type: Type.NUMBER },
            fx_rate: { type: Type.NUMBER },
            trade_date: { type: Type.STRING },
            notes: { type: Type.STRING },
          },
          required: ["symbol", "action", "shares", "price", "fee", "trade_date"],
        },
      },
    },
  });

  const rawText = response.text?.trim() || "[]";
  const parsed = JSON.parse(rawText) as ParsedTransactionDraft[];
  return parsed.map((item) => ({
    ...item,
    symbol: item.symbol.toUpperCase().trim(),
    fee: Number(item.fee || 0),
    shares: Number(item.shares || 0),
    price: Number(item.price || 0),
    fx_rate: item.currency === "TWD" ? 1 : Number(item.fx_rate || input.defaultFxRate),
  }));
}

export interface WarRoomSignalSnapshot {
  movers: Array<{ symbol: string; name: string; today_pct: number; today_pnl_twd: number }>;
  stopBreaches: Array<{ symbol: string; name: string; price: number; stop_loss: number; breach_pct: number }>;
  nearStops: Array<{ symbol: string; name: string; price: number; stop_loss: number; dist_pct: number }>;
  targetBreakouts: Array<{ symbol: string; name: string; price: number; target: number; exceed_pct: number }>;
  nearTargets: Array<{ symbol: string; name: string; price: number; target: number; dist_pct: number }>;
  concentration: ReturnType<typeof computeConcentrationMetrics>;
  fxAttribution: ReturnType<typeof computePortfolioFxAttribution>;
  lowCashAlert: boolean;
  highCashDragAlert: boolean;
  adrPremium?: { premium_pct: number; tw_price_twd: number; adr_price_usd: number } | null;
  riskMetrics?: {
    max_drawdown_pct: number;
    sharpe_ratio: number | null;
    var_95_1d_twd: number | null;
    annualized_volatility_pct: number | null;
  } | null;
}

/**
 * Deterministic quantitative signal extractor used by both the local fallback brief
 * and the Gemini 2.5 Flash War Room prompt (zero hallucination on risk signals).
 */
export function extractWarRoomSignals(
  summary: PortfolioSummary,
  extra?: {
    adrPremium?: WarRoomSignalSnapshot["adrPremium"];
    riskMetrics?: WarRoomSignalSnapshot["riskMetrics"];
  }
): WarRoomSignalSnapshot {
  const movers: WarRoomSignalSnapshot["movers"] = [];
  const stopBreaches: WarRoomSignalSnapshot["stopBreaches"] = [];
  const nearStops: WarRoomSignalSnapshot["nearStops"] = [];
  const targetBreakouts: WarRoomSignalSnapshot["targetBreakouts"] = [];
  const nearTargets: WarRoomSignalSnapshot["nearTargets"] = [];

  for (const p of summary.positions) {
    const sig = evaluatePositionAlerts(p);
    if (sig.bigMover) {
      movers.push({
        symbol: p.symbol,
        name: p.name,
        today_pct: p.today_change_pct,
        today_pnl_twd: p.today_pnl_twd,
      });
    }
    if (sig.stopBreached && p.stop_loss_price !== null) {
      stopBreaches.push({
        symbol: p.symbol,
        name: p.name,
        price: p.current_price,
        stop_loss: p.stop_loss_price,
        breach_pct: sig.stopBreachPct ?? 0,
      });
    } else if (sig.nearStop && p.stop_loss_price !== null) {
      nearStops.push({
        symbol: p.symbol,
        name: p.name,
        price: p.current_price,
        stop_loss: p.stop_loss_price,
        dist_pct: sig.distToStopPct ?? 0,
      });
    }
    if (sig.targetReached && p.target_price !== null) {
      targetBreakouts.push({
        symbol: p.symbol,
        name: p.name,
        price: p.current_price,
        target: p.target_price,
        exceed_pct: sig.targetExceedPct ?? 0,
      });
    } else if (sig.nearTarget && p.target_price !== null) {
      nearTargets.push({
        symbol: p.symbol,
        name: p.name,
        price: p.current_price,
        target: p.target_price,
        dist_pct: sig.distToTargetPct ?? 0,
      });
    }
  }

  const concentration = computeConcentrationMetrics(summary);
  const fxAttribution = computePortfolioFxAttribution(summary.positions, summary.usd_twd_rate);
  const lowCashAlert = summary.total_equity_twd > 0 && summary.cash_ratio_pct < 10;
  const highCashDragAlert = summary.total_equity_twd > 0 && summary.cash_ratio_pct >= 35;

  return {
    movers,
    stopBreaches,
    nearStops,
    targetBreakouts,
    nearTargets,
    concentration,
    fxAttribution,
    lowCashAlert,
    highCashDragAlert,
    adrPremium: extra?.adrPremium ?? null,
    riskMetrics: extra?.riskMetrics ?? null,
  };
}

/**
 * Generates an on-demand personalized Quant-Grounded War Room brief using Gemini 2.5 Flash
 * (with full deterministic rule-based fallback when GEMINI_API_KEY is not configured).
 */
export async function generateWarRoomBrief(params: {
  summary: PortfolioSummary;
  macro: MacroIndicator[];
  headlines: string[];
  adrPremium?: WarRoomSignalSnapshot["adrPremium"];
  riskMetrics?: WarRoomSignalSnapshot["riskMetrics"];
}): Promise<string> {
  const { summary, macro, headlines, adrPremium, riskMetrics } = params;
  const ai = getGeminiClient();
  const signals = extractWarRoomSignals(summary, { adrPremium, riskMetrics });

  const top10 = summary.positions.slice(0, 10).map((p) => ({
    symbol: p.symbol,
    name: p.name,
    account: p.account_name,
    weight_pct: p.weight_pct,
    price: p.current_price,
    today_pct: p.today_change_pct,
    pnl_twd: p.unrealized_pnl_twd,
    pnl_twd_pct: p.unrealized_pnl_twd_pct,
    pnl_native_pct: p.unrealized_pnl_native_pct,
    target_price: p.target_price,
    stop_loss_price: p.stop_loss_price,
    notes: p.notes,
  }));

  // Deterministic Quant-Grounded War Room Brief when Gemini API Key is not configured
  if (!ai) {
    const sox = macro.find((m) => m.symbol === "^SOX");
    const twii = macro.find((m) => m.symbol === "^TWII");
    const tnx = macro.find((m) => m.symbol === "^TNX");
    const macroParts = [
      twii ? `加權 ${twii.change_pct >= 0 ? "+" : ""}${twii.change_pct}%` : null,
      sox ? `費半 ${sox.change_pct >= 0 ? "+" : ""}${sox.change_pct}%` : null,
      tnx ? `美債10Y ${tnx.price.toFixed(2)}%` : null,
      `USD/TWD ${summary.usd_twd_rate.toFixed(2)}`,
    ].filter(Boolean);

    const stopBreachText =
      signals.stopBreaches.length > 0
        ? signals.stopBreaches
            .map((s) => `${s.symbol}(現價 ${s.price} ≤ 停損 ${s.stop_loss}, ${s.breach_pct}%)`)
            .join("、")
        : "無";

    const targetBreakoutText =
      signals.targetBreakouts.length > 0
        ? signals.targetBreakouts
            .map((t) => `${t.symbol}(現價 ${t.price} ≥ 目標 ${t.target}, +${t.exceed_pct}%)`)
            .join("、")
        : "無";

    const nearWatchItems = [
      ...signals.nearStops.map((s) => `${s.symbol}(距停損僅 +${s.dist_pct}%)`),
      ...signals.nearTargets.map((t) => `${t.symbol}(距目標剩 ${t.dist_pct}%)`),
    ];
    const nearWatchText = nearWatchItems.length > 0 ? nearWatchItems.join("、") : "無";

    const moverText =
      signals.movers.length > 0
        ? signals.movers
            .map((m) => `${m.symbol}(${m.today_pct > 0 ? "+" : ""}${m.today_pct}%)`)
            .join("、")
        : "無超過 ±3% 劇烈異動標的";

    const fxLine =
      signals.fxAttribution.items.length > 0
        ? `美股損益歸因：價差 ${signals.fxAttribution.total_price_pnl_twd >= 0 ? "+" : ""}NT$${Math.round(signals.fxAttribution.total_price_pnl_twd).toLocaleString()} / 匯兌 ${signals.fxAttribution.total_fx_pnl_twd >= 0 ? "+" : ""}NT$${Math.round(signals.fxAttribution.total_fx_pnl_twd).toLocaleString()}`
        : "無美股美元部位匯兌歸因";

    const checklist: string[] = [];
    if (signals.stopBreaches.length > 0) {
      checklist.push(
        `【紀律檢核】${signals.stopBreaches.map((s) => s.symbol).join("、")} 已觸及或跌破停損線，請立即檢視基本面是否變質並決定減碼或嚴格執行停損。`
      );
    }
    if (signals.targetBreakouts.length > 0) {
      checklist.push(
        `【停利評估】${signals.targetBreakouts.map((t) => t.symbol).join("、")} 已突破目標價，建議分批獲利了結或上調停利/移動停損點。`
      );
    }
    if (signals.lowCashAlert) {
      checklist.push(
        `【流動性警戒】現金水位僅 ${summary.cash_ratio_pct}%（低於 10% 警戒），若盤勢回檔恐缺乏加碼子彈，建議逢高適度回收現金。`
      );
    }
    if (signals.highCashDragAlert) {
      checklist.push(
        `【高現金拖累】現金部位高達 ${summary.cash_ratio_pct}%（≥35%），若多頭趨勢延續易產生報酬拖累（Cash Drag），建議規劃分批部署或停泊短債/高息工具。`
      );
    }
    if (signals.adrPremium && Math.abs(signals.adrPremium.premium_pct) >= 20) {
      checklist.push(
        `【ADR 溢價訊號】TSM ADR 相對 2330.TW 溢價達 ${signals.adrPremium.premium_pct > 0 ? "+" : ""}${signals.adrPremium.premium_pct}%，留意美股 ADR 溢價收斂風險或評估換回台股現股。`
      );
    }
    if (tnx && tnx.price >= 5.0) {
      checklist.push(
        `【總經利率警戒】美債 10Y 殖利率升至 ${tnx.price.toFixed(2)}%（≥5%），高估值科技股折現率壓力升溫，留意倉位槓桿。`
      );
    }
    if (signals.concentration.level === "HIGH") {
      checklist.push(
        `【集中度風險】HHI 達 ${signals.concentration.hhi_points}（等效持股 ${signals.concentration.effective_n} 檔，最大權重 ${signals.concentration.top1_symbol} ${signals.concentration.top1_weight_pct}%），留意單一標的波動風險。`
      );
    }
    if (signals.riskMetrics && signals.riskMetrics.var_95_1d_twd !== null) {
      checklist.push(
        `【風險預算參考】歷史最大回撤 ${signals.riskMetrics.max_drawdown_pct}%，單日 95% VaR 約 NT$${Math.round(signals.riskMetrics.var_95_1d_twd).toLocaleString()}（Sharpe ${signals.riskMetrics.sharpe_ratio ?? "N/A"}）。`
      );
    }
    if (checklist.length === 0) {
      checklist.push("目前部位皆在停損與目標價安全區間內，維持既有紀律並定期校準現金水位。");
    }

    return `【量化戰情摘要（本地引擎 · 未設定 GEMINI_API_KEY）】
1. 【盤勢歸因】
• 總資產淨值 NT$${Math.round(summary.total_equity_twd).toLocaleString()}，今日損益 ${summary.today_pnl_twd >= 0 ? "+" : ""}NT$${Math.round(summary.today_pnl_twd).toLocaleString()} (${summary.today_pnl_pct >= 0 ? "+" : ""}${summary.today_pnl_pct}%)；持股 ${summary.invested_ratio_pct}% / 現金 ${summary.cash_ratio_pct}%。
• 總經脈動：${macroParts.join("｜")}。
• ${fxLine}。

2. 【風險與估值警戒】
• 停損跌破警戒：${stopBreachText}
• 目標價突破：${targetBreakoutText}
• 區間逼近（≤5%）：${nearWatchText}
• 盤中異動（≥3%）：${moverText}
• 集中度指標：HHI ${signals.concentration.hhi_points}（等效 ${signals.concentration.effective_n} 檔，前三大佔比 ${signals.concentration.top3_weight_pct}%，風險等級：${signals.concentration.level}）

3. 【今日操作檢核清單】
${checklist.map((item) => `• ${item}`).join("\n")}`;
  }

  const prompt = `你是使用者的專屬華爾街機構級投資戰情幕僚。請根據以下經由量化引擎預先算出的台美股即時持倉、風險指標與總經數據，用繁體中文撰寫一份「350 字以內」的專業戰情簡報。

嚴格規則：
- 必須明確點名所有「已跌破/觸及停損價」與「已突破/觸及目標價」的標的，絕不可遺漏！
- 必須結合 HHI 集中度風險、現金水位與美股匯兌歸因給出具體建議。

格式要求：
1. 【盤勢與匯兌歸因】（2~3 句，結合大盤/費半/美債殖利率/USD/TWD 匯兌歸因）
2. 【停損與目標價紅燈警戒】（明確點名跌破停損、突破目標價、逼近 ≤5% 及異動 ≥3% 的標的）
3. 【今日操作檢核清單】（2~4 個具體可執行 bullet points，結合現金水位、HHI 集中度與投資筆記）

量化數據如下：
- 總資產淨值 (TWD): ${Math.round(summary.total_equity_twd)}
- 今日總損益 (TWD / %): ${Math.round(summary.today_pnl_twd)} (${summary.today_pnl_pct}%)
- 持股水位 vs 現金: ${summary.invested_ratio_pct}% / ${summary.cash_ratio_pct}% (低現金警戒: ${signals.lowCashAlert}, 高現金拖累: ${signals.highCashDragAlert})
- USD/TWD 匯率: ${summary.usd_twd_rate}
- TSM vs 2330.TW ADR 溢價率: ${signals.adrPremium ? `${signals.adrPremium.premium_pct}%` : "N/A"}
- 歷史風險指標 (MDD / Sharpe / 1D 95% VaR): ${signals.riskMetrics ? JSON.stringify(signals.riskMetrics) : "N/A"}
- 美股損益歸因 (TWD): 價差=${signals.fxAttribution.total_price_pnl_twd}, 匯兌=${signals.fxAttribution.total_fx_pnl_twd}, 交互=${signals.fxAttribution.total_interaction_pnl_twd}
- 集中度指標: ${JSON.stringify(signals.concentration)}
- 總經指標: ${JSON.stringify(macro)}
- 前 10 大持股: ${JSON.stringify(top10)}
- 已跌破/觸及停損價: ${JSON.stringify(signals.stopBreaches)}
- 逼近停損價 (≤5%): ${JSON.stringify(signals.nearStops)}
- 已突破/觸及目標價: ${JSON.stringify(signals.targetBreakouts)}
- 逼近目標價 (≤5%): ${JSON.stringify(signals.nearTargets)}
- 今日異動 ≥3%: ${JSON.stringify(signals.movers)}
- 最新市場新聞標題: ${JSON.stringify(headlines.slice(0, 8))}`;

  const response = await ai.models.generateContent({
    model: MODEL_NAME,
    contents: prompt,
  });

  return response.text?.trim() || "無法產生簡報，請稍後再試。";
}
