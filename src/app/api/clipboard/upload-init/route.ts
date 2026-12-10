import { NextResponse } from "next/server";
import {
  MAX_BUNDLE_FILES,
  MAX_BUNDLE_TOTAL_BYTES,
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

const RESUMABLE_THRESHOLD_BYTES = 20 * 1024 * 1024; // 20 MB (signed PUT goes direct to Supabase)
const RESUMABLE_CHUNK_BYTES = 4 * 1024 * 1024; // 4 MB

interface UploadTargetInput {
  clientId?: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
}

type PreparedUploadTarget =
  | {
      clientId?: string;
      mode: "signed";
      uploadUrl: string;
      storagePath: string;
      contentType: "image" | "file";
      sanitizedFilename: string;
      mimeType: string;
    }
  | {
      clientId?: string;
      mode: "resumable";
      uploadId: string;
      chunkSize: number;
      storagePath: string;
      contentType: "image" | "file";
      sanitizedFilename: string;
      mimeType: string;
    };

async function prepareUploadTarget(
  input: UploadTargetInput
): Promise<{ ok: true; target: PreparedUploadTarget } | { ok: false; error: string }> {
  const sanitizedFilename = sanitizeOriginalFilename(input.fileName);
  const mimeType = normalizeMimeType(input.mimeType);
  const contentType: "image" | "file" = isSafeInlineImageMime(mimeType)
    ? "image"
    : "file";

  const extMatch = /\.([a-z0-9]{1,10})$/i.exec(sanitizedFilename);
  const storagePath = generateUnpredictableStoragePath(
    contentType,
    extMatch?.[1]
  );

  if (input.fileSize > RESUMABLE_THRESHOLD_BYTES) {
    const tus = await createTusUploadSession({
      storagePath,
      fileSize: input.fileSize,
      mimeType,
    });
    if (!tus.ok) {
      return { ok: false, error: `Could not initialize resumable upload for ${sanitizedFilename}.` };
    }
    return {
      ok: true,
      target: {
        clientId: input.clientId,
        mode: "resumable",
        uploadId: tus.uploadId,
        chunkSize: RESUMABLE_CHUNK_BYTES,
        storagePath,
        contentType,
        sanitizedFilename,
        mimeType,
      },
    };
  }

  const signed = await createSignedUploadUrl(storagePath);
  if (!signed.ok) {
    return { ok: false, error: `Could not initialize upload for ${sanitizedFilename}.` };
  }

  return {
    ok: true,
    target: {
      clientId: input.clientId,
      mode: "signed",
      uploadUrl: signed.uploadUrl,
      storagePath,
      contentType,
      sanitizedFilename,
      mimeType,
    },
  };
}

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

  if ("files" in body && Array.isArray(body.files)) {
    if (body.files.length === 0) {
      return jsonNoStore({ error: "Select at least one file to upload." }, 400);
    }
    if (body.files.length > MAX_BUNDLE_FILES) {
      return jsonNoStore(
        { error: `Maximum ${MAX_BUNDLE_FILES} files allowed per sharing session.` },
        413
      );
    }

    const inputs: UploadTargetInput[] = [];
    let totalSize = 0;

    for (const rawItem of body.files) {
      if (!rawItem || typeof rawItem !== "object") {
        return jsonNoStore({ error: "Invalid file entry in upload request." }, 400);
      }
      const item = rawItem as {
        fileName?: unknown;
        fileSize?: unknown;
        mimeType?: unknown;
        clientId?: unknown;
      };
      const fileName = typeof item.fileName === "string" ? item.fileName : "file";
      const fileSize = typeof item.fileSize === "number" ? item.fileSize : 0;
      const mimeType = typeof item.mimeType === "string" ? item.mimeType : "";
      const clientId = typeof item.clientId === "string" ? item.clientId : undefined;

      if (!Number.isInteger(fileSize) || fileSize <= 0) {
        return jsonNoStore(
          { error: `File "${sanitizeOriginalFilename(fileName)}" is empty (0 bytes).` },
          400
        );
      }
      if (fileSize > MAX_CLIPBOARD_FILE_BYTES) {
        return jsonNoStore(
          {
            error: `File "${sanitizeOriginalFilename(fileName)}" exceeds the 50 MB per-file Supabase Storage limit.`,
          },
          413
        );
      }

      totalSize += fileSize;
      if (totalSize > MAX_BUNDLE_TOTAL_BYTES) {
        return jsonNoStore(
          { error: "Total upload size exceeds the 250 MB session limit." },
          413
        );
      }

      inputs.push({ clientId, fileName, fileSize, mimeType });
    }

    const results: PreparedUploadTarget[] = [];
    const batchSize = 20;
    for (let i = 0; i < inputs.length; i += batchSize) {
      const slice = inputs.slice(i, i + batchSize);
      const prepared = await Promise.all(slice.map((item) => prepareUploadTarget(item)));
      for (const res of prepared) {
        if (!res.ok) {
          return jsonNoStore({ error: res.error }, 500);
        }
        results.push(res.target);
      }
    }

    return jsonNoStore({ files: results }, 200);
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

  const prepared = await prepareUploadTarget({
    fileName: rawName,
    fileSize: rawSize,
    mimeType: rawMime,
  });

  if (!prepared.ok) {
    return jsonNoStore({ error: prepared.error }, 500);
  }

  return jsonNoStore(prepared.target, 200);
}
