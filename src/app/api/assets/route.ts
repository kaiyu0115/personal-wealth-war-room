import { NextRequest, NextResponse } from "next/server";
import { upsertAssetMetadata } from "@/lib/store";

export async function PUT(request: NextRequest) {
  try {
    const body = await request.json();
    if (!body.symbol) {
      return NextResponse.json({ error: "Missing symbol" }, { status: 400 });
    }
    const sym = String(body.symbol).toUpperCase().trim();
    const isTw = sym.endsWith(".TW") || sym.endsWith(".TWO");

    const saved = await upsertAssetMetadata({
      symbol: sym,
      name: String(body.name || sym),
      market: body.market || (isTw ? "TW" : "US"),
      currency: body.currency || (isTw ? "TWD" : "USD"),
      sector_tag: String(body.sector_tag || "Uncategorized"),
      target_price:
        body.target_price !== null && body.target_price !== "" && body.target_price !== undefined
          ? Number(body.target_price)
          : null,
      stop_loss_price:
        body.stop_loss_price !== null &&
        body.stop_loss_price !== "" &&
        body.stop_loss_price !== undefined
          ? Number(body.stop_loss_price)
          : null,
      notes: String(body.notes || ""),
    });
    return NextResponse.json({ ok: true, asset: saved });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update asset metadata" },
      { status: 500 }
    );
  }
}
