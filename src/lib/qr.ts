const SIX_DIGITS = /^\d{6}$/;

/**
 * Builds the public retrieval URL containing only the origin and 6-digit code.
 * Never embeds clipboard text, filenames, or file contents in the QR payload.
 */
export function buildRetrievalUrl(origin: string, code: string): string {
  const normalizedCode = code.trim();
  if (!SIX_DIGITS.test(normalizedCode)) {
    throw new Error("Retrieval code must be exactly 6 digits.");
  }
  const cleanOrigin = origin.replace(/\/+$/, "");
  return `${cleanOrigin}/?code=${normalizedCode}`;
}

/**
 * Extracts a 6-digit retrieval code from a scanned QR payload or URL query string.
 */
export function extractCodeFromQrPayload(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (SIX_DIGITS.test(trimmed)) {
    return trimmed;
  }

  if (trimmed.startsWith("?")) {
    const params = new URLSearchParams(trimmed);
    const paramCode = params.get("code")?.trim() ?? "";
    return SIX_DIGITS.test(paramCode) ? paramCode : null;
  }

  try {
    const url = new URL(trimmed);
    const paramCode = url.searchParams.get("code")?.trim() ?? "";
    return SIX_DIGITS.test(paramCode) ? paramCode : null;
  } catch {
    return null;
  }
}
