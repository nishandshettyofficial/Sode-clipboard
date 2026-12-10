import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import {
  BUNDLE_MANIFEST_FILENAME,
  BUNDLE_MANIFEST_MIME,
  CLIPBOARD_TTL_SECONDS,
  MAX_BUNDLE_FILES,
  MAX_BUNDLE_TOTAL_BYTES,
  MAX_CLIPBOARD_FILE_BYTES,
  MAX_CLIPBOARD_TEXT_CHARS,
  NO_STORE_SECURITY_HEADERS,
  computeCodeDigest,
  generateSecureSixDigitCode,
  generateUnpredictableStoragePath,
  getServerClipboardEnv,
  isValidStoragePath,
  normalizeMimeType,
  sanitizeOriginalFilename,
  sanitizeRelativePath,
  type BundleManifest,
  type BundleManifestItem,
} from "@/lib/server/clipboard-security";
import { enforceSendRateLimit, getClientIp } from "@/lib/server/rate-limit";
import {
  insertFileClipboardItem,
  insertTextClipboardItem,
  uploadJsonToStorage,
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

  if (candidateType === "bundle") {
    const rawFiles = "files" in body && Array.isArray(body.files) ? body.files : null;
    if (!rawFiles || rawFiles.length === 0) {
      return jsonNoStore({ error: "Select at least one file to share." }, 400);
    }
    if (rawFiles.length > MAX_BUNDLE_FILES) {
      return jsonNoStore(
        { error: `Maximum ${MAX_BUNDLE_FILES} files allowed per sharing session.` },
        413
      );
    }

    const parsedInputs: Array<{
      relativePath: string;
      fileName: string;
      storagePath: string;
      mimeType: string;
    }> = [];
    const seenPaths = new Set<string>();

    for (const rawItem of rawFiles) {
      if (!rawItem || typeof rawItem !== "object") {
        return jsonNoStore({ error: "Invalid file item in bundle." }, 400);
      }
      const item = rawItem as {
        storagePath?: unknown;
        relativePath?: unknown;
        mimeType?: unknown;
      };
      const storagePath =
        typeof item.storagePath === "string" ? item.storagePath.trim() : "";
      const rawRelative =
        typeof item.relativePath === "string" ? item.relativePath : "file";
      const rawMime = typeof item.mimeType === "string" ? item.mimeType : "";

      if (!isValidStoragePath(storagePath)) {
        return jsonNoStore({ error: "Invalid storage path in bundle." }, 400);
      }

      let safePath = sanitizeRelativePath(rawRelative);
      if (seenPaths.has(safePath)) {
        const dotIdx = safePath.lastIndexOf(".");
        const suffix = `-${seenPaths.size + 1}`;
        safePath =
          dotIdx > safePath.lastIndexOf("/")
            ? `${safePath.slice(0, dotIdx)}${suffix}${safePath.slice(dotIdx)}`
            : `${safePath}${suffix}`;
      }
      seenPaths.add(safePath);

      const fileName = safePath.split("/").pop() || "file";
      parsedInputs.push({
        relativePath: safePath,
        fileName,
        storagePath,
        mimeType: normalizeMimeType(rawMime),
      });
    }

    const verifiedItems: BundleManifestItem[] = [];
    let totalSize = 0;
    const batchSize = 20;

    for (let i = 0; i < parsedInputs.length; i += batchSize) {
      const slice = parsedInputs.slice(i, i + batchSize);
      const checks = await Promise.all(
        slice.map(async (entry) => ({
          entry,
          verified: await verifyStoredObjectSize(entry.storagePath),
        }))
      );

      for (const { entry, verified } of checks) {
        if (!verified.ok) {
          return jsonNoStore(
            { error: `Uploaded file "${entry.fileName}" was not found in private storage.` },
            400
          );
        }
        totalSize += verified.sizeBytes;
        if (totalSize > MAX_BUNDLE_TOTAL_BYTES) {
          return jsonNoStore(
            { error: "Total bundle size exceeds the 250 MB maximum limit." },
            413
          );
        }
        verifiedItems.push({
          id: randomUUID(),
          relativePath: entry.relativePath,
          fileName: entry.fileName,
          storagePath: entry.storagePath,
          fileSize: verified.sizeBytes,
          mimeType: entry.mimeType,
        });
      }
    }

    const manifest: BundleManifest = {
      version: 1,
      totalFiles: verifiedItems.length,
      totalSize,
      items: verifiedItems,
    };

    const manifestPath = generateUnpredictableStoragePath("file", "json");
    const manifestUpload = await uploadJsonToStorage(manifestPath, manifest);
    if (!manifestUpload.ok) {
      return jsonNoStore(
        { error: "Could not save bundle manifest. Please try again." },
        500
      );
    }

    for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt += 1) {
      const code = generateSecureSixDigitCode();
      const codeDigest = computeCodeDigest(code, clipboardCodeSecret);

      const inserted = await insertFileClipboardItem({
        codeDigest,
        contentType: "file",
        storagePath: manifestPath,
        originalFilename: BUNDLE_MANIFEST_FILENAME,
        mimeType: BUNDLE_MANIFEST_MIME,
        fileSizeBytes: manifestUpload.sizeBytes,
        expiresAtIso,
      });

      if (inserted.ok) {
        return jsonNoStore(
          {
            code,
            type: "bundle",
            totalFiles: manifest.totalFiles,
            totalSize: manifest.totalSize,
            items: manifest.items.map((item) => ({
              id: item.id,
              relativePath: item.relativePath,
              fileName: item.fileName,
              fileSize: item.fileSize,
              mimeType: item.mimeType,
            })),
            createdAt: new Date(inserted.row.created_at).getTime(),
            expiresAt: new Date(inserted.row.expires_at).getTime(),
          },
          201
        );
      }

      if (!inserted.conflict) {
        return jsonNoStore(
          { error: "Could not save bundle metadata. Please try again." },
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
