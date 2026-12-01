import { NextRequest, NextResponse } from "next/server";
import { captureSnapshotNow } from "@/lib/pipeline";
import { loadCashFlows, loadPortfolioState } from "@/lib/store";

export const dynamic = "force-dynamic";

/** GET /api/snapshot — pipeline status: recent snapshots + cash flows. */
export async function GET() {
  try {
    const [state, cashFlows] = await Promise.all([loadPortfolioState(), loadCashFlows()]);
    const snaps = state.daily_snapshots;
    return NextResponse.json({
      ok: true,
      mode: state.mode,
      snapshot_count: snaps.length,
      latest_snapshot: snaps[snaps.length - 1] ?? null,
      recent_snapshots: snaps.slice(-10),
      cash_flows: cashFlows.slice(0, 20),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load pipeline status" },
      { status: 500 }
    );
  }
}

/** POST /api/snapshot — capture today's NAV snapshot now (body: { force?: boolean, date?: "YYYY-MM-DD" }). */
export async function POST(request: NextRequest) {
  try {
    let body: { force?: boolean; date?: string } = {};
    try {
      body = await request.json();
    } catch {
      // empty body OK
    }
    if (body.date && !/^\d{4}-\d{2}-\d{2}$/.test(body.date)) {
      return NextResponse.json({ error: "date 格式需為 YYYY-MM-DD" }, { status: 400 });
    }
    const result = await captureSnapshotNow({ force: Boolean(body.force), date: body.date });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "快照寫入失敗" },
      { status: 422 }
    );
  }
}
