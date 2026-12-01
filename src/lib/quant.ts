import type {
  DailySnapshot,
  PortfolioSummary,
  PositionValuation,
  QuoteData,
} from "@/types/portfolio";

export interface FxAttributionItem {
  symbol: string;
  account_id: string;
  account_name: string;
  cost_fx: number;
  current_fx: number;
  price_return_pct: number;
  fx_return_pct: number;
  interaction_return_pct: number;
  total_twd_return_pct: number;
  price_pnl_twd: number;
  fx_pnl_twd: number;
  interaction_pnl_twd: number;
  total_pnl_twd: number;
}

export interface PortfolioFxAttribution {
  total_price_pnl_twd: number;
  total_fx_pnl_twd: number;
  total_interaction_pnl_twd: number;
  total_usd_positions_pnl_twd: number;
  items: FxAttributionItem[];
}

export interface ConcentrationMetrics {
  hhi: number; // 0..1 (on invested stock weights)
  hhi_points: number; // 0..10000
  effective_n: number; // 1 / HHI
  top1_symbol: string | null;
  top1_weight_pct: number; // % of total equity
  top3_weight_pct: number; // % of total equity
  level: "HIGH" | "MODERATE" | "DIVERSIFIED";
  alerts: string[];
}

export interface RiskMetrics {
  sample_count: number;
  insufficient_data: boolean;
  annualized_return_pct: number | null;
  annualized_volatility_pct: number | null;
  sharpe_ratio: number | null;
  sortino_ratio: number | null;
  max_drawdown_pct: number;
  var_95_1d_twd: number | null;
  risk_free_rate_pct: number;
}

export interface AdrPremiumResult {
  tw_symbol: string;
  adr_symbol: string;
  tw_price_twd: number;
  adr_price_usd: number;
  implied_adr_fair_usd: number;
  premium_pct: number;
  usd_twd_rate: number;
}

export interface StressTestInput {
  summary: PortfolioSummary;
  marketShockPct: number; // e.g., -10 for -10%
  targetUsdTwd: number; // e.g., 30.5
  yieldShockBps: number; // e.g., +50 bps
}

export interface StressTestResult {
  current_equity_twd: number;
  projected_equity_twd: number;
  delta_equity_twd: number;
  delta_equity_pct: number;
  equity_shock_twd: number;
  fx_shock_twd: number;
  yield_shock_twd: number;
  top_impacts: Array<{
    symbol: string;
    account_name: string;
    delta_twd: number;
    delta_pct: number;
  }>;
}

export interface PositionAlertSignals {
  stopBreached: boolean;
  stopBreachPct: number | null; // negative or 0 when breached
  nearStop: boolean;
  distToStopPct: number | null;
  targetReached: boolean;
  targetExceedPct: number | null; // positive or 0 when reached
  nearTarget: boolean;
  distToTargetPct: number | null;
  bigMover: boolean;
  hasAnyPriceAlert: boolean;
}

/**
 * Evaluates stop-loss breach, near-stop, target breakout, near-target, and >=3% daily move independently.
 */
export function evaluatePositionAlerts(p: PositionValuation): PositionAlertSignals {
  const px = p.current_price;
  const hasPrice = px > 0;

  let stopBreached = false;
  let stopBreachPct: number | null = null;
  let nearStop = false;
  let distToStopPct: number | null = null;

  if (hasPrice && p.stop_loss_price !== null && p.stop_loss_price > 0) {
    distToStopPct = round2(((px - p.stop_loss_price) / p.stop_loss_price) * 100);
    if (px <= p.stop_loss_price) {
      stopBreached = true;
      stopBreachPct = distToStopPct;
    } else if (distToStopPct <= 5) {
      nearStop = true;
    }
  }

  let targetReached = false;
  let targetExceedPct: number | null = null;
  let nearTarget = false;
  let distToTargetPct: number | null = null;

  if (hasPrice && p.target_price !== null && p.target_price > 0) {
    distToTargetPct = round2(((p.target_price - px) / p.target_price) * 100);
    if (px >= p.target_price) {
      targetReached = true;
      targetExceedPct = round2(((px - p.target_price) / p.target_price) * 100);
    } else if (distToTargetPct <= 5) {
      nearTarget = true;
    }
  }

  const bigMover = Math.abs(p.today_change_pct) >= 3;
  const hasAnyPriceAlert = stopBreached || nearStop || targetReached || nearTarget;

  return {
    stopBreached,
    stopBreachPct,
    nearStop,
    distToStopPct,
    targetReached,
    targetExceedPct,
    nearTarget,
    distToTargetPct,
    bigMover,
    hasAnyPriceAlert,
  };
}

