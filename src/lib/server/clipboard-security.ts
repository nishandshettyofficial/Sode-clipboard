import {
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";

export const MAX_CLIPBOARD_FILE_BYTES = 50 * 1024 * 1024; // 50 MB
export const MAX_CLIPBOARD_TEXT_CHARS = 50_000;
export const MAX_BUNDLE_FILES = 100;
export const MAX_BUNDLE_TOTAL_BYTES = 250 * 1024 * 1024; // 250 MB
export const BUNDLE_MANIFEST_FILENAME = "__sode_bundle__.json";
export const BUNDLE_MANIFEST_MIME = "application/vnd.sode-bundle+json";
export const PROTECTED_ENVELOPE_FILENAME = "__sode_protected__.json";
export const PROTECTED_ENVELOPE_MIME = "application/vnd.sode-protected+json";
export const MIN_CLIPBOARD_PASSWORD_LEN = 4;
export const MAX_CLIPBOARD_PASSWORD_LEN = 128;
export const CLIPBOARD_TTL_SECONDS = 1000;
export const CLIPBOARD_EXTENDED_TTL_SECONDS = 7 * 60 * 60; // 7 hours (25,200s)
export const CLIPBOARD_BUCKET_NAME = "clipboard-files";

export const NO_STORE_SECURITY_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
  Pragma: "no-cache",
  "X-Content-Type-Options": "nosniff",
};

const STORAGE_PATH_REGEX =
  /^(image|file)\/\d{4}-\d{2}-\d{2}\/[0-9a-f-]{36}(\.[a-z0-9]{1,10})?$/;

export function isValidStoragePath(storagePath: string): boolean {
  if (!storagePath || storagePath.includes("..") || storagePath.includes("\\")) {
    return false;
  }
  return STORAGE_PATH_REGEX.test(storagePath);
}

const SAFE_INLINE_IMAGE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
]);

const SAFE_INLINE_PREVIEW_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "video/mp4",
  "video/webm",
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/ogg",
  "audio/mp4",
  "audio/webm",
  "application/pdf",
]);

