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

test("dot-module QR matrix with circular dots remains decodable by jsQR", () => {
  const payload = buildRetrievalUrl("https://sode-clipboard.vercel.app", "814209");
  const qr = QRCode.create(payload, { errorCorrectionLevel: "M" });
  const modules = qr.modules;
  const scale = 10;
  const margin = 3;
  const dim = (modules.size + margin * 2) * scale;
  const rgba = new Uint8ClampedArray(dim * dim * 4);

  // Fill white background
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = 255;
    rgba[i + 1] = 255;
    rgba[i + 2] = 255;
    rgba[i + 3] = 255;
  }

  // Draw circular dot modules + solid finder blocks
  for (let row = 0; row < modules.size; row += 1) {
    for (let col = 0; col < modules.size; col += 1) {
      if (!modules.get(row, col)) continue;
      const cx = (margin + col + 0.5) * scale;
      const cy = (margin + row + 0.5) * scale;
      const r = scale * 0.5;
      const isFinder =
        (row < 7 && col < 7) ||
        (row < 7 && col >= modules.size - 7) ||
        (row >= modules.size - 7 && col < 7);

      for (let py = Math.floor((margin + row) * scale); py < (margin + row + 1) * scale; py += 1) {
        for (let px = Math.floor((margin + col) * scale); px < (margin + col + 1) * scale; px += 1) {
          if (isFinder || Math.hypot(px + 0.5 - cx, py + 0.5 - cy) <= r) {
            const idx = (py * dim + px) * 4;
            rgba[idx] = 11;
            rgba[idx + 1] = 22;
            rgba[idx + 2] = 44;
          }
        }
      }
    }
  }

  const decoded = jsQR(rgba, dim, dim);
  assert.ok(decoded?.data);
  assert.equal(extractCodeFromQrPayload(decoded.data), "814209");
});