/**
 * Decomposes USD position TWD return into pure Price return, FX return, and interaction term:
 * (1 + R_usd)(1 + R_fx) - 1 = R_usd + R_fx + R_usd * R_fx = R_twd
 */
export function computePositionFxAttribution(
  p: PositionValuation,
  currentUsdTwd: number
): FxAttributionItem | null {
  if (p.currency !== "USD" || p.cost_basis_native <= 0 || p.cost_basis_twd <= 0) {
    return null;
  }

  const costFx = p.cost_basis_twd / p.cost_basis_native;
  const curFx = currentUsdTwd > 0 ? currentUsdTwd : costFx;

  const rPrice = (p.market_value_native - p.cost_basis_native) / p.cost_basis_native;
  const rFx = costFx > 0 ? (curFx - costFx) / costFx : 0;
  const rInter = rPrice * rFx;
  const rTotal = rPrice + rFx + rInter;

  const pricePnlTwd = (p.market_value_native - p.cost_basis_native) * costFx;
  const fxPnlTwd = p.cost_basis_native * (curFx - costFx);
  const interactionPnlTwd = (p.market_value_native - p.cost_basis_native) * (curFx - costFx);
  const totalPnlTwd = pricePnlTwd + fxPnlTwd + interactionPnlTwd;

  return {
    symbol: p.symbol,
    account_id: p.account_id,
    account_name: p.account_name,
    cost_fx: round4(costFx),
    current_fx: round4(curFx),
    price_return_pct: round2(rPrice * 100),
    fx_return_pct: round2(rFx * 100),
    interaction_return_pct: round2(rInter * 100),
    total_twd_return_pct: round2(rTotal * 100),
    price_pnl_twd: round2(pricePnlTwd),
    fx_pnl_twd: round2(fxPnlTwd),
    interaction_pnl_twd: round2(interactionPnlTwd),
    total_pnl_twd: round2(totalPnlTwd),
  };
}

export function computePortfolioFxAttribution(
  positions: PositionValuation[],
  currentUsdTwd: number
): PortfolioFxAttribution {
  const items: FxAttributionItem[] = [];
  let totalPrice = 0;
  let totalFx = 0;
  let totalInter = 0;

  for (const p of positions) {
    const attr = computePositionFxAttribution(p, currentUsdTwd);
    if (attr) {
      items.push(attr);
      totalPrice += attr.price_pnl_twd;
      totalFx += attr.fx_pnl_twd;
      totalInter += attr.interaction_pnl_twd;
    }
  }

  return {
    total_price_pnl_twd: round2(totalPrice),
    total_fx_pnl_twd: round2(totalFx),
    total_interaction_pnl_twd: round2(totalInter),
    total_usd_positions_pnl_twd: round2(totalPrice + totalFx + totalInter),
    items,
  };
}

/**
 * Computes Herfindahl-Hirschman Index (HHI), Effective N, and Top-1 / Top-3 concentration alerts.
 * Aggregates duplicate symbols held across multiple broker accounts.
 */
