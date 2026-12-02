import assert from "node:assert/strict";
import test from "node:test";
import {
  cleanupExpiredClipboardItems,
  isClipboardItemExpired,
} from "../src/lib/server/clipboard-cleanup.ts";
import type { ClipboardItemRow } from "../src/lib/server/supabase-rest.ts";

function makeRow(overrides: Partial<ClipboardItemRow> = {}): ClipboardItemRow {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    code_digest: "a".repeat(64),
    content_type: "file",
    text_content: null,
    storage_path: "file/2026-12-02/sample.pdf",
    original_filename: "sample.pdf",
    mime_type: "application/pdf",
    file_size_bytes: 1024,
    created_at: "2026-12-02T10:00:00.000Z",
    expires_at: "2026-12-02T10:16:40.000Z",
    ...overrides,
  };
}

test("isClipboardItemExpired treats future items as active and past/equal/invalid as expired", () => {
  const nowMs = new Date("2026-12-02T10:16:40.000Z").getTime();

  assert.equal(isClipboardItemExpired("2026-12-02T10:16:41.000Z", nowMs), false);
  assert.equal(isClipboardItemExpired("2026-12-02T10:16:40.000Z", nowMs), true);
  assert.equal(isClipboardItemExpired("2026-12-02T10:16:39.000Z", nowMs), true);
  assert.equal(isClipboardItemExpired("not-a-date", nowMs), true);
});

test("cleanupExpiredClipboardItems never deletes active content", async () => {
  const nowMs = new Date("2026-12-02T10:10:00.000Z").getTime();
  const activeRow = makeRow({
    id: "active-1",
    expires_at: "2026-12-02T10:20:00.000Z",
  });

  const calls: string[] = [];
  const summary = await cleanupExpiredClipboardItems({
    nowMs,
    fetchExpired: async () => ({ ok: true, rows: [activeRow] }),
    deleteFile: async (path) => {
      calls.push(`storage:${path}`);
      return true;
    },
    deleteRecord: async (id) => {
      calls.push(`db:${id}`);
      return true;
    },
  });

  assert.equal(summary.ok, true);
  assert.equal(summary.checked, 1);
  assert.equal(summary.cleaned, 0);
  assert.equal(summary.skippedActive, 1);
  assert.deepEqual(calls, []);
});

test("cleanupExpiredClipboardItems deletes storage file before database record", async () => {
  const nowMs = new Date("2026-12-02T10:20:00.000Z").getTime();
  const expiredFile = makeRow({
    id: "expired-file-1",
    storage_path: "file/2026-12-02/doc.pdf",
    expires_at: "2026-12-02T10:16:40.000Z",
  });

  const calls: string[] = [];
  const summary = await cleanupExpiredClipboardItems({
    nowMs,
    fetchExpired: async () => ({ ok: true, rows: [expiredFile] }),
    deleteFile: async (path) => {
      calls.push(`storage:${path}`);
      return true;
    },
    deleteRecord: async (id) => {
      calls.push(`db:${id}`);
      return true;
    },
  });

  assert.equal(summary.ok, true);
  assert.equal(summary.cleaned, 1);
  assert.equal(summary.failed, 0);
  assert.deepEqual(calls, [
    "storage:file/2026-12-02/doc.pdf",
    "db:expired-file-1",
  ]);
});

test("cleanupExpiredClipboardItems keeps DB record when storage deletion fails and retries cleanly", async () => {
  const nowMs = new Date("2026-12-02T10:20:00.000Z").getTime();
  const expiredFile = makeRow({
    id: "retry-file-1",
    storage_path: "image/2026-12-02/pic.png",
    content_type: "image",
    expires_at: "2026-12-02T10:16:40.000Z",
  });

  let storageFail = true;
  const dbDeletions: string[] = [];

  const firstRun = await cleanupExpiredClipboardItems({
    nowMs,
    fetchExpired: async () => ({ ok: true, rows: [expiredFile] }),
    deleteFile: async () => !storageFail,
    deleteRecord: async (id) => {
      dbDeletions.push(id);
      return true;
    },
  });

  assert.equal(firstRun.ok, false);
  assert.equal(firstRun.cleaned, 0);
  assert.equal(firstRun.failed, 1);
  assert.deepEqual(dbDeletions, []);

  // Retry succeeds when Storage API recovers
  storageFail = false;
  const secondRun = await cleanupExpiredClipboardItems({
    nowMs,
    fetchExpired: async () => ({ ok: true, rows: [expiredFile] }),
    deleteFile: async () => !storageFail,
    deleteRecord: async (id) => {
      dbDeletions.push(id);
      return true;
    },
  });

  assert.equal(secondRun.ok, true);
  assert.equal(secondRun.cleaned, 1);
  assert.equal(secondRun.failed, 0);
  assert.deepEqual(dbDeletions, ["retry-file-1"]);
});

test("cleanupExpiredClipboardItems deletes expired text records without touching storage", async () => {
  const nowMs = new Date("2026-12-02T10:20:00.000Z").getTime();
  const expiredText = makeRow({
    id: "expired-text-1",
    content_type: "text",
    text_content: "hello",
    storage_path: null,
    original_filename: null,
    mime_type: null,
    file_size_bytes: null,
    expires_at: "2026-12-02T10:16:40.000Z",
  });

  let storageCalls = 0;
  let dbCalls = 0;

  const summary = await cleanupExpiredClipboardItems({
    nowMs,
    fetchExpired: async () => ({ ok: true, rows: [expiredText] }),
    deleteFile: async () => {
      storageCalls += 1;
      return true;
    },
    deleteRecord: async () => {
      dbCalls += 1;
      return true;
    },
  });

  assert.equal(summary.ok, true);
  assert.equal(summary.cleaned, 1);
  assert.equal(storageCalls, 0);
  assert.equal(dbCalls, 1);
});
