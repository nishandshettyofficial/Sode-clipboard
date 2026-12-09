import {
  CLIPBOARD_BUCKET_NAME,
  MAX_CLIPBOARD_FILE_BYTES,
  getServerClipboardEnv,
} from "./clipboard-security.ts";

export interface ClipboardItemRow {
  id: string;
  code_digest: string;
  content_type: "text" | "image" | "file";
  text_content: string | null;
  storage_path: string | null;
  original_filename: string | null;
  mime_type: string | null;
  file_size_bytes: number | null;
  created_at: string;
  expires_at: string;
}

function buildSupabaseHeaders(extra?: Record<string, string>): HeadersInit {
  const { supabaseSecretKey } = getServerClipboardEnv();
  return {
    apikey: supabaseSecretKey,
    Authorization: `Bearer ${supabaseSecretKey}`,
    "Content-Type": "application/json",
    ...extra,
  };
}

export async function insertTextClipboardItem(params: {
  codeDigest: string;
  textContent: string;
  expiresAtIso: string;
}): Promise<
  | { ok: true; row: ClipboardItemRow }
  | { ok: false; conflict: boolean; message: string }
> {
  const { supabaseUrl } = getServerClipboardEnv();
  const response = await fetch(`${supabaseUrl}/rest/v1/clipboard_items`, {
    method: "POST",
    headers: buildSupabaseHeaders({
      Prefer: "return=representation",
    }),
    body: JSON.stringify({
      code_digest: params.codeDigest,
      content_type: "text",
      text_content: params.textContent,
      expires_at: params.expiresAtIso,
    }),
    cache: "no-store",
  });

  if (response.ok) {
    const rows = (await response.json()) as ClipboardItemRow[];
    const row = rows[0];
    if (!row) {
      return { ok: false, conflict: false, message: "No record returned from database." };
    }
    return { ok: true, row };
  }

  const errorText = await response.text();
  if (response.status === 409 || errorText.includes("23505")) {
    return { ok: false, conflict: true, message: "Code digest collision." };
  }

  return {
    ok: false,
    conflict: false,
    message: `Database insert failed (${response.status}).`,
  };
}

export async function insertFileClipboardItem(params: {
  codeDigest: string;
  contentType: "image" | "file";
  storagePath: string;
  originalFilename: string;
  mimeType: string;
  fileSizeBytes: number;
  expiresAtIso: string;
}): Promise<
  | { ok: true; row: ClipboardItemRow }
  | { ok: false; conflict: boolean; message: string }
> {
  const { supabaseUrl } = getServerClipboardEnv();
  const response = await fetch(`${supabaseUrl}/rest/v1/clipboard_items`, {
    method: "POST",
    headers: buildSupabaseHeaders({
      Prefer: "return=representation",
    }),
    body: JSON.stringify({
      code_digest: params.codeDigest,
      content_type: params.contentType,
      storage_path: params.storagePath,
      original_filename: params.originalFilename,
      mime_type: params.mimeType,
      file_size_bytes: params.fileSizeBytes,
      expires_at: params.expiresAtIso,
    }),
    cache: "no-store",
  });

  if (response.ok) {
    const rows = (await response.json()) as ClipboardItemRow[];
    const row = rows[0];
    if (!row) {
      return { ok: false, conflict: false, message: "No record returned from database." };
    }
    return { ok: true, row };
  }

  const errorText = await response.text();
  if (response.status === 409 || errorText.includes("23505")) {
    return { ok: false, conflict: true, message: "Code digest collision." };
  }

  return {
    ok: false,
    conflict: false,
    message: `Database insert failed (${response.status}).`,
  };
}

export async function findClipboardItemByDigest(
  codeDigest: string
): Promise<
  | { ok: true; row: ClipboardItemRow | null }
  | { ok: false; message: string }
> {
  const { supabaseUrl } = getServerClipboardEnv();
  const url = new URL(`${supabaseUrl}/rest/v1/clipboard_items`);
  url.searchParams.set("code_digest", `eq.${codeDigest}`);
  url.searchParams.set(
    "select",
    "id,code_digest,content_type,text_content,storage_path,original_filename,mime_type,file_size_bytes,created_at,expires_at"
  );
  url.searchParams.set("limit", "1");

  const response = await fetch(url.toString(), {
    method: "GET",
    headers: buildSupabaseHeaders(),
    cache: "no-store",
  });

  if (!response.ok) {
    return {
      ok: false,
      message: `Database lookup failed (${response.status}).`,
    };
  }

  const rows = (await response.json()) as ClipboardItemRow[];
  return { ok: true, row: rows[0] ?? null };
}

