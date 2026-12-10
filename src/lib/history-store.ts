export type HistoryItemSource = "sent" | "copied";

export type HistoryTtlOption = "session" | "900" | "3600" | "86400" | "604800";

export interface ClipboardHistoryItem {
  id: string;
  text: string;
  source: HistoryItemSource;
  createdAt: number;
  expiresAt: number | null; // null when stored in session-only mode
}

export interface HistoryStorageDeps {
  local?: Storage | null;
  session?: Storage | null;
  nowMs?: number;
}

export const HISTORY_STORAGE_KEY = "clipzo_history_v1";
export const HISTORY_TTL_KEY = "clipzo_history_ttl_v1";
export const MAX_HISTORY_ITEMS = 50;
export const MAX_HISTORY_TEXT_CHARS = 50_000;

export const HISTORY_TTL_OPTIONS: ReadonlyArray<{
  value: HistoryTtlOption;
  label: string;
}> = [
  { value: "session", label: "Session only" },
  { value: "900", label: "15 minutes" },
  { value: "3600", label: "1 hour" },
  { value: "86400", label: "24 hours" },
  { value: "604800", label: "7 days" },
];

const DEFAULT_TTL: HistoryTtlOption = "3600";

function resolveStorages(deps?: HistoryStorageDeps): {
  local: Storage | null;
  session: Storage | null;
  nowMs: number;
} {
  const hasWindow = typeof window !== "undefined";
  return {
    local: deps?.local !== undefined ? deps.local : hasWindow ? window.localStorage : null,
    session:
      deps?.session !== undefined ? deps.session : hasWindow ? window.sessionStorage : null,
    nowMs: deps?.nowMs ?? Date.now(),
  };
}

function isValidTtlOption(value: unknown): value is HistoryTtlOption {
  return (
    value === "session" ||
    value === "900" ||
    value === "3600" ||
    value === "86400" ||
    value === "604800"
  );
}

export function getHistoryTtlSetting(deps?: HistoryStorageDeps): HistoryTtlOption {
  const { local } = resolveStorages(deps);
  if (!local) return DEFAULT_TTL;
  try {
    const raw = local.getItem(HISTORY_TTL_KEY);
    return isValidTtlOption(raw) ? raw : DEFAULT_TTL;
  } catch {
    return DEFAULT_TTL;
  }
}

function getActiveStorage(
  ttl: HistoryTtlOption,
  storages: { local: Storage | null; session: Storage | null }
): Storage | null {
  return ttl === "session" ? storages.session : storages.local;
}

function isHistoryItemActive(item: unknown, nowMs: number): item is ClipboardHistoryItem {
  if (!item || typeof item !== "object") return false;
  const candidate = item as Partial<ClipboardHistoryItem>;
  if (
    typeof candidate.id !== "string" ||
    !candidate.id ||
    typeof candidate.text !== "string" ||
    candidate.text.trim().length === 0 ||
    (candidate.source !== "sent" && candidate.source !== "copied") ||
    typeof candidate.createdAt !== "number"
  ) {
    return false;
  }
  if (candidate.expiresAt === null) return true;
  return typeof candidate.expiresAt === "number" && candidate.expiresAt > nowMs;
}

function writeItems(storage: Storage | null, items: ClipboardHistoryItem[]): void {
  if (!storage) return;
  try {
    storage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore browser quota errors.
  }
}

function computeExpiresAt(ttl: HistoryTtlOption, nowMs: number): number | null {
  if (ttl === "session") return null;
  const seconds = Number(ttl);
  return nowMs + seconds * 1000;
}

export function readHistoryItems(deps?: HistoryStorageDeps): ClipboardHistoryItem[] {
  const storages = resolveStorages(deps);
  const ttl = getHistoryTtlSetting(deps);
  const activeStorage = getActiveStorage(ttl, storages);
  if (!activeStorage) return [];

  try {
    const raw = activeStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    const active = parsed
      .filter((item): item is ClipboardHistoryItem =>
        isHistoryItemActive(item, storages.nowMs)
      )
      .slice(0, MAX_HISTORY_ITEMS);

    if (active.length !== parsed.length) {
      writeItems(activeStorage, active);
    }
    return active;
  } catch {
    return [];
  }
}

export function addHistoryItem(
  params: { text: string; source: HistoryItemSource },
  deps?: HistoryStorageDeps
): ClipboardHistoryItem[] {
  const trimmed = params.text.trim();
  if (!trimmed) return readHistoryItems(deps);

  const storages = resolveStorages(deps);
  const ttl = getHistoryTtlSetting(deps);
  const activeStorage = getActiveStorage(ttl, storages);
  if (!activeStorage) return [];

  const boundedText = params.text.slice(0, MAX_HISTORY_TEXT_CHARS);
  const current = readHistoryItems(deps);
  const filtered = current.filter((item) => item.text !== boundedText);

  const nextItem: ClipboardHistoryItem = {
    id: `${storages.nowMs}-${Math.random().toString(36).slice(2, 8)}`,
    text: boundedText,
    source: params.source,
    createdAt: storages.nowMs,
    expiresAt: computeExpiresAt(ttl, storages.nowMs),
  };

  const next = [nextItem, ...filtered].slice(0, MAX_HISTORY_ITEMS);
  writeItems(activeStorage, next);
  return next;
}

export function deleteHistoryItem(
  id: string,
  deps?: HistoryStorageDeps
): ClipboardHistoryItem[] {
  const storages = resolveStorages(deps);
  const ttl = getHistoryTtlSetting(deps);
  const activeStorage = getActiveStorage(ttl, storages);
  const next = readHistoryItems(deps).filter((item) => item.id !== id);
  writeItems(activeStorage, next);
  return next;
}

export function clearHistoryItems(deps?: HistoryStorageDeps): ClipboardHistoryItem[] {
  const storages = resolveStorages(deps);
  try {
    storages.local?.removeItem(HISTORY_STORAGE_KEY);
    storages.session?.removeItem(HISTORY_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors.
  }
  return [];
}

export function setHistoryTtlSetting(
  nextTtl: HistoryTtlOption,
  deps?: HistoryStorageDeps
): ClipboardHistoryItem[] {
  const storages = resolveStorages(deps);
  const existing = readHistoryItems(deps);

  try {
    storages.local?.setItem(HISTORY_TTL_KEY, nextTtl);
    storages.local?.removeItem(HISTORY_STORAGE_KEY);
    storages.session?.removeItem(HISTORY_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }

  const recalculated = existing.map((item) => ({
    ...item,
    expiresAt: computeExpiresAt(nextTtl, storages.nowMs),
  }));

  const targetStorage = getActiveStorage(nextTtl, storages);
  writeItems(targetStorage, recalculated);
  return recalculated;
}

export function formatHistoryExpiry(
  expiresAt: number | null,
  nowMs: number
): string {
  if (expiresAt === null) return "Session only";
  const diffSec = Math.max(0, Math.ceil((expiresAt - nowMs) / 1000));
  if (diffSec < 60) return `${diffSec}s left`;
  const mins = Math.ceil(diffSec / 60);
  if (mins < 60) return `${mins}m left`;
  const hours = Math.ceil(mins / 60);
  if (hours < 48) return `${hours}h left`;
  const days = Math.ceil(hours / 24);
  return `${days}d left`;
}
