import { NextRequest, NextResponse } from "next/server";
import { parseTransactionsWithGemini } from "@/lib/gemini";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const drafts = await parseTransactionsWithGemini({
      text: body.text,
      imageBase64: body.imageBase64,
      imageMimeType: body.imageMimeType,
      defaultFxRate: Number(body.defaultFxRate || 32.3),
    });

    return NextResponse.json({ ok: true, drafts });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "AI 解析失敗" },
      { status: 400 }
    );
  }
}
