import assert from "node:assert/strict";
import test from "node:test";
import jsQR from "jsqr";
import QRCode from "qrcode";
import {
  buildRetrievalUrl,
  extractCodeFromQrPayload,
} from "../src/lib/qr.ts";

test("buildRetrievalUrl encodes only origin and 6-digit code without exposing content", () => {
  const url = buildRetrievalUrl("https://sode-clipboard.vercel.app/", "482915");
  assert.equal(url, "https://sode-clipboard.vercel.app/?code=482915");
  assert.throws(() => buildRetrievalUrl("https://sode-clipboard.vercel.app", "12345"));
  assert.throws(() => buildRetrievalUrl("https://sode-clipboard.vercel.app", "abcdef"));
});

test("extractCodeFromQrPayload parses URLs, query strings, and raw 6-digit codes", () => {
  assert.equal(
    extractCodeFromQrPayload("https://sode-clipboard.vercel.app/?code=482915"),
    "482915"
  );
  assert.equal(extractCodeFromQrPayload("?code=009911"), "009911");
  assert.equal(extractCodeFromQrPayload("  746825  "), "746825");

  assert.equal(extractCodeFromQrPayload(""), null);
  assert.equal(extractCodeFromQrPayload("hello world"), null);
  assert.equal(extractCodeFromQrPayload("12345"), null);
  assert.equal(extractCodeFromQrPayload("1234567"), null);
  assert.equal(extractCodeFromQrPayload("https://example.com/?code=12ab56"), null);
});

test("QR encode and jsQR decode round-trip extracts the exact 6-digit code", () => {
  const payload = buildRetrievalUrl("https://sode-clipboard.vercel.app", "592041");
  const qr = QRCode.create(payload, { errorCorrectionLevel: "M" });
  const modules = qr.modules;
  const scale = 4;
  const margin = 4;
  const dim = (modules.size + margin * 2) * scale;
  const rgba = new Uint8ClampedArray(dim * dim * 4);

  for (let y = 0; y < dim; y += 1) {
    for (let x = 0; x < dim; x += 1) {
      const mx = Math.floor(x / scale) - margin;
      const my = Math.floor(y / scale) - margin;
      const isDark =
        mx >= 0 &&
        my >= 0 &&
        mx < modules.size &&
        my < modules.size &&
        Boolean(modules.get(my, mx));
      const val = isDark ? 11 : 255;
      const idx = (y * dim + x) * 4;
      rgba[idx] = val;
      rgba[idx + 1] = val;
      rgba[idx + 2] = val;
      rgba[idx + 3] = 255;
    }
  }

  const decoded = jsQR(rgba, dim, dim);
  assert.ok(decoded?.data);
  assert.equal(decoded.data, payload);
  assert.equal(extractCodeFromQrPayload(decoded.data), "592041");
});
