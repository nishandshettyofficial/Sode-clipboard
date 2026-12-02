import { NextResponse } from "next/server";
import { isClipboardItemExpired } from "@/lib/server/clipboard-cleanup";
import {
  NO_STORE_SECURITY_HEADERS,
  computeCodeDigest,
  getServerClipboardEnv,
  isSafeInlinePreviewMime,
  normalizeMimeType,
  sanitizeOriginalFilename,
} from "@/lib/server/clipboard-security";
import { enforceRetrieveRateLimit, getClientIp } from "@/lib/server/rate-limit";
import {
  createSignedStorageUrl,
  deleteExpiredClipboardItem,
  deleteStorageObject,
  findClipboardItemByDigest,
} from "@/lib/server/supabase-rest";

function jsonNoStore(body: unknown, status: number, extraHeaders?: Record<string, string>) {
  return NextResponse.json(body, {
    status,
    headers: { ...NO_STORE_SECURITY_HEADERS, ...extraHeaders },
  });
}

export async function POST(request: Request) {
  let clipboardCodeSecret: string;
  try {
    clipboardCodeSecret = getServerClipboardEnv().clipboardCodeSecret;
  } catch {
    return jsonNoStore(
      { error: "Server clipboard configuration is incomplete." },
      500
    );
  }

  const ip = getClientIp(request);
  const rate = await enforceRetrieveRateLimit(ip, { secret: clipboardCodeSecret });
  if (!rate.allowed) {
    return jsonNoStore(
      { error: "Too many retrieval attempts. Please wait a moment." },
      429,
      { "Retry-After": String(rate.retryAfterSeconds) }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonNoStore({ error: "Invalid JSON request body." }, 400);
  }

  if (!body || typeof body !== "object") {
    return jsonNoStore({ error: "Request body must be a JSON object." }, 400);
  }

  const rawCode = "code" in body ? body.code : undefined;
  if (typeof rawCode !== "string" || !/^\d{6}$/.test(rawCode.trim())) {
    return jsonNoStore({ error: "Enter a valid 6-digit retrieval code." }, 400);
  }

  const normalizedCode = rawCode.trim();
  const codeDigest = computeCodeDigest(normalizedCode, clipboardCodeSecret);

  const lookup = await findClipboardItemByDigest(codeDigest);
  if (!lookup.ok) {
    return jsonNoStore(
      { error: "Could not verify retrieval code right now." },
      500
    );
  }

  if (!lookup.row) {
    return jsonNoStore(
      { error: "No active clip matched that 6-digit code." },
      404
    );
  }

  const nowMs = Date.now();
  const expiresAtMs = new Date(lookup.row.expires_at).getTime();
  if (isClipboardItemExpired(lookup.row.expires_at, nowMs)) {
    const fileCleaned = lookup.row.storage_path
      ? await deleteStorageObject(lookup.row.storage_path)
      : true;
    if (fileCleaned) {
      await deleteExpiredClipboardItem(lookup.row.id, new Date(nowMs).toISOString());
    }
    return jsonNoStore(
      { error: "This clip expired after 1,000 seconds." },
      410
    );
  }

  if (lookup.row.content_type === "text") {
    if (!lookup.row.text_content) {
      return jsonNoStore({ error: "Clipboard text is empty." }, 404);
    }

    return jsonNoStore(
      {
        code: normalizedCode,
        type: "text",
        text: lookup.row.text_content,
        createdAt: new Date(lookup.row.created_at).getTime(),
        expiresAt: expiresAtMs,
      },
      200
    );
  }

  if (!lookup.row.storage_path) {
    return jsonNoStore({ error: "Stored file reference is missing." }, 404);
  }

  const sanitizedFilename = sanitizeOriginalFilename(
    lookup.row.original_filename ?? "file"
  );
  const mimeType = normalizeMimeType(lookup.row.mime_type ?? undefined);
  const remainingSeconds = Math.max(
    10,
    Math.ceil((expiresAtMs - nowMs) / 1000)
  );

  const downloadSigned = await createSignedStorageUrl({
    storagePath: lookup.row.storage_path,
    expiresInSeconds: remainingSeconds,
    downloadFilename: sanitizedFilename,
  });

  if (!downloadSigned.ok) {
    return jsonNoStore(
      { error: "Could not generate temporary download link." },
      500
    );
  }

  let previewUrl: string | null = null;
  if (isSafeInlinePreviewMime(mimeType)) {
    const previewSigned = await createSignedStorageUrl({
      storagePath: lookup.row.storage_path,
      expiresInSeconds: remainingSeconds,
    });
    if (previewSigned.ok) {
      previewUrl = previewSigned.signedUrl;
    }
  }

  return jsonNoStore(
    {
      code: normalizedCode,
      type: lookup.row.content_type,
      fileName: sanitizedFilename,
      fileSize: lookup.row.file_size_bytes ?? 0,
      mimeType,
      downloadUrl: downloadSigned.signedUrl,
      previewUrl,
      createdAt: new Date(lookup.row.created_at).getTime(),
      expiresAt: expiresAtMs,
    },
    200
  );
}
