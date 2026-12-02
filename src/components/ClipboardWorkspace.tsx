"use client";

import { useEffect, useState } from "react";
import { ClockIcon } from "@/components/Icons";
import { RetrievePanel, type RetrieveStatus } from "@/components/RetrievePanel";
import { SendPanel } from "@/components/SendPanel";
import { CLIPBOARD_TTL_SECONDS, type ClipboardEntry } from "@/types/clipboard";

type WorkspaceTab = "send" | "retrieve";

export function ClipboardWorkspace() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("send");
  const [sentEntry, setSentEntry] = useState<ClipboardEntry | null>(null);
  const [digits, setDigits] = useState<string[]>(["", "", "", "", "", ""]);
  const [retrieveStatus, setRetrieveStatus] = useState<RetrieveStatus>({
    kind: "idle",
  });
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (!sentEntry && retrieveStatus.kind !== "success") return;
    const immediate = window.setTimeout(() => setNow(Date.now()), 0);
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.clearTimeout(immediate);
      window.clearInterval(timer);
    };
  }, [sentEntry, retrieveStatus.kind]);

  return (
    <section aria-label="Clipboard workspace" className="mx-auto w-full max-w-3xl">
      <div className="overflow-hidden rounded-2xl border border-[#E2E6EE] bg-white shadow-[0_14px_40px_-20px_rgba(11,22,44,0.16)]">
        <div className="flex items-center justify-between border-b border-[#E2E6EE] bg-[#FAFBFD] px-4 py-3 sm:px-6">
          <div
            role="tablist"
            aria-label="Clipboard mode"
            className="inline-flex rounded-xl bg-[#EEF1F6] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "send"}
              onClick={() => setActiveTab("send")}
              className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition-colors duration-150 ${
                activeTab === "send"
                  ? "bg-[#0B162C] text-white shadow-xs"
                  : "text-[#5B6475] hover:text-[#0B162C]"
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
                  ? "bg-[#0B162C] text-white shadow-xs"
                  : "text-[#5B6475] hover:text-[#0B162C]"
              }`}
            >
              Retrieve
            </button>
          </div>

          <div className="hidden items-center gap-1.5 text-xs font-medium text-[#5B6475] sm:flex">
            <ClockIcon className="h-3.5 w-3.5 text-[#0B162C]" />
            <span>{CLIPBOARD_TTL_SECONDS.toLocaleString()}s expiry</span>
          </div>
        </div>

        {activeTab === "send" ? (
          <SendPanel
            now={now}
            sentEntry={sentEntry}
            onSent={(entry) => setSentEntry(entry)}
            onReset={() => setSentEntry(null)}
            onTestRetrieve={(code) => {
              setDigits(code.split(""));
              setActiveTab("retrieve");
            }}
          />
        ) : (
          <RetrievePanel
            now={now}
            digits={digits}
            onDigitsChange={setDigits}
            retrieveStatus={retrieveStatus}
            onRetrieveStatusChange={setRetrieveStatus}
          />
        )}
      </div>
    </section>
  );
}
