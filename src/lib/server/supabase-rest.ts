import { getServerClipboardEnv } from "@/lib/server/clipboard-security";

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

export async function deleteExpiredClipboardItem(id: string): Promise<void> {
  const { supabaseUrl } = getServerClipboardEnv();
  const url = new URL(`${supabaseUrl}/rest/v1/clipboard_items`);
  url.searchParams.set("id", `eq.${id}`);

  await fetch(url.toString(), {
    method: "DELETE",
    headers: buildSupabaseHeaders(),
    cache: "no-store",
  }).catch(() => undefined);
}
