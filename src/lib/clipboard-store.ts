import {
  CLIPBOARD_TTL_SECONDS,
  type ClipboardEntry,
} from "@/types/clipboard";

const STORAGE_KEY = "clipbridge_entries_v1";

function readStore(): Record<string, ClipboardEntry> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const now = Date.now();
    const cleaned: Record<string, ClipboardEntry> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (
        value &&
        typeof value === "object" &&
        "expiresAt" in value &&
        typeof value.expiresAt === "number" &&
        value.expiresAt > now
      ) {
        cleaned[key] = value as ClipboardEntry;
      }
    }
    return cleaned;
  } catch {
    return {};
  }
}

function writeStore(entries: Record<string, ClipboardEntry>): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage quota errors in local preview mode.
  }
}

export function generateSixDigitCode(existing: Record<string, ClipboardEntry>): string {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    if (!existing[code]) return code;
  }
  return String(Math.floor(100000 + Math.random() * 900000));
}

export function saveClipboardEntry(
  payload: Omit<ClipboardEntry, "code" | "createdAt" | "expiresAt">
): ClipboardEntry {
  const store = readStore();
  const code = generateSixDigitCode(store);
  const createdAt = Date.now();
  const entry: ClipboardEntry = {
    ...payload,
    code,
    createdAt,
    expiresAt: createdAt + CLIPBOARD_TTL_SECONDS * 1000,
  };
  store[code] = entry;
  writeStore(store);
  return entry;
}

export function getClipboardEntry(
  code: string
): { status: "found"; entry: ClipboardEntry } | { status: "not_found" } | { status: "expired" } {
  const normalized = code.trim();
  if (!/^\d{6}$/.test(normalized)) {
    return { status: "not_found" };
  }
  if (typeof window === "undefined") {
    return { status: "not_found" };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { status: "not_found" };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return { status: "not_found" };
    const match = Object.entries(parsed).find(([key]) => key === normalized);
    const candidate = match?.[1];
    if (!candidate || typeof candidate !== "object") {
      return { status: "not_found" };
    }
    const entry = candidate as ClipboardEntry;
    if (entry.expiresAt <= Date.now()) {
      const store = readStore();
      writeStore(store);
      return { status: "expired" };
    }
    return { status: "found", entry };
  } catch {
    return { status: "not_found" };
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

export function formatCountdown(expiresAt: number, now: number): string {
  const remaining =
    now === 0
      ? CLIPBOARD_TTL_SECONDS
      : Math.max(0, Math.ceil((expiresAt - now) / 1000));
  if (remaining >= 3600) {
    const hours = Math.floor(remaining / 3600);
    const mins = Math.floor((remaining % 3600) / 60);
    const secs = remaining % 60;
    return `${hours}h ${String(mins).padStart(2, "0")}m ${String(secs).padStart(2, "0")}s`;
  }
  const mins = Math.floor(remaining / 60);
  const secs = remaining % 60;
  return `${remaining}s (${mins}:${String(secs).padStart(2, "0")})`;
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Could not read file."));
      }
    };
    reader.onerror = () => reject(new Error("Could not read file."));
    reader.readAsDataURL(file);
  });
}