export function computeConcentrationMetrics(summary: PortfolioSummary): ConcentrationMetrics {
  const bySymbol = new Map<string, number>();
  let totalStockTwd = 0;

  for (const p of summary.positions) {
    if (p.market_value_twd <= 0) continue;
    bySymbol.set(p.symbol, (bySymbol.get(p.symbol) ?? 0) + p.market_value_twd);
    totalStockTwd += p.market_value_twd;
  }

  if (totalStockTwd <= 0 || bySymbol.size === 0) {
    return {
      hhi: 0,
      hhi_points: 0,
      effective_n: 0,
      top1_symbol: null,
      top1_weight_pct: 0,
      top3_weight_pct: 0,
      level: "DIVERSIFIED",
      alerts: [],
    };
  }

  const sorted = Array.from(bySymbol.entries()).sort((a, b) => b[1] - a[1]);
  let hhi = 0;
  for (const [, mv] of sorted) {
    const w = mv / totalStockTwd;
    hhi += w * w;
  }

  const denom = summary.total_equity_twd > 0 ? summary.total_equity_twd : totalStockTwd;
  const top1Symbol = sorted[0]?.[0] ?? null;
  const top1WeightPct = round1(((sorted[0]?.[1] ?? 0) / denom) * 100);
  const top3Sum = sorted.slice(0, 3).reduce((acc, [, mv]) => acc + mv, 0);
  const top3WeightPct = round1((top3Sum / denom) * 100);
  const effectiveN = hhi > 0 ? round2(1 / hhi) : 0;
  const hhiPoints = Math.round(hhi * 10000);

  const alerts: string[] = [];
  if (top1Symbol && top1WeightPct >= 30) {
    alerts.push(`單一標的 ${top1Symbol} 權重達 ${top1WeightPct}%（超過 30% 警戒線）`);
  }
  if (hhi >= 0.25) {
    alerts.push(`持股集中度偏高（HHI ${hhiPoints}，等效持股數僅 ${effectiveN} 檔）`);
  }
  if (top3WeightPct >= 75 && sorted.length > 3) {
    alerts.push(`前三大持股佔總資產 ${top3WeightPct}%，波動集中於核心部位`);
  }
  // Economic entity overlap check: 2330.TW + TSM are both TSMC
  const tw2330 = bySymbol.get("2330.TW") ?? 0;
  const usTsm = bySymbol.get("TSM") ?? 0;
  if (tw2330 > 0 && usTsm > 0 && denom > 0) {
    const combinedTsmcPct = round1(((tw2330 + usTsm) / denom) * 100);
    if (combinedTsmcPct >= 25) {
      alerts.push(
        `跨市場實質重疊：2330.TW + TSM 合計台積電曝險達 ${combinedTsmcPct}%（兩者為同一企業核心因子）`
      );
    }
  }

  const level: ConcentrationMetrics["level"] =
    hhi >= 0.25 || top1WeightPct >= 30
      ? "HIGH"
      : hhi >= 0.15 || top1WeightPct >= 20
        ? "MODERATE"
        : "DIVERSIFIED";

  return {
    hhi: round4(hhi),
    hhi_points: hhiPoints,
    effective_n: effectiveN,
    top1_symbol: top1Symbol,
    top1_weight_pct: top1WeightPct,
    top3_weight_pct: top3WeightPct,
    level,
    alerts,
  };
}

/**
 * Computes Annualized Volatility, Sharpe Ratio, Sortino Ratio, Max Drawdown, and 1-Day 95% VaR from daily snapshots.
 */
