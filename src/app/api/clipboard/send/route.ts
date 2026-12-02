import { NextResponse } from "next/server";
import {
  CLIPBOARD_TTL_SECONDS,
  MAX_CLIPBOARD_TEXT_CHARS,
  computeCodeDigest,
  generateSecureSixDigitCode,
  getServerClipboardEnv,
} from "@/lib/server/clipboard-security";
import { checkRateLimit, getClientIp } from "@/lib/server/rate-limit";
import { insertTextClipboardItem } from "@/lib/server/supabase-rest";

const MAX_CODE_ATTEMPTS = 5;

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const rate = checkRateLimit(`send:${ip}`, 20, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many send requests. Please wait a moment and try again." },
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

  const candidateType = "type" in body ? body.type : undefined;
  const candidateText = "text" in body ? body.text : undefined;

  if (candidateType !== "text") {
    return NextResponse.json(
      { error: "Only text sharing is enabled right now." },
      { status: 400 }
    );
  }

  if (typeof candidateText !== "string" || candidateText.trim().length === 0) {
    return NextResponse.json(
      { error: "Enter or paste non-empty text before sending." },
      { status: 400 }
    );
  }

  if (candidateText.length > MAX_CLIPBOARD_TEXT_CHARS) {
    return NextResponse.json(
      {
        error: `Text exceeds the ${MAX_CLIPBOARD_TEXT_CHARS.toLocaleString()}-character limit.`,
      },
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

  const expiresAtIso = new Date(
    Date.now() + CLIPBOARD_TTL_SECONDS * 1000
  ).toISOString();

  for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt += 1) {
    const code = generateSecureSixDigitCode();
    const codeDigest = computeCodeDigest(code, clipboardCodeSecret);

    const inserted = await insertTextClipboardItem({
      codeDigest,
      textContent: candidateText,
      expiresAtIso,
    });

    if (inserted.ok) {
      return NextResponse.json(
        {
          code,
          type: "text",
          createdAt: new Date(inserted.row.created_at).getTime(),
          expiresAt: new Date(inserted.row.expires_at).getTime(),
        },
        { status: 201 }
      );
    }

    if (!inserted.conflict) {
      return NextResponse.json(
        { error: "Could not save clipboard item. Please try again." },
        { status: 500 }
      );
    }
  }

  return NextResponse.json(
    { error: "Unable to allocate a unique retrieval code. Please retry." },
    { status: 503 }
  );
}
