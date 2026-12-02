import { NextResponse } from "next/server";
import {
  MAX_CLIPBOARD_FILE_BYTES,
  NO_STORE_SECURITY_HEADERS,
  generateUnpredictableStoragePath,
  getServerClipboardEnv,
  isSafeInlineImageMime,
  normalizeMimeType,
  sanitizeOriginalFilename,
} from "@/lib/server/clipboard-security";
import { enforceSendRateLimit, getClientIp } from "@/lib/server/rate-limit";
import {
  createSignedUploadUrl,
  createTusUploadSession,
} from "@/lib/server/supabase-rest";

const RESUMABLE_THRESHOLD_BYTES = 4 * 1024 * 1024; // 4 MB
const RESUMABLE_CHUNK_BYTES = 3 * 1024 * 1024; // 3 MB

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
  const rate = await enforceSendRateLimit(ip, { secret: clipboardCodeSecret });
  if (!rate.allowed) {
    return jsonNoStore(
      { error: "Too many upload requests. Please wait a moment." },
      429,
      { "Retry-After": String(rate.retryAfterSeconds) }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonNoStore({ error: "Invalid JSON body." }, 400);
  }

  if (!body || typeof body !== "object") {
    return jsonNoStore({ error: "Request body must be an object." }, 400);
  }

  const rawName = "fileName" in body && typeof body.fileName === "string" ? body.fileName : "";
  const rawSize = "fileSize" in body && typeof body.fileSize === "number" ? body.fileSize : 0;
  const rawMime = "mimeType" in body && typeof body.mimeType === "string" ? body.mimeType : "";

  if (!Number.isInteger(rawSize) || rawSize <= 0) {
    return jsonNoStore({ error: "File must not be empty." }, 400);
  }

  if (rawSize > MAX_CLIPBOARD_FILE_BYTES) {
    return jsonNoStore(
      { error: "File exceeds the 50 MB maximum upload limit." },
      413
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
      return jsonNoStore({ error: "Could not initialize resumable upload." }, 500);
    }
    return jsonNoStore(
      {
        mode: "resumable",
        uploadId: tus.uploadId,
        chunkSize: RESUMABLE_CHUNK_BYTES,
        storagePath,
        contentType,
        sanitizedFilename,
        mimeType,
      },
      200
    );
  }

  const signed = await createSignedUploadUrl(storagePath);
  if (!signed.ok) {
    return jsonNoStore({ error: "Could not initialize file upload." }, 500);
  }

  return jsonNoStore(
    {
      mode: "signed",
      uploadUrl: signed.uploadUrl,
      storagePath,
      contentType,
      sanitizedFilename,
      mimeType,
    },
    200
  );
}