export function computeRiskMetrics(params: {
  snapshots: DailySnapshot[];
  currentEquityTwd: number;
  riskFreeRatePct?: number; // e.g., live ^TNX = 4.315
}): RiskMetrics {
  const rfPct = params.riskFreeRatePct && params.riskFreeRatePct > 0 ? params.riskFreeRatePct : 4.25;
  const rf = rfPct / 100;

  const sorted = [...params.snapshots]
    .filter((s) => s.total_equity_twd > 0)
    .sort((a, b) => a.snapshot_date.localeCompare(b.snapshot_date));

  if (sorted.length < 2) {
    return {
      sample_count: sorted.length,
      insufficient_data: true,
      annualized_return_pct: null,
      annualized_volatility_pct: null,
      sharpe_ratio: null,
      sortino_ratio: null,
      max_drawdown_pct: 0,
      var_95_1d_twd: null,
      risk_free_rate_pct: round2(rfPct),
    };
  }

  // Period returns (Modified Dietz TWR when net_cash_flow_twd is recorded)
  const returns: number[] = [];
  let wealth = 1;
  let peakWealth = 1;
  let maxDd = 0;

  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1].total_equity_twd;
    const curr = sorted[i].total_equity_twd;
    const cf = sorted[i].net_cash_flow_twd ?? 0;
    const denom = prev + 0.5 * cf;
    if (denom > 0) {
      const r = (curr - prev - cf) / denom;
      returns.push(r);
      wealth = wealth * (1 + r);
      if (wealth > peakWealth) peakWealth = wealth;
      const dd = peakWealth > 0 ? (wealth - peakWealth) / peakWealth : 0;
      if (dd < maxDd) maxDd = dd;
    }
  }

  if (returns.length < 2) {
    return {
      sample_count: sorted.length,
      insufficient_data: true,
      annualized_return_pct: null,
      annualized_volatility_pct: null,
      sharpe_ratio: null,
      sortino_ratio: null,
      max_drawdown_pct: round2(maxDd * 100),
      var_95_1d_twd: null,
      risk_free_rate_pct: round2(rfPct),
    };
  }

  const n = returns.length;
  const mean = returns.reduce((a, b) => a + b, 0) / n;
  const variance = returns.reduce((acc, r) => acc + (r - mean) ** 2, 0) / (n - 1);
  const dailyStd = Math.sqrt(Math.max(0, variance));

  // Geometric CAGR annualization (accounts for variance drain in high-volatility chop)
  const cumulativeFactor = returns.reduce((acc, r) => acc * Math.max(1e-6, 1 + r), 1);
  const annReturn = Math.pow(cumulativeFactor, 252 / n) - 1;
  const annVol = dailyStd * Math.sqrt(252);

  const rfDaily = rf / 252;
  const downsideSq = returns.reduce((acc, r) => {
    const diff = Math.min(0, r - rfDaily);
    return acc + diff * diff;
  }, 0);
  const downsideDevAnn = Math.sqrt(downsideSq / n) * Math.sqrt(252);

  const sharpe = annVol > 1e-8 ? round2((annReturn - rf) / annVol) : null;
  const sortino = downsideDevAnn > 1e-8 ? round2((annReturn - rf) / downsideDevAnn) : null;

  const equityBase =
    params.currentEquityTwd > 0
      ? params.currentEquityTwd
      : sorted[sorted.length - 1].total_equity_twd;
  const var95 = round2(1.64485 * dailyStd * equityBase);

  return {
    sample_count: sorted.length,
    insufficient_data: false,
    annualized_return_pct: round2(annReturn * 100),
    annualized_volatility_pct: round2(annVol * 100),
    sharpe_ratio: sharpe,
    sortino_ratio: sortino,
    max_drawdown_pct: round2(maxDd * 100),
    var_95_1d_twd: var95,
    risk_free_rate_pct: round2(rfPct),
  };
}

/**
 * Computes TSM ADR premium/discount vs 2330.TW (1 ADR = 5 ordinary shares).
 */
export function computeTsAdrPremium(params: {
  quotes?: Record<string, QuoteData>;
  positions?: PositionValuation[];
  usdTwdRate: number;
}): AdrPremiumResult | null {
  const fx = params.usdTwdRate;
  if (!(fx > 0)) return null;

  const qTw = params.quotes?.["2330.TW"]?.price;
  const twPrice =
    qTw && qTw > 0
      ? qTw
      : (params.positions?.find((p) => p.symbol === "2330.TW")?.current_price ?? 0);
  const qAdr = params.quotes?.["TSM"]?.price;
  const adrPrice =
    qAdr && qAdr > 0
      ? qAdr
      : (params.positions?.find((p) => p.symbol === "TSM")?.current_price ?? 0);

  if (!(twPrice > 0) || !(adrPrice > 0)) return null;

  const fairUsd = (twPrice * 5) / fx;
  const premiumPct = ((adrPrice - fairUsd) / fairUsd) * 100;

  return {
    tw_symbol: "2330.TW",
    adr_symbol: "TSM",
    tw_price_twd: round2(twPrice),
    adr_price_usd: round2(adrPrice),
    implied_adr_fair_usd: round2(fairUsd),
    premium_pct: round2(premiumPct),
    usd_twd_rate: round4(fx),
  };
}

