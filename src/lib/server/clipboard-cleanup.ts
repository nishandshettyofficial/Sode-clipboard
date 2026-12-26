import {
  isBundleManifestRow,
  isProtectedEnvelopeRow,
  type BundleManifest,
  type ProtectedEnvelope,
} from "./clipboard-security.ts";
import type { ClipboardItemRow } from "./supabase-rest.ts";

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
  fetchManifest?: (
    storagePath: string
  ) => Promise<{ ok: true; data: BundleManifest } | { ok: false; message: string }>;
  fetchEnvelope?: (
    storagePath: string
  ) => Promise<{ ok: true; data: ProtectedEnvelope } | { ok: false; message: string }>;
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
  let fetchManifest = deps.fetchManifest;
  let fetchEnvelope = deps.fetchEnvelope;
  let deleteFile = deps.deleteFile;
  let deleteRecord = deps.deleteRecord;

  if (!fetchExpired || !fetchManifest || !fetchEnvelope || !deleteFile || !deleteRecord) {
    const rest = await import("./supabase-rest.ts");
    fetchExpired = fetchExpired ?? rest.fetchExpiredClipboardItems;
    fetchManifest =
      fetchManifest ??
      ((storagePath: string) =>
        rest.downloadJsonFromStorage<BundleManifest>(storagePath));
    fetchEnvelope =
      fetchEnvelope ??
      ((storagePath: string) =>
        rest.downloadJsonFromStorage<ProtectedEnvelope>(storagePath));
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
      if (isProtectedEnvelopeRow(row)) {
        const envelopeResult = await fetchEnvelope(row.storage_path);
        if (envelopeResult.ok && envelopeResult.data.payload) {
          const payload = envelopeResult.data.payload;
          if (payload.kind === "file" && payload.storagePath) {
            const deleted = await deleteFile(payload.storagePath);
            if (!deleted) {
              failed += 1;
              continue;
            }
          } else if (payload.kind === "bundle" && Array.isArray(payload.manifest?.items)) {
            let childFailed = false;
            for (const item of payload.manifest.items) {
              if (item.storagePath) {
                const deleted = await deleteFile(item.storagePath);
                if (!deleted) {
                  childFailed = true;
                  break;
                }
              }
            }
            if (childFailed) {
              failed += 1;
              continue;
            }
          }
        }
      } else if (isBundleManifestRow(row)) {
        const manifestResult = await fetchManifest(row.storage_path);
        if (manifestResult.ok && Array.isArray(manifestResult.data.items)) {
          let childFailed = false;
          for (const item of manifestResult.data.items) {
            if (item.storagePath) {
              const deleted = await deleteFile(item.storagePath);
              if (!deleted) {
                childFailed = true;
                break;
              }
            }
          }
          if (childFailed) {
            failed += 1;
            continue;
          }
        }
      }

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
