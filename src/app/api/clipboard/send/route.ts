import { NextResponse } from "next/server";
import {
  CLIPBOARD_TTL_SECONDS,
  MAX_CLIPBOARD_FILE_BYTES,
  MAX_CLIPBOARD_TEXT_CHARS,
  NO_STORE_SECURITY_HEADERS,
  computeCodeDigest,
  generateSecureSixDigitCode,
  getServerClipboardEnv,
  isValidStoragePath,
  normalizeMimeType,
  sanitizeOriginalFilename,
} from "@/lib/server/clipboard-security";
import { enforceSendRateLimit, getClientIp } from "@/lib/server/rate-limit";
import {
  insertFileClipboardItem,
  insertTextClipboardItem,
  verifyStoredObjectSize,
} from "@/lib/server/supabase-rest";

const MAX_CODE_ATTEMPTS = 5;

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
      { error: "Too many send requests. Please wait a moment and try again." },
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

  const candidateType = "type" in body ? body.type : undefined;

  const expiresAtIso = new Date(
    Date.now() + CLIPBOARD_TTL_SECONDS * 1000
  ).toISOString();

  if (candidateType === "text") {
    const candidateText = "text" in body ? body.text : undefined;
    if (typeof candidateText !== "string" || candidateText.trim().length === 0) {
      return jsonNoStore(
        { error: "Enter or paste non-empty text before sending." },
        400
      );
    }

    if (candidateText.length > MAX_CLIPBOARD_TEXT_CHARS) {
      return jsonNoStore(
        {
          error: `Text exceeds the ${MAX_CLIPBOARD_TEXT_CHARS.toLocaleString()}-character limit.`,
        },
        400
      );
    }

    for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt += 1) {
      const code = generateSecureSixDigitCode();
      const codeDigest = computeCodeDigest(code, clipboardCodeSecret);

      const inserted = await insertTextClipboardItem({
        codeDigest,
        textContent: candidateText,
        expiresAtIso,
      });

      if (inserted.ok) {
        return jsonNoStore(
          {
            code,
            type: "text",
            createdAt: new Date(inserted.row.created_at).getTime(),
            expiresAt: new Date(inserted.row.expires_at).getTime(),
          },
          201
        );
      }

      if (!inserted.conflict) {
        return jsonNoStore(
          { error: "Could not save clipboard item. Please try again." },
          500
        );
      }
    }

    return jsonNoStore(
      { error: "Unable to allocate a unique retrieval code. Please retry." },
      503
    );
  }

  if (candidateType === "image" || candidateType === "file") {
    const storagePath =
      "storagePath" in body && typeof body.storagePath === "string"
        ? body.storagePath.trim()
        : "";
    const rawFileName =
      "fileName" in body && typeof body.fileName === "string" ? body.fileName : "";
    const fileSize =
      "fileSize" in body && typeof body.fileSize === "number" ? body.fileSize : 0;
    const rawMime =
      "mimeType" in body && typeof body.mimeType === "string" ? body.mimeType : "";

    if (!isValidStoragePath(storagePath)) {
      return jsonNoStore({ error: "Invalid storage path." }, 400);
    }

    if (
      !Number.isInteger(fileSize) ||
      fileSize <= 0 ||
      fileSize > MAX_CLIPBOARD_FILE_BYTES
    ) {
      return jsonNoStore(
        { error: "File size must be between 1 byte and 50 MB." },
        400
      );
    }

    // Verify the file actually exists in private storage and matches allowed size.
    const verifiedObject = await verifyStoredObjectSize(storagePath);
    if (!verifiedObject.ok) {
      return jsonNoStore(
        { error: "Uploaded file was not found in private storage." },
        400
      );
    }

    const originalFilename = sanitizeOriginalFilename(rawFileName);
    const mimeType = normalizeMimeType(rawMime);

    for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt += 1) {
      const code = generateSecureSixDigitCode();
      const codeDigest = computeCodeDigest(code, clipboardCodeSecret);

      const inserted = await insertFileClipboardItem({
        codeDigest,
        contentType: candidateType,
        storagePath,
        originalFilename,
        mimeType,
        fileSizeBytes: verifiedObject.sizeBytes,
        expiresAtIso,
      });

      if (inserted.ok) {
        return jsonNoStore(
          {
            code,
            type: candidateType,
            fileName: originalFilename,
            fileSize: verifiedObject.sizeBytes,
            mimeType,
            createdAt: new Date(inserted.row.created_at).getTime(),
            expiresAt: new Date(inserted.row.expires_at).getTime(),
          },
          201
        );
      }

      if (!inserted.conflict) {
        return jsonNoStore(
          { error: "Could not save file metadata. Please try again." },
          500
        );
      }
    }

    return jsonNoStore(
      { error: "Unable to allocate a unique retrieval code. Please retry." },
      503
    );
  }

  return jsonNoStore({ error: "Unsupported clipboard content type." }, 400);
}
