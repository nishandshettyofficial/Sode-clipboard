import { NextResponse } from "next/server";
import { isClipboardItemExpired } from "@/lib/server/clipboard-cleanup";
import {
  MAX_CLIPBOARD_PASSWORD_LEN,
  MIN_CLIPBOARD_PASSWORD_LEN,
  NO_STORE_SECURITY_HEADERS,
  computeCodeDigest,
  computeCustomCodeDigest,
  getServerClipboardEnv,
  isBundleManifestRow,
  isProtectedEnvelopeRow,
  isSafeInlinePreviewMime,
  normalizeMimeType,
  sanitizeOriginalFilename,
  verifyClipboardPassword,
  type BundleManifest,
  type ProtectedEnvelope,
} from "@/lib/server/clipboard-security";
import { enforceRetrieveRateLimit, getClientIp } from "@/lib/server/rate-limit";
import {
  createSignedStorageUrl,
  deleteExpiredClipboardItem,
  deleteStorageObject,
  downloadJsonFromStorage,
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

  const rawCustomCode =
    "customCode" in body && typeof body.customCode === "string"
      ? body.customCode
      : "";
  const rawCode = "code" in body ? body.code : undefined;

  let normalizedCode = "";
  let codeDigest = "";
  let retrievedViaCustomPassword = false;

  if (rawCustomCode.length > 0) {
    if (
      rawCustomCode.length < MIN_CLIPBOARD_PASSWORD_LEN ||
      rawCustomCode.length > MAX_CLIPBOARD_PASSWORD_LEN
    ) {
      return jsonNoStore(
        {
          error: `Enter a valid password (${MIN_CLIPBOARD_PASSWORD_LEN}–${MAX_CLIPBOARD_PASSWORD_LEN} characters).`,
        },
        400
      );
    }
    normalizedCode = rawCustomCode;
    codeDigest = computeCustomCodeDigest(rawCustomCode, clipboardCodeSecret);
    retrievedViaCustomPassword = true;
  } else {
    if (typeof rawCode !== "string" || !/^\d{6}$/.test(rawCode.trim())) {
      return jsonNoStore({ error: "Enter a valid 6-digit retrieval code." }, 400);
    }
    normalizedCode = rawCode.trim();
    codeDigest = computeCodeDigest(normalizedCode, clipboardCodeSecret);
  }

  const providedPassword =
    "password" in body && typeof body.password === "string"
      ? body.password
      : "";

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
    let fileCleaned = true;
    if (lookup.row.storage_path) {
      if (isProtectedEnvelopeRow(lookup.row)) {
        const envResult = await downloadJsonFromStorage<ProtectedEnvelope>(
          lookup.row.storage_path
        );
        if (envResult.ok && envResult.data.payload) {
          const payload = envResult.data.payload;
          if (payload.kind === "file" && payload.storagePath) {
            const deleted = await deleteStorageObject(payload.storagePath);
            if (!deleted) fileCleaned = false;
          } else if (payload.kind === "bundle" && Array.isArray(payload.manifest?.items)) {
            for (const item of payload.manifest.items) {
              if (item.storagePath) {
                const deleted = await deleteStorageObject(item.storagePath);
                if (!deleted) fileCleaned = false;
              }
            }
          }
        }
      } else if (isBundleManifestRow(lookup.row)) {
        const manifest = await downloadJsonFromStorage<BundleManifest>(
          lookup.row.storage_path
        );
        if (manifest.ok && Array.isArray(manifest.data.items)) {
          for (const item of manifest.data.items) {
            if (item.storagePath) {
              const deleted = await deleteStorageObject(item.storagePath);
              if (!deleted) fileCleaned = false;
            }
          }
        }
      }
      if (fileCleaned) {
        fileCleaned = await deleteStorageObject(lookup.row.storage_path);
      }
    }
    if (fileCleaned) {
      await deleteExpiredClipboardItem(lookup.row.id, new Date(nowMs).toISOString());
    }
    return jsonNoStore(
      { error: "This clip has expired and was removed." },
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
        passwordProtected: retrievedViaCustomPassword,
        createdAt: new Date(lookup.row.created_at).getTime(),
        expiresAt: expiresAtMs,
      },
      200
    );
  }

  if (!lookup.row.storage_path) {
    return jsonNoStore({ error: "Stored file reference is missing." }, 404);
  }

  const remainingSeconds = Math.max(
    10,
    Math.ceil((expiresAtMs - nowMs) / 1000)
  );

  const createdAtMs = new Date(lookup.row.created_at).getTime();

  const resolveBundleResponse = async (
    manifest: BundleManifest,
    passwordProtected: boolean
  ) => {
    const resolvedItems: Array<{
      id: string;
      relativePath: string;
      fileName: string;
      fileSize: number;
      mimeType: string;
      downloadUrl: string;
      previewUrl: string | null;
    }> = [];

    const batchSize = 8;
    const rawItems = manifest.items;
    for (let i = 0; i < rawItems.length; i += batchSize) {
      const slice = rawItems.slice(i, i + batchSize);
      const signedBatch = await Promise.all(
        slice.map(async (item) => {
          const safeName = sanitizeOriginalFilename(item.fileName || "file");
          const safeMime = normalizeMimeType(item.mimeType);
          const downloadSigned = await createSignedStorageUrl({
            storagePath: item.storagePath,
            expiresInSeconds: remainingSeconds,
            downloadFilename: safeName,
          });
          if (!downloadSigned.ok) {
            return null;
          }

          let previewUrl: string | null = null;
          if (isSafeInlinePreviewMime(safeMime)) {
            const previewSigned = await createSignedStorageUrl({
              storagePath: item.storagePath,
              expiresInSeconds: remainingSeconds,
            });
            if (previewSigned.ok) {
              previewUrl = previewSigned.signedUrl;
            }
          }

          return {
            id: item.id,
            relativePath: item.relativePath,
            fileName: safeName,
            fileSize: item.fileSize,
            mimeType: safeMime,
            downloadUrl: downloadSigned.signedUrl,
            previewUrl,
          };
        })
      );

      for (const resolved of signedBatch) {
        if (!resolved) {
          return jsonNoStore(
            { error: "Could not generate temporary download links for all files." },
            500
          );
        }
        resolvedItems.push(resolved);
      }
    }

    return jsonNoStore(
      {
        code: normalizedCode,
        type: "bundle",
        totalFiles: manifest.totalFiles,
        totalSize: manifest.totalSize,
        items: resolvedItems,
        passwordProtected,
        createdAt: createdAtMs,
        expiresAt: expiresAtMs,
      },
      200
    );
  };

  if (isProtectedEnvelopeRow(lookup.row)) {
    const envelopeResult = await downloadJsonFromStorage<ProtectedEnvelope>(
      lookup.row.storage_path
    );
    if (!envelopeResult.ok || !envelopeResult.data?.passwordHash) {
      return jsonNoStore(
        { error: "Could not load protected clip metadata." },
        500
      );
    }

    if (!providedPassword) {
      return jsonNoStore(
        {
          requiresPassword: true,
          error: "This clip is password-protected.",
        },
        401
      );
    }

    if (!verifyClipboardPassword(providedPassword, envelopeResult.data.passwordHash)) {
      return jsonNoStore(
        {
          requiresPassword: true,
          error: "Incorrect password. Please try again.",
        },
        401
      );
    }

    const payload = envelopeResult.data.payload;
    if (payload.kind === "text") {
      return jsonNoStore(
        {
          code: normalizedCode,
          type: "text",
          text: payload.text,
          passwordProtected: true,
          createdAt: new Date(lookup.row.created_at).getTime(),
          expiresAt: expiresAtMs,
        },
        200
      );
    }

    if (payload.kind === "bundle") {
      return resolveBundleResponse(payload.manifest, true);
    }

    const safeFileName = sanitizeOriginalFilename(payload.fileName || "file");
    const safeMime = normalizeMimeType(payload.mimeType);
    const downloadSigned = await createSignedStorageUrl({
      storagePath: payload.storagePath,
      expiresInSeconds: remainingSeconds,
      downloadFilename: safeFileName,
    });
    if (!downloadSigned.ok) {
      return jsonNoStore(
        { error: "Could not generate temporary download link." },
        500
      );
    }

    let previewUrl: string | null = null;
    if (isSafeInlinePreviewMime(safeMime)) {
      const previewSigned = await createSignedStorageUrl({
        storagePath: payload.storagePath,
        expiresInSeconds: remainingSeconds,
      });
      if (previewSigned.ok) {
        previewUrl = previewSigned.signedUrl;
      }
    }

    return jsonNoStore(
      {
        code: normalizedCode,
        type: payload.contentType,
        fileName: safeFileName,
        fileSize: payload.fileSize,
        mimeType: safeMime,
        downloadUrl: downloadSigned.signedUrl,
        previewUrl,
        passwordProtected: true,
        createdAt: new Date(lookup.row.created_at).getTime(),
        expiresAt: expiresAtMs,
      },
      200
    );
  }

  if (isBundleManifestRow(lookup.row)) {
    const manifestResult = await downloadJsonFromStorage<BundleManifest>(
      lookup.row.storage_path
    );
    if (!manifestResult.ok || !Array.isArray(manifestResult.data.items)) {
      return jsonNoStore(
        { error: "Could not load shared folder manifest." },
        500
      );
    }

    return resolveBundleResponse(manifestResult.data, retrievedViaCustomPassword);
  }

  const sanitizedFilename = sanitizeOriginalFilename(
    lookup.row.original_filename ?? "file"
  );
  const mimeType = normalizeMimeType(lookup.row.mime_type ?? undefined);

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
      passwordProtected: retrievedViaCustomPassword,
      createdAt: new Date(lookup.row.created_at).getTime(),
      expiresAt: expiresAtMs,
    },
    200
  );
}