function getSectorBeta(sectorTag: string): number {
  const s = sectorTag.toLowerCase();
  if (s.includes("semi") || s.includes("ai")) return 1.35;
  if (s.includes("tech")) return 1.15;
  if (s.includes("etf") || s.includes("index")) return 1.0;
  if (s.includes("bond") || s.includes("cash")) return 0.2;
  return 1.05;
}

function getYieldSensitivityPerBps(sectorTag: string): number {
  // Approximate equity price sensitivity per +1 bps of 10Y Treasury yield shock
  const s = sectorTag.toLowerCase();
  if (s.includes("semi") || s.includes("ai") || s.includes("tech")) return -0.0004; // -4% per +100bps
  if (s.includes("etf") || s.includes("index")) return -0.00025; // -2.5% per +100bps
  if (s.includes("bond")) return -0.0007;
  return -0.0002;
}

/**
 * Interactive Multi-Factor Scenario Stress Test:
 * Models Market/SOX shock (beta-adjusted), USD/TWD FX shock, and 10Y Yield shock (bps).
 */
export function computeStressTest(input: StressTestInput): StressTestResult {
  const { summary, marketShockPct, targetUsdTwd, yieldShockBps } = input;
  const currentFx = summary.usd_twd_rate > 0 ? summary.usd_twd_rate : 32.3;
  const newFx = targetUsdTwd > 0 ? targetUsdTwd : currentFx;

  let equityShockTwd = 0;
  let yieldShockTwd = 0;
  let fxShockTwd = 0;
  let projectedStockTwd = 0;

  const impacts: StressTestResult["top_impacts"] = [];

  for (const p of summary.positions) {
    const beta = getSectorBeta(p.sector_tag);
    const yieldSens = getYieldSensitivityPerBps(p.sector_tag);

    const rawMktPct = (marketShockPct / 100) * beta;
    const rawYldPct = yieldShockBps * yieldSens;
    const rawSum = rawMktPct + rawYldPct;
    const clampedSum = Math.max(-1, rawSum);
    const clampScale = rawSum < -1 ? clampedSum / rawSum : 1;
    const mktPct = rawMktPct * clampScale;
    const yldPct = rawYldPct * clampScale;
    const combinedPriceFactor = 1 + clampedSum;

    const isUsd = p.currency === "USD";
    const curMult = isUsd ? currentFx : 1;
    const newMult = isUsd ? newFx : 1;

    const eqDelta = p.market_value_native * mktPct * curMult;
    const yldDelta = p.market_value_native * yldPct * curMult;
    const newNativeVal = p.market_value_native * combinedPriceFactor;
    const newTwdVal = newNativeVal * newMult;
    const fxDelta = newTwdVal - newNativeVal * curMult;

    equityShockTwd += eqDelta;
    yieldShockTwd += yldDelta;
    fxShockTwd += fxDelta;
    projectedStockTwd += newTwdVal;

    const totalDelta = newTwdVal - p.market_value_twd;
    const deltaPct = p.market_value_twd > 0 ? (totalDelta / p.market_value_twd) * 100 : 0;

    impacts.push({
      symbol: p.symbol,
      account_name: p.account_name,
      delta_twd: round2(totalDelta),
      delta_pct: round2(deltaPct),
    });
  }

  // USD Cash FX impact
  const cashUsdFxDelta = summary.total_cash_usd_native * (newFx - currentFx);
  fxShockTwd += cashUsdFxDelta;
  const projectedCashTwd = summary.total_cash_twd_native + summary.total_cash_usd_native * newFx;

  const projectedEquityTwd = projectedStockTwd + projectedCashTwd;
  const deltaEquityTwd = projectedEquityTwd - summary.total_equity_twd;
  const deltaEquityPct =
    summary.total_equity_twd > 0 ? (deltaEquityTwd / summary.total_equity_twd) * 100 : 0;

  impacts.sort((a, b) => Math.abs(b.delta_twd) - Math.abs(a.delta_twd));

  return {
    current_equity_twd: round2(summary.total_equity_twd),
    projected_equity_twd: round2(projectedEquityTwd),
    delta_equity_twd: round2(deltaEquityTwd),
    delta_equity_pct: round2(deltaEquityPct),
    equity_shock_twd: round2(equityShockTwd),
    fx_shock_twd: round2(fxShockTwd),
    yield_shock_twd: round2(yieldShockTwd),
    top_impacts: impacts.slice(0, 5),
  };
}

