import assert from "node:assert/strict";
import test from "node:test";
import {
  addHistoryItem,
  clearHistoryItems,
  deleteHistoryItem,
  formatHistoryExpiry,
  getHistoryTtlSetting,
  MAX_HISTORY_ITEMS,
  readHistoryItems,
  setHistoryTtlSetting,
} from "../src/lib/history-store.ts";

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

test("history saves sent and copied items, deduplicates, and never stores sharing codes", () => {
  const local = createMemoryStorage();
  const session = createMemoryStorage();
  const deps = { local, session, nowMs: 1_000_000 };

  addHistoryItem({ text: "hello world", source: "sent" }, deps);
  addHistoryItem({ text: "copied snippet", source: "copied" }, { ...deps, nowMs: 1_001_000 });
  const updated = addHistoryItem(
    { text: "hello world", source: "sent" },
    { ...deps, nowMs: 1_002_000 }
  );

  assert.equal(updated.length, 2);
  assert.equal(updated[0]?.text, "hello world");
  assert.equal(updated[1]?.text, "copied snippet");
  assert.equal("code" in (updated[0] as unknown as Record<string, unknown>), false);
});

test("history supports individual deletion, clear all, and max item cap", () => {
  const local = createMemoryStorage();
  const session = createMemoryStorage();

  for (let i = 0; i < MAX_HISTORY_ITEMS + 5; i += 1) {
    addHistoryItem(
      { text: `item-${i}`, source: "sent" },
      { local, session, nowMs: 1_000_000 + i }
    );
  }

  const all = readHistoryItems({ local, session, nowMs: 1_001_000 });
  assert.equal(all.length, MAX_HISTORY_ITEMS);

  const firstId = all[0]?.id ?? "";
  const afterDelete = deleteHistoryItem(firstId, { local, session, nowMs: 1_001_000 });
  assert.equal(afterDelete.length, MAX_HISTORY_ITEMS - 1);
  assert.equal(afterDelete.some((item) => item.id === firstId), false);

  const afterClear = clearHistoryItems({ local, session });
  assert.equal(afterClear.length, 0);
  assert.equal(readHistoryItems({ local, session }).length, 0);
});

test("history enforces configurable automatic expiration and session-only isolation", () => {
  const local = createMemoryStorage();
  const session = createMemoryStorage();

  setHistoryTtlSetting("900", { local, session, nowMs: 1_000_000 });
  assert.equal(getHistoryTtlSetting({ local, session }), "900");

  addHistoryItem({ text: "expires in 15m", source: "sent" }, { local, session, nowMs: 1_000_000 });
  assert.equal(readHistoryItems({ local, session, nowMs: 1_000_000 + 899_000 }).length, 1);
  assert.equal(readHistoryItems({ local, session, nowMs: 1_000_000 + 900_000 }).length, 0);

  // Switching to session-only moves items to sessionStorage and clears localStorage history
  addHistoryItem({ text: "session secret", source: "copied" }, { local, session, nowMs: 2_000_000 });
  setHistoryTtlSetting("session", { local, session, nowMs: 2_000_000 });

  assert.equal(getHistoryTtlSetting({ local, session }), "session");
  assert.equal(readHistoryItems({ local, session, nowMs: 2_000_000 }).length, 1);
  assert.equal(readHistoryItems({ local, session: createMemoryStorage(), nowMs: 2_000_000 }).length, 0);
  assert.equal(formatHistoryExpiry(null, 2_000_000), "Session only");
  assert.equal(formatHistoryExpiry(2_030_000, 2_000_000), "30s left");
});
