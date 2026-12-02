import { NextResponse } from "next/server";
import {
  computeCodeDigest,
  getServerClipboardEnv,
} from "@/lib/server/clipboard-security";
import { checkRateLimit, getClientIp } from "@/lib/server/rate-limit";
import {
  deleteExpiredClipboardItem,
  findClipboardItemByDigest,
} from "@/lib/server/supabase-rest";

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const rate = checkRateLimit(`retrieve:${ip}`, 30, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many retrieval attempts. Please wait a moment." },
      {
        status: 429,
        headers: { "Retry-After": String(rate.retryAfterSeconds) },
      }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json(
      { error: "Request body must be a JSON object." },
      { status: 400 }
    );
  }

  const rawCode = "code" in body ? body.code : undefined;
  if (typeof rawCode !== "string" || !/^\d{6}$/.test(rawCode.trim())) {
    return NextResponse.json(
      { error: "Enter a valid 6-digit retrieval code." },
      { status: 400 }
    );
  }

  let clipboardCodeSecret: string;
  try {
    clipboardCodeSecret = getServerClipboardEnv().clipboardCodeSecret;
  } catch {
    return NextResponse.json(
      { error: "Server clipboard configuration is incomplete." },
      { status: 500 }
    );
  }

  const normalizedCode = rawCode.trim();
  const codeDigest = computeCodeDigest(normalizedCode, clipboardCodeSecret);

  const lookup = await findClipboardItemByDigest(codeDigest);
  if (!lookup.ok) {
    return NextResponse.json(
      { error: "Could not verify retrieval code right now." },
      { status: 500 }
    );
  }

  if (!lookup.row) {
    return NextResponse.json(
      { error: "No active clip matched that 6-digit code." },
      { status: 404 }
    );
  }

  const expiresAtMs = new Date(lookup.row.expires_at).getTime();
  if (Number.isNaN(expiresAtMs) || expiresAtMs <= Date.now()) {
    await deleteExpiredClipboardItem(lookup.row.id);
    return NextResponse.json(
      { error: "This clip expired after 1,000 seconds." },
      { status: 410 }
    );
  }

  if (lookup.row.content_type !== "text" || !lookup.row.text_content) {
    return NextResponse.json(
      { error: "Only text clips are supported right now." },
      { status: 400 }
    );
  }

  return NextResponse.json(
    {
      code: normalizedCode,
      type: "text",
      text: lookup.row.text_content,
      createdAt: new Date(lookup.row.created_at).getTime(),
      expiresAt: expiresAtMs,
    },
    { status: 200 }
  );
}
