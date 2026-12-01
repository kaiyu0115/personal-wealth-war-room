"""
Daily Post-Market Sync Script (GitHub Actions)
- Fetches closing prices for holdings + macro benchmarks (^TWII, ^GSPC, ^SOX, TWD=X)
- Writes daily_snapshots into Supabase (also acts as Supabase Free Tier keep-alive)
- Detects today's ex-dividend corporate actions and inserts PENDING_CONFIRM drafts
"""

import os
from datetime import datetime, timedelta, timezone
import yfinance as yf
from supabase import create_client

TAIPEI_TZ = timezone(timedelta(hours=8))


def get_close(symbol: str) -> float | None:
    try:
        hist = yf.Ticker(symbol).history(period="5d")
        if len(hist) > 0:
            return float(hist["Close"].iloc[-1])
    except Exception as exc:
        print(f"[warn] failed to fetch {symbol}: {exc}")
    return None


def main() -> None:
    supabase_url = os.environ["SUPABASE_URL"]
    service_key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    supabase = create_client(supabase_url, service_key)

    today_str = datetime.now(TAIPEI_TZ).strftime("%Y-%m-%d")

    twii = get_close("^TWII")
    sp500 = get_close("^GSPC")
    sox = get_close("^SOX")
    usd_twd = get_close("TWD=X") or 32.3

    accounts = supabase.table("accounts").select("*").execute().data or []
    holdings = supabase.table("holdings_summary").select("*").gt("current_shares", 0).execute().data or []
    assets_rows = supabase.table("asset_metadata").select("*").execute().data or []
    assets = {a["symbol"]: a for a in assets_rows}

    users = sorted({a["user_id"] for a in accounts})
    if not users:
        print("[info] No accounts found yet; skipping snapshot.")
        return

    # Fetch closing prices once for all held symbols
    symbols = sorted({h["symbol"] for h in holdings})
    prices: dict[str, float] = {}
    for sym in symbols:
        px = get_close(sym)
        if px is not None:
            prices[sym] = px

    for user_id in users:
        user_accounts = [a for a in accounts if a["user_id"] == user_id]
        user_holdings = [h for h in holdings if h["user_id"] == user_id]

        cash_twd = sum(float(a.get("cash_twd", 0)) for a in user_accounts)
        cash_usd = sum(float(a.get("cash_usd", 0)) for a in user_accounts)
        cash_twd_equiv = cash_twd + cash_usd * usd_twd

        stock_val_twd = 0.0
        cost_twd = 0.0
        holdings_snapshot = []

        for h in user_holdings:
            sym = h["symbol"]
            shares = float(h["current_shares"])
            meta = assets.get(sym, {"currency": "TWD" if sym.endswith((".TW", ".TWO")) else "USD"})
            mult = usd_twd if meta.get("currency") == "USD" else 1.0
            px = prices.get(sym, float(h.get("avg_cost_native", 0)))
            mv_twd = shares * px * mult
            c_twd = float(h.get("total_invested_twd", 0))
            stock_val_twd += mv_twd
            cost_twd += c_twd
            holdings_snapshot.append(
                {
                    "account_id": h["account_id"],
                    "symbol": sym,
                    "shares": shares,
                    "close": px,
                    "market_value_twd": round(mv_twd, 2),
                }
            )

        total_equity_twd = stock_val_twd + cash_twd_equiv
        cash_ratio = (cash_twd_equiv / total_equity_twd) if total_equity_twd > 0 else 0.0

        # Query net cash flows recorded today for this user (deposits/withdrawals)
        today_flows = (
            supabase.table("cash_flows")
            .select("amount_twd_equiv")
            .eq("user_id", user_id)
            .eq("flow_date", today_str)
            .execute()
            .data
            or []
        )
        net_cash_flow_twd = sum(float(f.get("amount_twd_equiv", 0)) for f in today_flows)

        supabase.table("daily_snapshots").upsert(
            {
                "snapshot_date": today_str,
                "user_id": user_id,
                "total_equity_twd": round(total_equity_twd, 2),
                "total_cost_twd": round(cost_twd, 2),
                "cash_twd_equiv": round(cash_twd_equiv, 2),
                "cash_ratio": round(cash_ratio, 6),
                "usd_twd_rate": round(usd_twd, 4),
                "twii_close": round(twii, 2) if twii else None,
                "sp500_close": round(sp500, 2) if sp500 else None,
                "sox_close": round(sox, 2) if sox else None,
                "holdings_json": holdings_snapshot,
                "net_cash_flow_twd": round(net_cash_flow_twd, 2),
                "is_final": True,
                "source": "GITHUB_ACTIONS",
            },
            on_conflict="snapshot_date,user_id",
        ).execute()

        # Check today's ex-dividend dates for user's holdings -> create PENDING_CONFIRM draft (idempotent per day)
        existing_divs = (
            supabase.table("transactions")
            .select("account_id,symbol")
            .eq("user_id", user_id)
            .eq("action", "DIVIDEND")
            .eq("trade_date", today_str)
            .execute()
            .data
            or []
        )
        existing_div_keys = {(row["account_id"], row["symbol"]) for row in existing_divs}

        for h in user_holdings:
            sym = h["symbol"]
            if (h["account_id"], sym) in existing_div_keys:
                continue
            try:
                divs = yf.Ticker(sym).dividends
                if divs is not None and len(divs) > 0:
                    last_date = divs.index[-1].strftime("%Y-%m-%d")
                    if last_date == today_str:
                        div_per_share = float(divs.iloc[-1])
                        meta = assets.get(sym, {})
                        fx = usd_twd if meta.get("currency") == "USD" else 1.0
                        supabase.table("transactions").insert(
                            {
                                "user_id": user_id,
                                "account_id": h["account_id"],
                                "symbol": sym,
                                "action": "DIVIDEND",
                                "shares": float(h["current_shares"]),
                                "price": div_per_share,
                                "fee": 0,
                                "fx_rate": fx,
                                "trade_date": today_str,
                                "status": "PENDING_CONFIRM",
                                "source": "AUTO_SYNC",
                                "notes": f"自動偵測除息 ({today_str})，請確認稅後實領金額",
                            }
                        ).execute()
                        existing_div_keys.add((h["account_id"], sym))
            except Exception as exc:
                print(f"[warn] dividend check failed for {sym}: {exc}")

    print(f"[ok] Daily sync completed for {today_str} ({len(users)} user(s)).")


if __name__ == "__main__":
    main()