export function normalizeMimeType(rawMime: string | undefined): string {
  const base = (rawMime ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (!base || !/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(base)) {
    return "application/octet-stream";
  }
  return base;
}

export function isSafeInlineImageMime(mimeType: string): boolean {
  return SAFE_INLINE_IMAGE_MIMES.has(normalizeMimeType(mimeType));
}

export function isSafeInlinePreviewMime(mimeType: string): boolean {
  return SAFE_INLINE_PREVIEW_MIMES.has(normalizeMimeType(mimeType));
}

export interface ServerClipboardEnv {
  supabaseUrl: string;
  supabaseSecretKey: string;
  clipboardCodeSecret: string;
}

/**
 * Reads server-only environment variables for Supabase and HMAC hashing.
 * Throws if invoked in a browser context or if any required variable is missing.
 */
export function getServerClipboardEnv(): ServerClipboardEnv {
  if (typeof window !== "undefined") {
    throw new Error("getServerClipboardEnv must only run on the server.");
  }

  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY?.trim();
  const clipboardCodeSecret = process.env.CLIPBOARD_CODE_SECRET?.trim();

  if (!supabaseUrl || !supabaseSecretKey || !clipboardCodeSecret) {
    throw new Error(
      "Missing required server environment variables: SUPABASE_URL, SUPABASE_SECRET_KEY, CLIPBOARD_CODE_SECRET."
    );
  }

  return {
    supabaseUrl,
    supabaseSecretKey,
    clipboardCodeSecret,
  };
}

/**
 * Generates a cryptographically random 6-digit numeric retrieval code (100000–999999).
 */
export function generateSecureSixDigitCode(): string {
  return String(randomInt(100_000, 1_000_000));
}

/**
 * Computes a keyed HMAC-SHA256 64-character lowercase hex digest for a 6-digit retrieval code.
 * Never stores or compares retrieval codes in plain text or via unkeyed hashes.
 */
export function computeCodeDigest(code: string, secret: string): string {
  const normalized = code.trim();
  if (!/^\d{6}$/.test(normalized)) {
    throw new Error("Retrieval code must be exactly 6 numeric digits.");
  }
  if (!secret || secret.length < 16) {
    throw new Error("CLIPBOARD_CODE_SECRET must be a strong server-side secret.");
  }

  return createHmac("sha256", secret).update(normalized, "utf8").digest("hex");
}

/**
 * Computes a namespaced keyed HMAC-SHA256 digest for a 7-hour custom password ID.
 * Prefixing with "custom:" guarantees zero collision with standard 6-digit codes.
 */
export function computeCustomCodeDigest(password: string, secret: string): string {
  if (
    password.length < MIN_CLIPBOARD_PASSWORD_LEN ||
    password.length > MAX_CLIPBOARD_PASSWORD_LEN
  ) {
    throw new Error(
      `Custom password must be between ${MIN_CLIPBOARD_PASSWORD_LEN} and ${MAX_CLIPBOARD_PASSWORD_LEN} characters.`
    );
  }
  if (!secret || secret.length < 16) {
    throw new Error("CLIPBOARD_CODE_SECRET must be a strong server-side secret.");
  }

  return createHmac("sha256", secret).update(`custom:${password}`, "utf8").digest("hex");
}

/**
 * Sanitizes a user-supplied filename for display/download metadata without trusting path segments.
 */
export function sanitizeOriginalFilename(rawName: string): string {
  const withoutNulls = rawName.replace(/\0/g, "").replace(/[\x00-\x1f\x7f]/g, "");
  const base = withoutNulls.split(/[/\\]/).pop() ?? "file";
  const noTraversal = base.replace(/\.\.+/g, ".").replace(/^\.+/, "");
  const cleaned = noTraversal.replace(/[^\w.\-() ]+/g, "_").trim();
  return cleaned.slice(0, 180) || "file";
}

/**
 * Sniffs common image magic bytes so client-provided MIME types and extensions are not trusted blindly.
 */
export function detectImageMimeFromBytes(
  bytes: Uint8Array
): "image/png" | "image/jpeg" | "image/gif" | "image/webp" | null {
  if (bytes.length >= 8) {
    const isPng =
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a;
    if (isPng) return "image/png";
  }

  if (bytes.length >= 3) {
    const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    if (isJpeg) return "image/jpeg";
  }

  if (bytes.length >= 6) {
    const header = String.fromCharCode(...bytes.slice(0, 6));
    if (header === "GIF87a" || header === "GIF89a") {
      return "image/gif";
    }
  }

  if (bytes.length >= 12) {
    const riff = String.fromCharCode(...bytes.slice(0, 4));
    const webp = String.fromCharCode(...bytes.slice(8, 12));
    if (riff === "RIFF" && webp === "WEBP") {
      return "image/webp";
    }
  }

  return null;
}

/**
 * Generates an unpredictable private storage path inside the clipboard-files bucket.
 */
export function generateUnpredictableStoragePath(
  contentType: "image" | "file",
  extension?: string
): string {
  const datePrefix = new Date().toISOString().slice(0, 10);
  const safeExt =
    extension && /^[a-z0-9]{1,10}$/i.test(extension)
      ? `.${extension.toLowerCase()}`
      : "";
  return `${contentType}/${datePrefix}/${randomUUID()}${safeExt}`;
}

export interface BundleManifestItem {
  id: string;
  relativePath: string;
  fileName: string;
  storagePath: string;
  fileSize: number;
  mimeType: string;
}

export interface BundleManifest {
  version: 1;
  totalFiles: number;
  totalSize: number;
  items: BundleManifestItem[];
}

export function isBundleManifestRow(row: {
  original_filename?: string | null;
  mime_type?: string | null;
}): boolean {
  return (
    row.original_filename === BUNDLE_MANIFEST_FILENAME &&
    row.mime_type === BUNDLE_MANIFEST_MIME
  );
}

/**
 * Sanitizes a user-supplied relative file path (e.g. "folder/sub/file.txt")
 * to preserve folder hierarchy while eliminating traversal, null bytes, and control chars.
 */
export function sanitizeRelativePath(rawPath: string): string {
  const cleaned = rawPath
    .replace(/\0/g, "")
    .replace(/[\x00-\x1f\x7f]/g, "")
    .replace(/\\/g, "/");

  const rawSegments = cleaned.split("/");
  const safeSegments: string[] = [];

  for (const segment of rawSegments) {
    const trimmed = segment.trim();
    if (!trimmed || trimmed === "." || trimmed === "..") {
      continue;
    }
    const noDots = trimmed.replace(/\.\.+/g, ".").replace(/^\.+/, "");
    const safeSeg = noDots.replace(/[^\w.\-() ]+/g, "_").trim();
    if (safeSeg && safeSeg !== "." && safeSeg !== "..") {
      safeSegments.push(safeSeg.slice(0, 100));
    }
  }

  if (safeSegments.length === 0) {
    return "file";
  }

  const joined = safeSegments.join("/");
  return joined.slice(0, 260) || "file";
}

export type ProtectedPayload =
  | {
      kind: "text";
      text: string;
    }
  | {
      kind: "file";
      contentType: "image" | "file";
      storagePath: string;
      fileName: string;
      fileSize: number;
      mimeType: string;
    }
  | {
      kind: "bundle";
      manifest: BundleManifest;
    };

export interface ProtectedEnvelope {
  version: 1;
  passwordHash: string;
  payload: ProtectedPayload;
}

export function isProtectedEnvelopeRow(row: {
  original_filename?: string | null;
  mime_type?: string | null;
}): boolean {
  return (
    row.original_filename === PROTECTED_ENVELOPE_FILENAME &&
    row.mime_type === PROTECTED_ENVELOPE_MIME
  );
}

/**
 * Hashes a user-supplied clipboard password with scrypt + random 16-byte salt.
 */
export function hashClipboardPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 32).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

/**
 * Verifies a password against a stored scrypt hash in constant time.
 */
export function verifyClipboardPassword(
  password: string,
  storedHash: string
): boolean {
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }
  const salt = parts[1];
  const expectedHex = parts[2];
  if (!salt || !expectedHex || !/^[0-9a-f]{64}$/i.test(expectedHex)) {
    return false;
  }
  const derived = scryptSync(password, salt, 32);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) {
    return false;
  }
  return timingSafeEqual(derived, expected);
}