/**
 * Dollar Risk at Stop-Loss for a single position (NT$ and % of total equity).
 */
export function computeDollarRiskAtStop(
  p: PositionValuation,
  totalEquityTwd: number,
  usdTwdRate: number
): { risk_twd: number; risk_equity_pct: number } | null {
  if (p.stop_loss_price === null || p.stop_loss_price <= 0 || p.current_shares <= 0) {
    return null;
  }
  const mult = p.currency === "USD" ? (usdTwdRate > 0 ? usdTwdRate : 32.0) : 1;
  const downsideNative = Math.max(0, p.current_price - p.stop_loss_price) * p.current_shares;
  const riskTwd = downsideNative * mult;
  const riskPct = totalEquityTwd > 0 ? (riskTwd / totalEquityTwd) * 100 : 0;
  return {
    risk_twd: round2(riskTwd),
    risk_equity_pct: round2(riskPct),
  };
}

export interface PositionSizerInput {
  symbol: string;
  currency: "TWD" | "USD";
  entryPrice: number;
  stopLossPrice: number;
  targetPrice: number | null;
  maxRiskTwd: number;
  accountCashNative: number;
  usdTwdRate: number;
  currentEquityTwd: number;
  existingSymbolValueTwd?: number;
  twBoardLotOnly?: boolean;
}

export interface PositionSizerResult {
  valid: boolean;
  error?: string;
  risk_per_share_native: number;
  risk_per_share_twd: number;
  stop_distance_pct: number;
  reward_risk_ratio: number | null;
  recommended_shares: number;
  required_capital_native: number;
  required_capital_twd: number;
  actual_risk_twd: number;
  actual_risk_equity_pct: number;
  cash_sufficient: boolean;
  cash_shortfall_native: number;
  post_trade_weight_pct: number;
}

/**
 * Pre-Trade Position Sizer & Risk/Reward Ticket.
 * Calculates disciplined share count from max acceptable NT$ loss and stop-loss distance.
 */
export function computePositionSize(input: PositionSizerInput): PositionSizerResult {
  const fx = input.currency === "USD" ? (input.usdTwdRate > 0 ? input.usdTwdRate : 32.0) : 1;

  if (input.entryPrice <= 0 || input.stopLossPrice <= 0 || input.maxRiskTwd <= 0) {
    return {
      valid: false,
      error: "請輸入大於 0 的進場價、停損價與單筆最大可承受虧損金額。",
      risk_per_share_native: 0,
      risk_per_share_twd: 0,
      stop_distance_pct: 0,
      reward_risk_ratio: null,
      recommended_shares: 0,
      required_capital_native: 0,
      required_capital_twd: 0,
      actual_risk_twd: 0,
      actual_risk_equity_pct: 0,
      cash_sufficient: true,
      cash_shortfall_native: 0,
      post_trade_weight_pct: 0,
    };
  }

  if (input.stopLossPrice >= input.entryPrice) {
    return {
      valid: false,
      error: "做多停損價必須低於進場價。",
      risk_per_share_native: 0,
      risk_per_share_twd: 0,
      stop_distance_pct: 0,
      reward_risk_ratio: null,
      recommended_shares: 0,
      required_capital_native: 0,
      required_capital_twd: 0,
      actual_risk_twd: 0,
      actual_risk_equity_pct: 0,
      cash_sufficient: true,
      cash_shortfall_native: 0,
      post_trade_weight_pct: 0,
    };
  }

  const riskPerShareNative = input.entryPrice - input.stopLossPrice;
  const riskPerShareTwd = riskPerShareNative * fx;
  const stopDistPct = (riskPerShareNative / input.entryPrice) * 100;

  let rawShares = Math.floor(input.maxRiskTwd / riskPerShareTwd);
  if (input.currency === "TWD" && input.twBoardLotOnly) {
    rawShares = Math.floor(rawShares / 1000) * 1000;
  }

  const requiredNative = rawShares * input.entryPrice;
  const requiredTwd = requiredNative * fx;
  const actualRiskTwd = rawShares * riskPerShareTwd;
  const actualRiskPct =
    input.currentEquityTwd > 0 ? (actualRiskTwd / input.currentEquityTwd) * 100 : 0;

  const cashSufficient = requiredNative <= input.accountCashNative + 1e-6;
  const cashShortfall = Math.max(0, requiredNative - input.accountCashNative);

  const rr =
    input.targetPrice !== null && input.targetPrice > input.entryPrice
      ? round2((input.targetPrice - input.entryPrice) / riskPerShareNative)
      : null;

  const existingVal = input.existingSymbolValueTwd ?? 0;
  const postTradeWeight =
    input.currentEquityTwd > 0
      ? ((existingVal + requiredTwd) / input.currentEquityTwd) * 100
      : 0;

  return {
    valid: true,
    risk_per_share_native: round4(riskPerShareNative),
    risk_per_share_twd: round2(riskPerShareTwd),
    stop_distance_pct: round2(stopDistPct),
    reward_risk_ratio: rr,
    recommended_shares: rawShares,
    required_capital_native: round2(requiredNative),
    required_capital_twd: round2(requiredTwd),
    actual_risk_twd: round2(actualRiskTwd),
    actual_risk_equity_pct: round2(actualRiskPct),
    cash_sufficient: cashSufficient,
    cash_shortfall_native: round2(cashShortfall),
    post_trade_weight_pct: round1(postTradeWeight),
  };
}

