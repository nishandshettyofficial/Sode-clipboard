"use client";

import { useCallback, useEffect, useState } from "react";
import { EyesFollowCursor } from "@/components/EyesFollowCursor";
import { HistoryPanel } from "@/components/HistoryPanel";
import { ClockIcon } from "@/components/Icons";
import { RetrievePanel, type RetrieveStatus } from "@/components/RetrievePanel";
import { SendPanel } from "@/components/SendPanel";
import {
  addHistoryItem,
  clearHistoryItems,
  deleteHistoryItem,
  getHistoryTtlSetting,
  readHistoryItems,
  setHistoryTtlSetting,
  type ClipboardHistoryItem,
  type HistoryTtlOption,
} from "@/lib/history-store";
import { extractCodeFromQrPayload } from "@/lib/qr";
import { CLIPBOARD_TTL_SECONDS, type ClipboardEntry } from "@/types/clipboard";

type WorkspaceTab = "send" | "retrieve" | "history";

export function ClipboardWorkspace() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("send");
  const [sentEntry, setSentEntry] = useState<ClipboardEntry | null>(null);
  const [digits, setDigits] = useState<string[]>(["", "", "", "", "", ""]);
  const [retrieveMode, setRetrieveMode] = useState<"code" | "password">("code");
  const [customRetrieveInput, setCustomRetrieveInput] = useState("");
  const [retrieveStatus, setRetrieveStatus] = useState<RetrieveStatus>({
    kind: "idle",
  });
  const [now, setNow] = useState(0);
  const [historyItems, setHistoryItems] = useState<ClipboardHistoryItem[]>([]);
  const [historyTtl, setHistoryTtl] = useState<HistoryTtlOption>("3600");

  const retrieveByCode = useCallback(
    async (rawCode: string, password?: string, isCustom = false) => {
      const code = isCustom ? rawCode : rawCode.trim();
      if (isCustom) {
        if (code.length < 4) {
          setRetrieveStatus({
            kind: "error",
            message: "Enter a password (4+ characters).",
          });
          return;
        }
      } else if (!/^\d{6}$/.test(code)) {
        setRetrieveStatus({
          kind: "error",
          message: "Enter all 6 digits.",
        });
        return;
      }

      setRetrieveStatus({ kind: "loading" });

      try {
        const response = await fetch("/api/clipboard/retrieve", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            isCustom
              ? { customCode: code }
              : {
                  code,
                  password: password || undefined,
                }
          ),
        });

      const data: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message =
          data &&
          typeof data === "object" &&
          "error" in data &&
          typeof data.error === "string"
            ? data.error
            : "Unable to retrieve clip.";
        if (
          response.status === 401 &&
          data &&
          typeof data === "object" &&
          "requiresPassword" in data &&
          data.requiresPassword === true
        ) {
          setRetrieveStatus({
            kind: "password_required",
            code,
            message,
          });
          return;
        }
        setRetrieveStatus({ kind: "error", message });
        return;
      }

      if (!data || typeof data !== "object" || !("type" in data)) {
        setRetrieveStatus({
          kind: "error",
          message: "Unexpected response from server.",
        });
        return;
      }

      const payload = data as Partial<ClipboardEntry>;
      if (
        payload.type === "text" &&
        typeof payload.text === "string" &&
        typeof payload.createdAt === "number" &&
        typeof payload.expiresAt === "number"
      ) {
        setRetrieveStatus({
          kind: "success",
          entry: {
            code,
            type: "text",
            text: payload.text,
            passwordProtected: payload.passwordProtected === true,
            createdAt: payload.createdAt,
            expiresAt: payload.expiresAt,
          },
        });
        return;
      }

      if (
        (payload.type === "image" || payload.type === "file") &&
        typeof payload.downloadUrl === "string" &&
        typeof payload.fileName === "string" &&
        typeof payload.createdAt === "number" &&
        typeof payload.expiresAt === "number"
      ) {
        setRetrieveStatus({
          kind: "success",
          entry: {
            code,
            type: payload.type,
            fileName: payload.fileName,
            fileSize: typeof payload.fileSize === "number" ? payload.fileSize : 0,
            mimeType:
              typeof payload.mimeType === "string"
                ? payload.mimeType
                : "application/octet-stream",
            downloadUrl: payload.downloadUrl,
            previewUrl:
              typeof payload.previewUrl === "string" ? payload.previewUrl : null,
            passwordProtected: payload.passwordProtected === true,
            createdAt: payload.createdAt,
            expiresAt: payload.expiresAt,
          },
        });
        return;
      }

      if (
        payload.type === "bundle" &&
        Array.isArray(payload.items) &&
        typeof payload.createdAt === "number" &&
        typeof payload.expiresAt === "number"
      ) {
        setRetrieveStatus({
          kind: "success",
          entry: {
            code,
            type: "bundle",
            totalFiles:
              typeof payload.totalFiles === "number"
                ? payload.totalFiles
                : payload.items.length,
            totalSize:
              typeof payload.totalSize === "number" ? payload.totalSize : 0,
            items: payload.items,
            passwordProtected: payload.passwordProtected === true,
            createdAt: payload.createdAt,
            expiresAt: payload.expiresAt,
          },
        });
        return;
      }

      setRetrieveStatus({
        kind: "error",
        message: "Unexpected response from server.",
      });
    } catch {
      setRetrieveStatus({
        kind: "error",
        message: "Network error while retrieving. Please try again.",
      });
    }
  }, []);

  // Auto-retrieve when opened via a QR code URL (e.g. /?code=123456)
  useEffect(() => {
    const codeFromUrl = extractCodeFromQrPayload(window.location.search);
    if (!codeFromUrl) return;

    const timer = window.setTimeout(() => {
      setActiveTab("retrieve");
      setDigits(codeFromUrl.split(""));
      void retrieveByCode(codeFromUrl);
    }, 0);

    return () => window.clearTimeout(timer);
  }, [retrieveByCode]);

  // Hydrate private browser history on mount without SSR mismatch.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setHistoryTtl(getHistoryTtlSetting());
      setHistoryItems(readHistoryItems());
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!sentEntry && retrieveStatus.kind !== "success" && activeTab !== "history") {
      return;
    }
    const immediate = window.setTimeout(() => setNow(Date.now()), 0);
    const timer = window.setInterval(() => {
      setNow(Date.now());
      if (activeTab === "history") {
        setHistoryItems(readHistoryItems());
      }
    }, 1000);
    return () => {
      window.clearTimeout(immediate);
      window.clearInterval(timer);
    };
  }, [sentEntry, retrieveStatus.kind, activeTab]);

  return (
    <section aria-label="Clipboard workspace" className="mx-auto w-full max-w-3xl">
      <div className="relative">
        <div className="pointer-events-none absolute -top-3.5 right-5 z-20 sm:right-6">
          <EyesFollowCursor />
        </div>
        <div className="overflow-hidden rounded-2xl border border-[#E2E6EE] bg-white shadow-[0_14px_40px_-20px_rgba(11,22,44,0.16)] dark:border-neutral-800 dark:bg-neutral-950 dark:shadow-[0_14px_40px_-20px_rgba(0,0,0,0.85)]">
        <div className="flex items-center justify-between border-b border-[#E2E6EE] bg-[#FAFBFD] px-4 py-3 dark:border-neutral-800 dark:bg-neutral-900/70 sm:px-6">
          <div
            role="tablist"
            aria-label="Clipboard mode"
            className="inline-flex rounded-xl bg-[#EEF1F6] p-1 dark:bg-black"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "send"}
              onClick={() => setActiveTab("send")}
              className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition-colors duration-150 ${
                activeTab === "send"
                  ? "bg-[#0B162C] text-white shadow-xs dark:bg-neutral-100 dark:text-black"
                  : "text-[#5B6475] hover:text-[#0B162C] dark:text-neutral-400 dark:hover:text-neutral-100"
              }`}
            >
              Send
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "retrieve"}
              onClick={() => setActiveTab("retrieve")}
              className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition-colors duration-150 ${
                activeTab === "retrieve"
                  ? "bg-[#0B162C] text-white shadow-xs dark:bg-neutral-100 dark:text-black"
                  : "text-[#5B6475] hover:text-[#0B162C] dark:text-neutral-400 dark:hover:text-neutral-100"
              }`}
            >
              Retrieve
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "history"}
              onClick={() => {
                setHistoryItems(readHistoryItems());
                setActiveTab("history");
              }}
              className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition-colors duration-150 ${
                activeTab === "history"
                  ? "bg-[#0B162C] text-white shadow-xs dark:bg-neutral-100 dark:text-black"
                  : "text-[#5B6475] hover:text-[#0B162C] dark:text-neutral-400 dark:hover:text-neutral-100"
              }`}
            >
              {historyItems.length > 0 ? `History (${historyItems.length})` : "History"}
            </button>
          </div>

          <div className="hidden items-center gap-1.5 text-xs font-medium text-[#5B6475] dark:text-neutral-400 sm:flex">
            <ClockIcon className="h-3.5 w-3.5 text-[#0B162C] dark:text-neutral-300" />
            <span>{CLIPBOARD_TTL_SECONDS.toLocaleString()}s expiry</span>
          </div>
        </div>

        {activeTab === "send" ? (
          <SendPanel
            now={now}
            sentEntry={sentEntry}
            onSent={(entry) => {
              setSentEntry(entry);
              if (entry.type === "text" && entry.text) {
                setHistoryItems(addHistoryItem({ text: entry.text, source: "sent" }));
              }
            }}
            onReset={() => setSentEntry(null)}
            onTestRetrieve={(code, isCustomPassword) => {
              if (isCustomPassword) {
                setRetrieveMode("password");
                setCustomRetrieveInput(code);
                setActiveTab("retrieve");
                void retrieveByCode(code, undefined, true);
              } else {
                setRetrieveMode("code");
                setDigits(code.split(""));
                setActiveTab("retrieve");
                void retrieveByCode(code);
              }
            }}
          />
        ) : activeTab === "retrieve" ? (
          <RetrievePanel
            now={now}
            digits={digits}
            onDigitsChange={setDigits}
            retrieveMode={retrieveMode}
            onRetrieveModeChange={setRetrieveMode}
            customCodeInput={customRetrieveInput}
            onCustomCodeInputChange={setCustomRetrieveInput}
            retrieveStatus={retrieveStatus}
            onRetrieveCode={retrieveByCode}
            onCopiedText={(text) => {
              setHistoryItems(addHistoryItem({ text, source: "copied" }));
            }}
            onReset={() => {
              setDigits(["", "", "", "", "", ""]);
              setCustomRetrieveInput("");
              setRetrieveStatus({ kind: "idle" });
            }}
          />
        ) : (
          <HistoryPanel
            now={now}
            items={historyItems}
            ttlOption={historyTtl}
            onTtlChange={(nextTtl) => {
              setHistoryTtl(nextTtl);
              setHistoryItems(setHistoryTtlSetting(nextTtl));
            }}
            onDeleteItem={(id) => setHistoryItems(deleteHistoryItem(id))}
            onClearAll={() => setHistoryItems(clearHistoryItems())}
          />
        )}
        </div>
      </div>
    </section>
  );
}
