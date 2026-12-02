import { NextResponse } from "next/server";
import { isClipboardItemExpired } from "@/lib/server/clipboard-cleanup";
import {
  computeCodeDigest,
  getServerClipboardEnv,
  isSafeInlinePreviewMime,
  normalizeMimeType,
  sanitizeOriginalFilename,
} from "@/lib/server/clipboard-security";
import { checkRateLimit, getClientIp } from "@/lib/server/rate-limit";
import {
  createSignedStorageUrl,
  deleteExpiredClipboardItem,
  deleteStorageObject,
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

  const nowMs = Date.now();
  const expiresAtMs = new Date(lookup.row.expires_at).getTime();
  if (isClipboardItemExpired(lookup.row.expires_at, nowMs)) {
    const fileCleaned = lookup.row.storage_path
      ? await deleteStorageObject(lookup.row.storage_path)
      : true;
    if (fileCleaned) {
      await deleteExpiredClipboardItem(lookup.row.id, new Date(nowMs).toISOString());
    }
    return NextResponse.json(
      { error: "This clip expired after 1,000 seconds." },
      { status: 410 }
    );
  }

  if (lookup.row.content_type === "text") {
    if (!lookup.row.text_content) {
      return NextResponse.json(
        { error: "Clipboard text is empty." },
        { status: 404 }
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

  if (!lookup.row.storage_path) {
    return NextResponse.json(
      { error: "Stored file reference is missing." },
      { status: 404 }
    );
  }

  const sanitizedFilename = sanitizeOriginalFilename(
    lookup.row.original_filename ?? "file"
  );
  const mimeType = normalizeMimeType(lookup.row.mime_type ?? undefined);
  const remainingSeconds = Math.max(
    10,
    Math.ceil((expiresAtMs - Date.now()) / 1000)
  );

  const downloadSigned = await createSignedStorageUrl({
    storagePath: lookup.row.storage_path,
    expiresInSeconds: remainingSeconds,
    downloadFilename: sanitizedFilename,
  });

  if (!downloadSigned.ok) {
    return NextResponse.json(
      { error: "Could not generate temporary download link." },
      { status: 500 }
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

  return NextResponse.json(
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
    { status: 200 }
  );
}