export async function fetchExpiredClipboardItems(
  nowIso: string,
  limit = 100
): Promise<
  | { ok: true; rows: ClipboardItemRow[] }
  | { ok: false; message: string }
> {
  const { supabaseUrl } = getServerClipboardEnv();
  const url = new URL(`${supabaseUrl}/rest/v1/clipboard_items`);
  url.searchParams.set("expires_at", `lte.${nowIso}`);
  url.searchParams.set(
    "select",
    "id,code_digest,content_type,text_content,storage_path,original_filename,mime_type,file_size_bytes,created_at,expires_at"
  );
  url.searchParams.set("order", "expires_at.asc");
  url.searchParams.set("limit", String(limit));

  const response = await fetch(url.toString(), {
    method: "GET",
    headers: buildSupabaseHeaders(),
    cache: "no-store",
  });

  if (!response.ok) {
    return {
      ok: false,
      message: `Failed to query expired items (${response.status}).`,
    };
  }

  const rows = (await response.json()) as ClipboardItemRow[];
  return { ok: true, rows };
}

export async function deleteExpiredClipboardItem(
  id: string,
  nowIso = new Date().toISOString()
): Promise<boolean> {
  const { supabaseUrl } = getServerClipboardEnv();
  const url = new URL(`${supabaseUrl}/rest/v1/clipboard_items`);
  url.searchParams.set("id", `eq.${id}`);
  url.searchParams.set("expires_at", `lte.${nowIso}`);

  try {
    const response = await fetch(url.toString(), {
      method: "DELETE",
      headers: buildSupabaseHeaders(),
      cache: "no-store",
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function createSignedUploadUrl(
  storagePath: string
): Promise<{ ok: true; uploadUrl: string } | { ok: false; message: string }> {
  const { supabaseUrl } = getServerClipboardEnv();
  const response = await fetch(
    `${supabaseUrl}/storage/v1/object/upload/sign/${CLIPBOARD_BUCKET_NAME}/${storagePath}`,
    {
      method: "POST",
      headers: buildSupabaseHeaders(),
      body: JSON.stringify({}),
      cache: "no-store",
    }
  );

  if (!response.ok) {
    return { ok: false, message: `Failed to create signed upload URL (${response.status}).` };
  }

  const data = (await response.json()) as { url?: string };
  if (!data.url) {
    return { ok: false, message: "Signed upload URL missing from storage response." };
  }

  return { ok: true, uploadUrl: `${supabaseUrl}/storage/v1${data.url}` };
}

export async function createTusUploadSession(params: {
  storagePath: string;
  fileSize: number;
  mimeType: string;
}): Promise<{ ok: true; uploadId: string } | { ok: false; message: string }> {
  const { supabaseUrl, supabaseSecretKey } = getServerClipboardEnv();
  const b64 = (value: string) => Buffer.from(value, "utf8").toString("base64");

  const response = await fetch(`${supabaseUrl}/storage/v1/upload/resumable`, {
    method: "POST",
    headers: {
      apikey: supabaseSecretKey,
      Authorization: `Bearer ${supabaseSecretKey}`,
      "Tus-Resumable": "1.0.0",
      "Upload-Length": String(params.fileSize),
      "Upload-Metadata": `bucketName ${b64(CLIPBOARD_BUCKET_NAME)},objectName ${b64(params.storagePath)},contentType ${b64(params.mimeType)}`,
    },
    cache: "no-store",
  });

  if (!response.ok) {
    return { ok: false, message: `Failed to initialize resumable upload (${response.status}).` };
  }

  const location = response.headers.get("location");
  const uploadId = location?.split("/upload/resumable/")[1]?.trim();
  if (!uploadId) {
    return { ok: false, message: "Resumable upload ID missing from storage response." };
  }

  return { ok: true, uploadId };
}

export async function createSignedStorageUrl(params: {
  storagePath: string;
  expiresInSeconds: number;
  downloadFilename?: string;
}): Promise<{ ok: true; signedUrl: string } | { ok: false; message: string }> {
  const { supabaseUrl } = getServerClipboardEnv();
  const response = await fetch(
    `${supabaseUrl}/storage/v1/object/sign/${CLIPBOARD_BUCKET_NAME}/${params.storagePath}`,
    {
      method: "POST",
      headers: buildSupabaseHeaders(),
      body: JSON.stringify({
        expiresIn: Math.max(10, params.expiresInSeconds),
      }),
      cache: "no-store",
    }
  );

  if (!response.ok) {
    return { ok: false, message: `Failed to sign download URL (${response.status}).` };
  }

  const data = (await response.json()) as { signedURL?: string };
  if (!data.signedURL) {
    return { ok: false, message: "Signed download URL missing from storage response." };
  }

  const fullUrl = new URL(`${supabaseUrl}/storage/v1${data.signedURL}`);
  if (params.downloadFilename) {
    fullUrl.searchParams.set("download", params.downloadFilename);
  }
  return { ok: true, signedUrl: fullUrl.toString() };
}

export async function verifyStoredObjectSize(
  storagePath: string
): Promise<{ ok: true; sizeBytes: number } | { ok: false }> {
  const { supabaseUrl, supabaseSecretKey } = getServerClipboardEnv();
  try {
    const response = await fetch(
      `${supabaseUrl}/storage/v1/object/${CLIPBOARD_BUCKET_NAME}/${storagePath}`,
      {
        method: "HEAD",
        headers: {
          apikey: supabaseSecretKey,
          Authorization: `Bearer ${supabaseSecretKey}`,
        },
        cache: "no-store",
      }
    );
    if (!response.ok) return { ok: false };
    const contentLength = Number(response.headers.get("content-length") ?? 0);
    if (
      !Number.isFinite(contentLength) ||
      contentLength <= 0 ||
      contentLength > MAX_CLIPBOARD_FILE_BYTES
    ) {
      return { ok: false };
    }
    return { ok: true, sizeBytes: contentLength };
  } catch {
    return { ok: false };
  }
}

export async function deleteStorageObject(storagePath: string): Promise<boolean> {
  const { supabaseUrl, supabaseSecretKey } = getServerClipboardEnv();
  try {
    const response = await fetch(
      `${supabaseUrl}/storage/v1/object/${CLIPBOARD_BUCKET_NAME}/${storagePath}`,
      {
        method: "DELETE",
        headers: {
          apikey: supabaseSecretKey,
          Authorization: `Bearer ${supabaseSecretKey}`,
        },
        cache: "no-store",
      }
    );
    return response.ok || response.status === 404;
  } catch {
    return false;
  }
}

export async function uploadJsonToStorage(
  storagePath: string,
  payload: unknown
): Promise<{ ok: true; sizeBytes: number } | { ok: false; message: string }> {
  const { supabaseUrl, supabaseSecretKey } = getServerClipboardEnv();
  const body = JSON.stringify(payload);
  const sizeBytes = Buffer.byteLength(body, "utf8");

  try {
    const response = await fetch(
      `${supabaseUrl}/storage/v1/object/${CLIPBOARD_BUCKET_NAME}/${storagePath}`,
      {
        method: "POST",
        headers: {
          apikey: supabaseSecretKey,
          Authorization: `Bearer ${supabaseSecretKey}`,
          "Content-Type": "application/json",
          "x-upsert": "true",
        },
        body,
        cache: "no-store",
      }
    );
    if (!response.ok) {
      return {
        ok: false,
        message: `Failed to store bundle manifest (${response.status}).`,
      };
    }
    return { ok: true, sizeBytes };
  } catch {
    return { ok: false, message: "Network error storing bundle manifest." };
  }
}

export async function downloadJsonFromStorage<T>(
  storagePath: string
): Promise<{ ok: true; data: T } | { ok: false; message: string }> {
  const { supabaseUrl, supabaseSecretKey } = getServerClipboardEnv();
  try {
    const response = await fetch(
      `${supabaseUrl}/storage/v1/object/${CLIPBOARD_BUCKET_NAME}/${storagePath}`,
      {
        method: "GET",
        headers: {
          apikey: supabaseSecretKey,
          Authorization: `Bearer ${supabaseSecretKey}`,
        },
        cache: "no-store",
      }
    );
    if (!response.ok) {
      return {
        ok: false,
        message: `Failed to read bundle manifest (${response.status}).`,
      };
    }
    const data = (await response.json()) as T;
    return { ok: true, data };
  } catch {
    return { ok: false, message: "Network error reading bundle manifest." };
  }
}
