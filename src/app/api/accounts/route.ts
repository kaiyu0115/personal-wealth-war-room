import { NextRequest, NextResponse } from "next/server";
import { createAccount, updateAccountCash } from "@/lib/store";

function getErrMsg(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === "object" && "message" in err && typeof (err as { message?: unknown }).message === "string") {
    return (err as { message: string }).message;
  }
  return fallback;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    if (!body.name) {
      return NextResponse.json({ error: "請輸入帳戶名稱" }, { status: 400 });
    }
    const account = await createAccount({
      name: String(body.name).trim(),
      broker: String(body.broker || "").trim(),
      market_scope: body.market_scope || "MULTI",
      cash_twd: Number(body.cash_twd || 0),
      cash_usd: Number(body.cash_usd || 0),
    });
    return NextResponse.json({ ok: true, account });
  } catch (err) {
    console.error("[api/accounts] POST error:", err);
    return NextResponse.json(
      { error: getErrMsg(err, "Failed to create account") },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    if (!body.id) {
      return NextResponse.json({ error: "Missing account id" }, { status: 400 });
    }
    const updated = await updateAccountCash(
      String(body.id),
      Number(body.cash_twd ?? 0),
      Number(body.cash_usd ?? 0),
      {
        externalFlow: Boolean(body.external_flow),
        usdTwdRate: Number(body.usd_twd_rate) || undefined,
        note: typeof body.note === "string" && body.note.trim() ? body.note.trim() : undefined,
      }
    );
    if (!updated) {
      return NextResponse.json({ error: "Account not found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true, account: updated.account, cashFlow: updated.cashFlow });
  } catch (err) {
    console.error("[api/accounts] PATCH error:", err);
    return NextResponse.json(
      { error: getErrMsg(err, "Failed to update cash") },
      { status: 500 }
    );
  }
}
