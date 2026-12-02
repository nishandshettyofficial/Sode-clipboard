import assert from "node:assert/strict";
import test from "node:test";
import {
  computeCodeDigest,
  isSafeInlinePreviewMime,
  isValidStoragePath,
  sanitizeOriginalFilename,
} from "../src/lib/server/clipboard-security.ts";
import {
  enforceRetrieveRateLimit,
  type ConsumeRateLimitRpc,
} from "../src/lib/server/rate-limit.ts";

test("sanitizeOriginalFilename neutralizes path traversal, null bytes, and control chars", () => {
  assert.equal(sanitizeOriginalFilename("../../etc/passwd"), "passwd");
  assert.equal(sanitizeOriginalFilename("C:\\Windows\\system32\\cmd.exe"), "cmd.exe");
  assert.equal(sanitizeOriginalFilename("report\x00.pdf\n"), "report.pdf");
  assert.equal(sanitizeOriginalFilename("...hidden"), "hidden");
  assert.equal(sanitizeOriginalFilename("   "), "file");
});

test("isValidStoragePath rejects traversal and malformed paths", () => {
  assert.equal(
    isValidStoragePath("file/2026-12-02/11111111-1111-4111-8111-111111111111.pdf"),
    true
  );
  assert.equal(
    isValidStoragePath("image/2026-12-02/11111111-1111-4111-8111-111111111111.png"),
    true
  );
  assert.equal(isValidStoragePath("../secret/file.txt"), false);
  assert.equal(isValidStoragePath("file/2026-12-02/../etc/passwd"), false);
  assert.equal(isValidStoragePath("text/2026-12-02/11111111-1111-4111-8111-111111111111"), false);
  assert.equal(isValidStoragePath("file\\2026-12-02\\abc"), false);
});

test("computeCodeDigest enforces 6-digit codes, strong secrets, and keyed HMAC isolation", () => {
  const secretA = "a".repeat(32);
  const secretB = "b".repeat(32);

  const digestA = computeCodeDigest("123456", secretA);
  const digestB = computeCodeDigest("123456", secretB);

  assert.match(digestA, /^[0-9a-f]{64}$/);
  assert.notEqual(digestA, digestB);

  assert.throws(() => computeCodeDigest("12345", secretA));
  assert.throws(() => computeCodeDigest("abcdef", secretA));
  assert.throws(() => computeCodeDigest("123456", "short"));
});

test("isSafeInlinePreviewMime blocks SVG, HTML, JS, and XML while allowing safe media", () => {
  assert.equal(isSafeInlinePreviewMime("image/png"), true);
  assert.equal(isSafeInlinePreviewMime("image/jpeg"), true);
  assert.equal(isSafeInlinePreviewMime("application/pdf"), true);
  assert.equal(isSafeInlinePreviewMime("video/mp4"), true);

  assert.equal(isSafeInlinePreviewMime("image/svg+xml"), false);
  assert.equal(isSafeInlinePreviewMime("text/html"), false);
  assert.equal(isSafeInlinePreviewMime("application/xhtml+xml"), false);
  assert.equal(isSafeInlinePreviewMime("application/javascript"), false);
  assert.equal(isSafeInlinePreviewMime("text/xml"), false);
});

test("enforceRetrieveRateLimit hashes IPs and enforces burst + sustained brute-force limits", async () => {
  const counts = new Map<string, number>();
  const mockRpc: ConsumeRateLimitRpc = async (bucketKey, limit, windowSeconds) => {
    assert.equal(bucketKey.includes("203.0.113.9"), false);
    const next = (counts.get(bucketKey) ?? 0) + 1;
    counts.set(bucketKey, next);
    if (next > limit) {
      return { allowed: false, remaining: 0, retryAfterSeconds: windowSeconds };
    }
    return { allowed: true, remaining: limit - next, retryAfterSeconds: 0 };
  };

  const secret = "s".repeat(32);
  for (let i = 0; i < 10; i += 1) {
    const res = await enforceRetrieveRateLimit("203.0.113.9", { secret, rpc: mockRpc });
    assert.equal(res.allowed, true);
  }

  // 11th attempt within 60s must be blocked
  const blocked = await enforceRetrieveRateLimit("203.0.113.9", { secret, rpc: mockRpc });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSeconds, 60);
});
