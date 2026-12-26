import assert from "node:assert/strict";
import test from "node:test";
import { cleanupExpiredClipboardItems } from "../src/lib/server/clipboard-cleanup.ts";
import {
  CLIPBOARD_EXTENDED_TTL_SECONDS,
  CLIPBOARD_TTL_SECONDS,
  PROTECTED_ENVELOPE_FILENAME,
  PROTECTED_ENVELOPE_MIME,
  computeCodeDigest,
  computeCustomCodeDigest,
  hashClipboardPassword,
  isProtectedEnvelopeRow,
  verifyClipboardPassword,
} from "../src/lib/server/clipboard-security.ts";

test("computeCustomCodeDigest namespaces custom passwords away from 6-digit codes", () => {
  const secret = "0123456789abcdef0123456789abcdef";
  const sixDigitDigest = computeCodeDigest("123456", secret);
  const customDigest = computeCustomCodeDigest("123456", secret);

  assert.match(customDigest, /^[0-9a-f]{64}$/);
  assert.notEqual(customDigest, sixDigitDigest);
  assert.equal(computeCustomCodeDigest("my-team-pass", secret), computeCustomCodeDigest("my-team-pass", secret));
  assert.throws(() => computeCustomCodeDigest("abc", secret));
});

test("extended expiry is 7 hours while default remains 1,000 seconds", () => {
  assert.equal(CLIPBOARD_TTL_SECONDS, 1000);
  assert.equal(CLIPBOARD_EXTENDED_TTL_SECONDS, 7 * 60 * 60);
});

test("hashClipboardPassword uses random salt and verifies in constant time", () => {
  const hashA = hashClipboardPassword("my-secret-pass");
  const hashB = hashClipboardPassword("my-secret-pass");

  assert.match(hashA, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
  assert.notEqual(hashA, hashB);
  assert.equal(verifyClipboardPassword("my-secret-pass", hashA), true);
  assert.equal(verifyClipboardPassword("wrong-pass", hashA), false);
  assert.equal(verifyClipboardPassword("", hashA), false);
  assert.equal(verifyClipboardPassword("my-secret-pass", "invalid-hash"), false);
});

test("cleanupExpiredClipboardItems deletes child files inside protected envelopes first", async () => {
  const deletedFiles: string[] = [];
  const deletedRows: string[] = [];

  const fileEnvelopeRow = {
    id: "env-file-1",
    code_digest: "b".repeat(64),
    content_type: "file" as const,
    text_content: null,
    storage_path: "file/2026-12-26/env-file.json",
    original_filename: PROTECTED_ENVELOPE_FILENAME,
    mime_type: PROTECTED_ENVELOPE_MIME,
    file_size_bytes: 200,
    created_at: "2026-12-26T00:00:00.000Z",
    expires_at: "2026-12-26T07:00:00.000Z",
  };

  assert.equal(isProtectedEnvelopeRow(fileEnvelopeRow), true);
  assert.equal(
    isProtectedEnvelopeRow({ original_filename: "report.pdf", mime_type: "application/pdf" }),
    false
  );

  const summary = await cleanupExpiredClipboardItems({
    nowMs: new Date("2026-12-26T08:00:00.000Z").getTime(),
    fetchExpired: async () => ({ ok: true, rows: [fileEnvelopeRow] }),
    fetchEnvelope: async () => ({
      ok: true,
      data: {
        version: 1,
        passwordHash: hashClipboardPassword("1234"),
        payload: {
          kind: "file",
          contentType: "file",
          storagePath: "file/2026-12-26/secret.pdf",
          fileName: "secret.pdf",
          fileSize: 1024,
          mimeType: "application/pdf",
        },
      },
    }),
    deleteFile: async (path) => {
      deletedFiles.push(path);
      return true;
    },
    deleteRecord: async (id) => {
      deletedRows.push(id);
      return true;
    },
  });

  assert.equal(summary.ok, true);
  assert.equal(summary.cleaned, 1);
  assert.deepEqual(deletedFiles, [
    "file/2026-12-26/secret.pdf",
    "file/2026-12-26/env-file.json",
  ]);
  assert.deepEqual(deletedRows, ["env-file-1"]);
});
