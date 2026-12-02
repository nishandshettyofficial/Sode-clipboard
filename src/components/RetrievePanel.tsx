"use client";

import Image from "next/image";
import {
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";
import {
  ArrowRightIcon,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  DownloadIcon,
  FileIcon,
} from "@/components/Icons";
import { formatBytes, formatCountdown } from "@/lib/clipboard-store";
import type { ClipboardEntry } from "@/types/clipboard";

export type RetrieveStatus =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "success"; entry: ClipboardEntry };

interface RetrievePanelProps {
  now: number;
  digits: string[];
  onDigitsChange: (next: string[]) => void;
  retrieveStatus: RetrieveStatus;
  onRetrieveStatusChange: (status: RetrieveStatus) => void;
}

export function RetrievePanel({
  now,
  digits,
  onDigitsChange,
  retrieveStatus,
  onRetrieveStatusChange,
}: RetrievePanelProps) {
  const [copiedRetrievedText, setCopiedRetrievedText] = useState(false);
  const digitRefs = useRef<Array<HTMLInputElement | null>>([]);
  const isLoading = retrieveStatus.kind === "loading";

  const handleDigitChange = (index: number, raw: string) => {
    const cleaned = raw.replace(/\D/g, "");
    if (!cleaned) {
      const next = [...digits];
      next[index] = "";
      onDigitsChange(next);
      return;
    }

    const nextDigits = [...digits];
    if (cleaned.length > 1) {
      const slice = cleaned.slice(0, 6).split("");
      for (let i = 0; i < 6; i += 1) {
        nextDigits[i] = slice[i] ?? "";
      }
      onDigitsChange(nextDigits);
      digitRefs.current[Math.min(slice.length, 5)]?.focus();
      return;
    }

    nextDigits[index] = cleaned;
    onDigitsChange(nextDigits);
    if (index < 5) {
      digitRefs.current[index + 1]?.focus();
    }
  };

  const handleDigitKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Backspace" && !digits[index] && index > 0) {
      digitRefs.current[index - 1]?.focus();
    } else if (event.key === "ArrowLeft" && index > 0) {
      digitRefs.current[index - 1]?.focus();
    } else if (event.key === "ArrowRight" && index < 5) {
      digitRefs.current[index + 1]?.focus();
    } else if (event.key === "Enter") {
      void handleRetrieve();
    }
  };

  const handleDigitPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (!pasted) return;
    event.preventDefault();
    const next = ["", "", "", "", "", ""];
    for (let i = 0; i < pasted.length; i += 1) {
      next[i] = pasted[i] ?? "";
    }
    onDigitsChange(next);
    digitRefs.current[Math.min(pasted.length, 5)]?.focus();
  };

  const handleRetrieve = async () => {
    const code = digits.join("");
    if (code.length !== 6) {
      onRetrieveStatusChange({
        kind: "error",
        message: "Enter all 6 digits.",
      });
      return;
    }

    setCopiedRetrievedText(false);
    onRetrieveStatusChange({ kind: "loading" });

    try {
      const response = await fetch("/api/clipboard/retrieve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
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
        onRetrieveStatusChange({ kind: "error", message });
        return;
      }

      if (
        !data ||
        typeof data !== "object" ||
        !("type" in data) ||
        data.type !== "text" ||
        !("text" in data) ||
        typeof data.text !== "string" ||
        !("createdAt" in data) ||
        typeof data.createdAt !== "number" ||
        !("expiresAt" in data) ||
        typeof data.expiresAt !== "number"
      ) {
        onRetrieveStatusChange({
          kind: "error",
          message: "Unexpected response from server.",
        });
        return;
      }

      onRetrieveStatusChange({
        kind: "success",
        entry: {
          code,
          type: "text",
          text: data.text,
          createdAt: data.createdAt,
          expiresAt: data.expiresAt,
        },
      });
    } catch {
      onRetrieveStatusChange({
        kind: "error",
        message: "Network error while retrieving. Please try again.",
      });
    }
  };

  const handleCopyRetrievedText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedRetrievedText(true);
      window.setTimeout(() => setCopiedRetrievedText(false), 1800);
    } catch {
      setCopiedRetrievedText(false);
    }
  };

  return (
    <div role="tabpanel" className="animate-panel-enter space-y-6 p-5 sm:p-7">
      <div className="space-y-4">
        <div className="flex items-end justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#0B162C]">
              6-digit retrieval code
            </h2>
            <p className="mt-0.5 text-xs text-[#5B6475]">
              Type or paste the sharing code.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              onDigitsChange(["", "", "", "", "", ""]);
              onRetrieveStatusChange({ kind: "idle" });
              digitRefs.current[0]?.focus();
            }}
            className="text-xs font-medium text-[#5B6475] transition-colors duration-150 hover:text-[#0B162C]"
          >
            Reset
          </button>
        </div>

        <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
          <div
            className="grid flex-1 grid-cols-6 gap-2"
            role="group"
            aria-label="Six-digit retrieval code"
          >
            {digits.map((digit, index) => (
              <input
                key={index}
                ref={(el) => {
                  digitRefs.current[index] = el;
                }}
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={1}
                value={digit}
                onChange={(e) => handleDigitChange(index, e.target.value)}
                onKeyDown={(e) => handleDigitKeyDown(index, e)}
                onPaste={handleDigitPaste}
                aria-label={`Digit ${index + 1}`}
                className="otp-digit-input h-12 w-full rounded-xl border border-[#CBD3E1] bg-[#FAFBFD] font-mono text-lg font-semibold text-[#0B162C] transition-colors duration-150 focus:border-[#0B162C] focus:bg-white focus:outline-none sm:h-13 sm:text-xl"
              />
            ))}
          </div>

          <button
            type="button"
            onClick={() => void handleRetrieve()}
            disabled={isLoading}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[#0B162C] px-6 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#16294D] disabled:cursor-not-allowed disabled:opacity-60 sm:h-13"
          >
            <span>{isLoading ? "Retrieving..." : "Retrieve"}</span>
            <ArrowRightIcon className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="border-t border-[#E2E6EE] pt-5">
        {retrieveStatus.kind === "idle" ? (
          <div className="rounded-xl bg-[#F7F8FA] px-4 py-6">
            <p className="text-sm font-medium text-[#0B162C]">
              Waiting for a code
            </p>
            <p className="mt-1 text-xs text-[#5B6475]">
              Shared text appears here once verified.
            </p>
          </div>
        ) : null}

        {retrieveStatus.kind === "loading" ? (
          <div className="rounded-xl bg-[#F7F8FA] px-4 py-6">
            <p className="text-sm font-medium text-[#0B162C]">
              Verifying code...
            </p>
          </div>
        ) : null}

        {retrieveStatus.kind === "error" ? (
          <div role="alert" className="rounded-xl bg-[#FEF3F2] px-4 py-5">
            <p className="text-sm font-semibold text-[#B42318]">
              {retrieveStatus.message}
            </p>
          </div>
        ) : null}

        {retrieveStatus.kind === "success" ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="rounded-md bg-[#0B162C] px-2 py-0.5 font-mono text-xs font-medium text-white">
                  {retrieveStatus.entry.code}
                </span>
                <span className="text-xs font-medium capitalize text-[#5B6475]">
                  {retrieveStatus.entry.type}
                </span>
              </div>
              <span className="inline-flex items-center gap-1.5 font-mono text-xs text-[#5B6475]">
                <ClockIcon className="h-3.5 w-3.5" />
                {formatCountdown(retrieveStatus.entry.expiresAt, now)} left
              </span>
            </div>

            {retrieveStatus.entry.type === "text" && retrieveStatus.entry.text ? (
              <div className="space-y-3">
                <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-[#F7F8FA] p-4 font-mono text-xs leading-relaxed text-[#0B162C]">
                  {retrieveStatus.entry.text}
                </pre>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyRetrievedText(retrieveStatus.entry.text ?? "")
                    }
                    className="inline-flex items-center gap-2 rounded-lg bg-[#0B162C] px-4 py-2 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[#16294D]"
                  >
                    {copiedRetrievedText ? (
                      <>
                        <CheckIcon className="h-3.5 w-3.5" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <CopyIcon className="h-3.5 w-3.5" />
                        <span>Copy text</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            ) : null}

            {retrieveStatus.entry.type === "image" &&
            retrieveStatus.entry.dataUrl ? (
              <div className="space-y-3">
                <div className="flex max-h-72 items-center justify-center rounded-xl bg-[#F7F8FA] p-3">
                  <Image
                    src={retrieveStatus.entry.dataUrl}
                    alt={retrieveStatus.entry.fileName ?? "Retrieved image"}
                    width={800}
                    height={500}
                    unoptimized
                    className="max-h-64 w-auto rounded object-contain"
                  />
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="truncate text-xs text-[#5B6475]">
                    {retrieveStatus.entry.fileName} (
                    {formatBytes(retrieveStatus.entry.fileSize ?? 0)})
                  </span>
                  <a
                    href={retrieveStatus.entry.dataUrl}
                    download={retrieveStatus.entry.fileName ?? "clipbridge-image"}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B162C] px-4 py-2 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[#16294D]"
                  >
                    <DownloadIcon className="h-3.5 w-3.5" />
                    <span>Download</span>
                  </a>
                </div>
              </div>
            ) : null}

            {retrieveStatus.entry.type === "file" &&
            retrieveStatus.entry.dataUrl ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#F7F8FA] p-4">
                <div className="flex min-w-0 items-center gap-3">
                  <FileIcon className="h-5 w-5 shrink-0 text-[#0B162C]" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[#0B162C]">
                      {retrieveStatus.entry.fileName}
                    </p>
                    <p className="font-mono text-xs text-[#5B6475]">
                      {formatBytes(retrieveStatus.entry.fileSize ?? 0)}
                    </p>
                  </div>
                </div>
                <a
                  href={retrieveStatus.entry.dataUrl}
                  download={retrieveStatus.entry.fileName ?? "clipbridge-file"}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B162C] px-4 py-2 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[#16294D]"
                >
                  <DownloadIcon className="h-3.5 w-3.5" />
                  <span>Download</span>
                </a>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
