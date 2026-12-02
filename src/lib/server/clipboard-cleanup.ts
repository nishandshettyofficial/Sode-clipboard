import type { ClipboardItemRow } from "@/lib/server/supabase-rest";

export function isClipboardItemExpired(
  expiresAtIso: string,
  nowMs = Date.now()
): boolean {
  const expiresAtMs = new Date(expiresAtIso).getTime();
  return Number.isNaN(expiresAtMs) || expiresAtMs <= nowMs;
}

export interface CleanupDependencies {
  nowMs?: number;
  batchSize?: number;
  fetchExpired?: (
    nowIso: string,
    limit: number
  ) => Promise<{ ok: true; rows: ClipboardItemRow[] } | { ok: false; message: string }>;
  deleteFile?: (storagePath: string) => Promise<boolean>;
  deleteRecord?: (id: string, nowIso: string) => Promise<boolean>;
}

export interface CleanupSummary {
  ok: boolean;
  checked: number;
  cleaned: number;
  failed: number;
  skippedActive: number;
  error?: string;
}

/**
 * Cleans up expired clipboard items safely:
 * 1. Never deletes active items (expires_at > now).
 * 2. Deletes uploaded files via Supabase Storage API before deleting the DB row.
 * 3. Leaves the DB row intact if file deletion fails so it can be retried.
 */
export async function cleanupExpiredClipboardItems(
  deps: CleanupDependencies = {}
): Promise<CleanupSummary> {
  const nowMs = deps.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const batchSize = deps.batchSize ?? 100;

  let fetchExpired = deps.fetchExpired;
  let deleteFile = deps.deleteFile;
  let deleteRecord = deps.deleteRecord;

  if (!fetchExpired || !deleteFile || !deleteRecord) {
    const rest = await import("@/lib/server/supabase-rest");
    fetchExpired = fetchExpired ?? rest.fetchExpiredClipboardItems;
    deleteFile = deleteFile ?? rest.deleteStorageObject;
    deleteRecord = deleteRecord ?? rest.deleteExpiredClipboardItem;
  }

  const lookup = await fetchExpired(nowIso, batchSize);
  if (!lookup.ok) {
    return {
      ok: false,
      checked: 0,
      cleaned: 0,
      failed: 0,
      skippedActive: 0,
      error: lookup.message,
    };
  }

  let cleaned = 0;
  let failed = 0;
  let skippedActive = 0;

  for (const row of lookup.rows) {
    if (!isClipboardItemExpired(row.expires_at, nowMs)) {
      skippedActive += 1;
      continue;
    }

    if (row.content_type !== "text" && row.storage_path) {
      const storageDeleted = await deleteFile(row.storage_path);
      if (!storageDeleted) {
        failed += 1;
        continue;
      }
    }

    const rowDeleted = await deleteRecord(row.id, nowIso);
    if (!rowDeleted) {
      failed += 1;
      continue;
    }

    cleaned += 1;
  }

  return {
    ok: failed === 0,
    checked: lookup.rows.length,
    cleaned,
    failed,
    skippedActive,
  };
}
