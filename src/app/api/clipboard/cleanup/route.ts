import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { cleanupExpiredClipboardItems } from "@/lib/server/clipboard-cleanup";
import {
  NO_STORE_SECURITY_HEADERS,
  getServerClipboardEnv,
} from "@/lib/server/clipboard-security";

function isAuthorizedCleanupRequest(request: Request): boolean {
  const configuredSecret =
    process.env.CLIPBOARD_CLEANUP_SECRET?.trim() ||
    getServerClipboardEnv().clipboardCodeSecret;

  const authHeader = request.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";

  if (!token || !configuredSecret) return false;
  const a = Buffer.from(token, "utf8");
  const b = Buffer.from(configuredSecret, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  try {
    if (!isAuthorizedCleanupRequest(request)) {
      return NextResponse.json(
        { error: "Unauthorized." },
        { status: 401, headers: NO_STORE_SECURITY_HEADERS }
      );
    }
  } catch {
    return NextResponse.json(
      { error: "Server cleanup configuration is incomplete." },
      { status: 500, headers: NO_STORE_SECURITY_HEADERS }
    );
  }

  const summary = await cleanupExpiredClipboardItems();
  const status = summary.ok ? 200 : 207;
  return NextResponse.json(summary, {
    status,
    headers: NO_STORE_SECURITY_HEADERS,
  });
}
