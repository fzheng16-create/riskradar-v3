// POST /api/analyze
// Body: { text: string, context?: { amount, usualAmount, newPayee, crossBorder, newDevice }, myKeywords?: string[] }
// Returns: AnalyzeResult (score, level, reasons, advice)
// Nothing is stored: the input is analyzed in memory and thrown away.

import { NextResponse } from "next/server";
import { analyze, MAX_TEXT_LENGTH } from "@/lib/analyze";
import type { AnalyzeInput } from "@/lib/types";
import { callerKey, checkRateLimit } from "@/lib/rateLimit";
import { cleanTerm, MAX_KEYWORDS } from "@/lib/feedback";

function num(v: unknown): number | undefined {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : undefined;
}

export async function POST(req: Request) {
  const limit = checkRateLimit(callerKey(req));
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many checks in a short time. Please wait a minute and try again." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Body must be JSON." }, { status: 400 });
  }

  const b = body as { text?: unknown; context?: Record<string, unknown>; myKeywords?: unknown };
  if (typeof b.text !== "string" || b.text.trim().length === 0) {
    return NextResponse.json({ error: "Paste a message, link or request to check." }, { status: 400 });
  }
  if (b.text.length > MAX_TEXT_LENGTH) {
    return NextResponse.json({ error: `Keep it under ${MAX_TEXT_LENGTH} characters.` }, { status: 400 });
  }

  const c = b.context ?? {};
  const input: AnalyzeInput = {
    text: b.text,
    context: {
      amount: num(c.amount),
      usualAmount: num(c.usualAmount),
      newPayee: c.newPayee === true,
      crossBorder: c.crossBorder === true,
      newDevice: c.newDevice === true,
    },
    myKeywords: Array.isArray(b.myKeywords)
      ? b.myKeywords
          .slice(0, MAX_KEYWORDS)
          .map((k) => (typeof k === "string" ? cleanTerm(k) : null))
          .filter((k): k is string => k !== null)
      : undefined,
  };

  return NextResponse.json(analyze(input));
}
