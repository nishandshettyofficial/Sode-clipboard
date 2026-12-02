import { NextResponse } from "next/server";
import {
  MAX_CLIPBOARD_FILE_BYTES,
  generateUnpredictableStoragePath,
  isSafeInlineImageMime,
  normalizeMimeType,
  sanitizeOriginalFilename,
} from "@/lib/server/clipboard-security";
import { checkRateLimit, getClientIp } from "@/lib/server/rate-limit";
import {
  createSignedUploadUrl,
  createTusUploadSession,
} from "@/lib/server/supabase-rest";

const RESUMABLE_THRESHOLD_BYTES = 4 * 1024 * 1024; // 4 MB
const RESUMABLE_CHUNK_BYTES = 3 * 1024 * 1024; // 3 MB

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const rate = checkRateLimit(`send:${ip}`, 20, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many upload requests. Please wait a moment." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Request body must be an object." }, { status: 400 });
  }

  const rawName = "fileName" in body && typeof body.fileName === "string" ? body.fileName : "";
  const rawSize = "fileSize" in body && typeof body.fileSize === "number" ? body.fileSize : 0;
  const rawMime = "mimeType" in body && typeof body.mimeType === "string" ? body.mimeType : "";

  if (!Number.isFinite(rawSize) || rawSize <= 0) {
    return NextResponse.json({ error: "File must not be empty." }, { status: 400 });
  }

  if (rawSize > MAX_CLIPBOARD_FILE_BYTES) {
    return NextResponse.json(
      { error: "File exceeds the 50 MB maximum upload limit." },
      { status: 413 }
    );
  }

  const sanitizedFilename = sanitizeOriginalFilename(rawName);
  const mimeType = normalizeMimeType(rawMime);
  const contentType: "image" | "file" = isSafeInlineImageMime(mimeType)
    ? "image"
    : "file";

  const extMatch = /\.([a-z0-9]{1,10})$/i.exec(sanitizedFilename);
  const storagePath = generateUnpredictableStoragePath(
    contentType,
    extMatch?.[1]
  );

  if (rawSize > RESUMABLE_THRESHOLD_BYTES) {
    const tus = await createTusUploadSession({
      storagePath,
      fileSize: rawSize,
      mimeType,
    });
    if (!tus.ok) {
      return NextResponse.json({ error: tus.message }, { status: 500 });
    }
    return NextResponse.json({
      mode: "resumable",
      uploadId: tus.uploadId,
      chunkSize: RESUMABLE_CHUNK_BYTES,
      storagePath,
      contentType,
      sanitizedFilename,
      mimeType,
    });
  }

  const signed = await createSignedUploadUrl(storagePath);
  if (!signed.ok) {
    return NextResponse.json({ error: signed.message }, { status: 500 });
  }

  return NextResponse.json({
    mode: "signed",
    uploadUrl: signed.uploadUrl,
    storagePath,
    contentType,
    sanitizedFilename,
    mimeType,
  });
}
