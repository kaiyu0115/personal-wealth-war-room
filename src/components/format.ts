export function formatTwd(value: number, showSign = false): string {
  const abs = Math.abs(Math.round(value)).toLocaleString("en-US");
  if (showSign) {
    return `${value >= 0 ? "+" : "-"}NT$${abs}`;
  }
  return `${value < 0 ? "-" : ""}NT$${abs}`;
}

export function formatUsd(value: number, showSign = false): string {
  const abs = Math.abs(value).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (showSign) {
    return `${value >= 0 ? "+" : "-"}$${abs}`;
  }
  return `${value < 0 ? "-" : ""}$${abs}`;
}

export function formatPct(value: number, showSign = true): string {
  const sign = showSign && value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

export function formatPrice(value: number, currency: "TWD" | "USD"): string {
  if (currency === "TWD") {
    return value >= 100
      ? value.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 2 })
      : value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * Taiwan stock color convention: Red = Up, Emerald/Green = Down.
 */
export function pnlTextColor(value: number, twConvention = true): string {
  if (Math.abs(value) < 1e-6) return "text-slate-300";
  const isUp = value > 0;
  if (twConvention) {
    return isUp ? "text-rose-400" : "text-emerald-400";
  }
  return isUp ? "text-emerald-400" : "text-rose-400";
}

export function pnlBadgeBg(value: number, twConvention = true): string {
  if (Math.abs(value) < 1e-6) return "bg-slate-800 text-slate-300";
  const isUp = value > 0;
  if (twConvention) {
    return isUp
      ? "bg-rose-500/15 text-rose-300 border-rose-500/25"
      : "bg-emerald-500/15 text-emerald-300 border-emerald-500/25";
  }
  return isUp
    ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/25"
    : "bg-rose-500/15 text-rose-300 border-rose-500/25";
}
