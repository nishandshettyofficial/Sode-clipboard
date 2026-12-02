import { NextResponse } from "next/server";
import {
  CLIPBOARD_TTL_SECONDS,
  MAX_CLIPBOARD_FILE_BYTES,
  MAX_CLIPBOARD_TEXT_CHARS,
  computeCodeDigest,
  generateSecureSixDigitCode,
  getServerClipboardEnv,
  normalizeMimeType,
  sanitizeOriginalFilename,
} from "@/lib/server/clipboard-security";
import { checkRateLimit, getClientIp } from "@/lib/server/rate-limit";
import {
  insertFileClipboardItem,
  insertTextClipboardItem,
} from "@/lib/server/supabase-rest";

const MAX_CODE_ATTEMPTS = 5;
const STORAGE_PATH_PATTERN =
  /^(image|file)\/\d{4}-\d{2}-\d{2}\/[0-9a-f-]{36}(\.[a-z0-9]{1,10})?$/;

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

  if (candidateType === "text") {
    const candidateText = "text" in body ? body.text : undefined;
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

    if (!STORAGE_PATH_PATTERN.test(storagePath)) {
      return NextResponse.json(
        { error: "Invalid storage path." },
        { status: 400 }
      );
    }

    if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX_CLIPBOARD_FILE_BYTES) {
      return NextResponse.json(
        { error: "File size must be between 1 byte and 50 MB." },
        { status: 400 }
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
        fileSizeBytes: fileSize,
        expiresAtIso,
      });

      if (inserted.ok) {
        return NextResponse.json(
          {
            code,
            type: candidateType,
            fileName: originalFilename,
            fileSize,
            mimeType,
            createdAt: new Date(inserted.row.created_at).getTime(),
            expiresAt: new Date(inserted.row.expires_at).getTime(),
          },
          { status: 201 }
        );
      }

      if (!inserted.conflict) {
        return NextResponse.json(
          { error: "Could not save file metadata. Please try again." },
          { status: 500 }
        );
      }
    }

    return NextResponse.json(
      { error: "Unable to allocate a unique retrieval code. Please retry." },
      { status: 503 }
    );
  }

  return NextResponse.json(
    { error: "Unsupported clipboard content type." },
    { status: 400 }
  );
}
