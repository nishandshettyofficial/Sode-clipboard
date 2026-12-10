"use client";

import { useState } from "react";
import { CheckIcon, ClockIcon, CopyIcon } from "@/components/Icons";
import {
  HISTORY_TTL_OPTIONS,
  formatHistoryExpiry,
  type ClipboardHistoryItem,
  type HistoryTtlOption,
} from "@/lib/history-store";

interface HistoryPanelProps {
  now: number;
  items: ClipboardHistoryItem[];
  ttlOption: HistoryTtlOption;
  onTtlChange: (next: HistoryTtlOption) => void;
  onDeleteItem: (id: string) => void;
  onClearAll: () => void;
}

export function HistoryPanel({
  now,
  items,
  ttlOption,
  onTtlChange,
  onDeleteItem,
  onClearAll,
}: HistoryPanelProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);

  const handleCopy = async (item: ClipboardHistoryItem) => {
    setCopyError(null);
    try {
      await navigator.clipboard.writeText(item.text);
      setCopiedId(item.id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === item.id ? null : prev));
      }, 1800);
    } catch {
      setCopyError("Clipboard access blocked. Copy manually.");
    }
  };

  return (
    <div
      role="tabpanel"
      data-cursor-clear="true"
      className="animate-panel-enter relative z-20 space-y-5 p-5 text-left sm:p-7"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-[#0B162C] dark:text-neutral-100">
            Local history
          </h2>
          <p className="mt-0.5 text-xs text-[#5B6475] dark:text-neutral-400">
            Private to this browser.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E6EE] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#5B6475] dark:border-neutral-800 dark:bg-black dark:text-neutral-400">
            <ClockIcon className="h-3.5 w-3.5 shrink-0" />
            <select
              aria-label="Auto-expire history"
              value={ttlOption}
              onChange={(e) => onTtlChange(e.target.value as HistoryTtlOption)}
              className="bg-transparent font-medium text-[#0B162C] focus:outline-none dark:text-neutral-100"
            >
              {HISTORY_TTL_OPTIONS.map((opt) => (
                <option
                  key={opt.value}
                  value={opt.value}
                  className="bg-white text-[#0B162C] dark:bg-neutral-950 dark:text-neutral-100"
                >
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            disabled={items.length === 0}
            onClick={onClearAll}
            className="rounded-lg border border-[#E2E6EE] bg-white px-3 py-1.5 text-xs font-medium text-[#0B162C] transition-colors duration-150 hover:bg-[#F1F3F7] disabled:cursor-not-allowed disabled:opacity-40 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800"
          >
            Clear all
          </button>
        </div>
      </div>

      {copyError ? (
        <p role="alert" className="text-xs font-medium text-[#B42318]">
          {copyError}
        </p>
      ) : null}

      {items.length === 0 ? (
        <div className="rounded-xl bg-[#F7F8FA] px-4 py-6 dark:bg-black">
          <p className="text-sm font-medium text-[#0B162C] dark:text-neutral-100">
            No saved items
          </p>
          <p className="mt-1 text-xs text-[#5B6475] dark:text-neutral-400">
            Sent or copied text appears here.
          </p>
        </div>
      ) : (
        <ul className="max-h-96 space-y-2.5 overflow-y-auto pr-0.5">
          {items.map((item) => {
            const isCopied = copiedId === item.id;
            return (
              <li
                key={item.id}
                className="rounded-xl border border-[#E2E6EE] bg-[#FAFBFD] p-3.5 dark:border-neutral-800 dark:bg-black"
              >
                <pre className="line-clamp-3 whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-[#0B162C] dark:text-neutral-100">
                  {item.text}
                </pre>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E6EE] pt-2.5 dark:border-neutral-800">
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#5B6475] dark:text-neutral-400">
                    <span className="rounded bg-[#EEF1F6] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[#0B162C] dark:bg-neutral-900 dark:text-neutral-200">
                      {item.source}
                    </span>
                    <span>{item.text.length.toLocaleString()} chars</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatHistoryExpiry(item.expiresAt, now)}</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopy(item)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B162C] px-2.5 py-1 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[#16294D] dark:bg-neutral-100 dark:text-black dark:hover:bg-white"
                    >
                      {isCopied ? (
                        <>
                          <CheckIcon className="h-3.5 w-3.5" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <CopyIcon className="h-3.5 w-3.5" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      aria-label="Delete history item"
                      onClick={() => onDeleteItem(item.id)}
                      className="rounded-lg border border-[#E2E6EE] bg-white px-2.5 py-1 text-xs font-medium text-[#5B6475] transition-colors duration-150 hover:bg-[#F1F3F7] hover:text-[#0B162C] dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
