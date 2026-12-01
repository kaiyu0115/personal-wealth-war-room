import { NextRequest, NextResponse } from "next/server";
import {
  addTransactionsAndRecalculate,
  confirmPendingTransaction,
  deleteTransaction,
  updateTransaction,
} from "@/lib/store";
import { taipeiDateString } from "@/lib/snapshot";
import type { AssetMetadata, Transaction } from "@/types/portfolio";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const rawItems = Array.isArray(body.transactions) ? body.transactions : [body];

    const newTxs: Array<Omit<Transaction, "id" | "created_at">> = [];
    const newAssets: AssetMetadata[] = [];

    const VALID_ACTIONS = new Set(["BUY", "SELL", "DIVIDEND", "SPLIT", "ADJUSTMENT"]);

    for (const item of rawItems) {
      if (!item.account_id || !item.symbol || !item.action) {
        return NextResponse.json(
          { error: "缺少必要欄位：account_id, symbol, action" },
          { status: 400 }
        );
      }

      if (!VALID_ACTIONS.has(String(item.action))) {
        return NextResponse.json(
          { error: `不支援的交易類型：${item.action}` },
          { status: 400 }
        );
      }

      let sym = String(item.symbol).toUpperCase().trim();
      if (/^\d{4,6}[A-Z]?$/.test(sym)) {
        sym = `${sym}.TW`;
      }
      const isTw = sym.endsWith(".TW") || sym.endsWith(".TWO");

      const shares = Number(item.shares ?? 0);
      const price = Number(item.price ?? 0);
      const fee = Number(item.fee ?? 0);
      const fxRate = isTw ? 1 : Number(item.fx_rate ?? 32.3);

      if (
        !Number.isFinite(shares) ||
        !Number.isFinite(price) ||
        !Number.isFinite(fee) ||
        !Number.isFinite(fxRate) ||
        fxRate <= 0
      ) {
        return NextResponse.json(
          { error: "數值欄位格式錯誤（股數、價格、手續費或匯率須為有效數字）" },
          { status: 400 }
        );
      }

      newTxs.push({
        account_id: String(item.account_id),
        symbol: sym,
        action: item.action,
        shares,
        price,
        fee,
        fx_rate: fxRate,
        trade_date: item.trade_date || taipeiDateString(),
        status: item.status || "CONFIRMED",
        source: item.source || "MANUAL",
        notes: item.notes || "",
      });

      if (item.name || item.sector_tag) {
        newAssets.push({
          symbol: sym,
          name: item.name || sym,
          market: item.market || (isTw ? "TW" : "US"),
          currency: item.currency || (isTw ? "TWD" : "USD"),
          sector_tag: item.sector_tag || "Uncategorized",
          target_price: item.target_price ? Number(item.target_price) : null,
          stop_loss_price: item.stop_loss_price ? Number(item.stop_loss_price) : null,
          notes: item.asset_notes || "",
        });
      }
    }

    const result = await addTransactionsAndRecalculate(newTxs, newAssets);
    return NextResponse.json({ ok: true, inserted: result.inserted });
  } catch (err) {
    console.error("[api/transactions] POST error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save transaction" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    if (!body.id) {
      return NextResponse.json({ error: "Missing transaction id" }, { status: 400 });
    }
    await confirmPendingTransaction(String(body.id), {
      shares: body.shares !== undefined ? Number(body.shares) : undefined,
      price: body.price !== undefined ? Number(body.price) : undefined,
      fee: body.fee !== undefined ? Number(body.fee) : undefined,
      notes: body.notes !== undefined ? String(body.notes) : undefined,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to confirm transaction" },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const body = await request.json();
    if (!body.id) {
      return NextResponse.json({ error: "Missing transaction id" }, { status: 400 });
    }
    const shares = body.shares !== undefined ? Number(body.shares) : undefined;
    const price = body.price !== undefined ? Number(body.price) : undefined;
    const fee = body.fee !== undefined ? Number(body.fee) : undefined;
    const fxRate = body.fx_rate !== undefined ? Number(body.fx_rate) : undefined;

    if (
      (shares !== undefined && !Number.isFinite(shares)) ||
      (price !== undefined && !Number.isFinite(price)) ||
      (fee !== undefined && !Number.isFinite(fee)) ||
      (fxRate !== undefined && (!Number.isFinite(fxRate) || fxRate <= 0))
    ) {
      return NextResponse.json({ error: "數值格式不正確" }, { status: 400 });
    }

    await updateTransaction(String(body.id), {
      account_id: body.account_id ? String(body.account_id) : undefined,
      shares,
      price,
      fee,
      fx_rate: fxRate,
      trade_date: body.trade_date ? String(body.trade_date) : undefined,
      notes: body.notes !== undefined ? String(body.notes) : undefined,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update transaction" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const id = request.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Missing transaction id" }, { status: 400 });
    }
    await deleteTransaction(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete transaction" },
      { status: 500 }
    );
  }
}