/**
 * Computes Modified Dietz TWR return series & TWD-normalized benchmark series for charting.
 */
export function computeTwrChartSeries(snapshots: DailySnapshot[]): Array<{
  date: string;
  portfolio: number | null;
  twii: number | null;
  sp500_twd: number | null;
  sox_twd: number | null;
}> {
  const sorted = [...snapshots]
    .filter((s) => s.total_equity_twd > 0)
    .sort((a, b) => a.snapshot_date.localeCompare(b.snapshot_date));

  if (sorted.length === 0) return [];

  const baseTwii = sorted.find((s) => s.twii_close !== null && s.twii_close > 0)?.twii_close ?? null;
  const baseSpTwd = (() => {
    const row = sorted.find((s) => s.sp500_close !== null && s.sp500_close > 0);
    return row && row.sp500_close ? row.sp500_close * (row.usd_twd_rate || 32) : null;
  })();
  const baseSoxTwd = (() => {
    const row = sorted.find((s) => s.sox_close !== null && s.sox_close > 0);
    return row && row.sox_close ? row.sox_close * (row.usd_twd_rate || 32) : null;
  })();

  let wealth = 1;
  return sorted.map((s, idx) => {
    if (idx > 0) {
      const prev = sorted[idx - 1].total_equity_twd;
      const cf = s.net_cash_flow_twd ?? 0;
      const denom = prev + 0.5 * cf;
      if (denom > 0) {
        wealth *= 1 + (s.total_equity_twd - prev - cf) / denom;
      }
    }
    const fx = s.usd_twd_rate || 32;
    const spTwd = s.sp500_close !== null && s.sp500_close > 0 ? s.sp500_close * fx : null;
    const soxTwd = s.sox_close !== null && s.sox_close > 0 ? s.sox_close * fx : null;

    return {
      date: s.snapshot_date.slice(5),
      portfolio: round2((wealth - 1) * 100),
      twii:
        baseTwii && s.twii_close !== null && s.twii_close > 0
          ? round2(((s.twii_close - baseTwii) / baseTwii) * 100)
          : null,
      sp500_twd:
        baseSpTwd && spTwd !== null ? round2(((spTwd - baseSpTwd) / baseSpTwd) * 100) : null,
      sox_twd:
        baseSoxTwd && soxTwd !== null ? round2(((soxTwd - baseSoxTwd) / baseSoxTwd) * 100) : null,
    };
  });
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}
