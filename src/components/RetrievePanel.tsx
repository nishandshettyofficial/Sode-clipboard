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
  QrCodeIcon,
} from "@/components/Icons";
import { QrScannerModal } from "@/components/QrScannerModal";
import { createZipFromBundleItems } from "@/lib/bundle-client";
import { formatBytes, formatCountdown } from "@/lib/clipboard-store";
import type { ClipboardBundleItem, ClipboardEntry } from "@/types/clipboard";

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
  onRetrieveCode: (code: string) => Promise<void>;
  onReset: () => void;
}

export function RetrievePanel({
  now,
  digits,
  onDigitsChange,
  retrieveStatus,
  onRetrieveCode,
  onReset,
}: RetrievePanelProps) {
  const [copiedRetrievedText, setCopiedRetrievedText] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [zipProgress, setZipProgress] = useState<{ done: number; total: number } | null>(
    null
  );
  const [zipError, setZipError] = useState<string | null>(null);
  const [previewItem, setPreviewItem] = useState<ClipboardBundleItem | null>(null);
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
      setCopiedRetrievedText(false);
      void onRetrieveCode(digits.join(""));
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

  const handleCopyRetrievedText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedRetrievedText(true);
      window.setTimeout(() => setCopiedRetrievedText(false), 1800);
    } catch {
      setCopiedRetrievedText(false);
    }
  };

  const handleDownloadZip = async (code: string, items: ClipboardBundleItem[]) => {
    setZipError(null);
    setZipProgress({ done: 0, total: items.length });
    try {
      const zipBytes = await createZipFromBundleItems(items, (done, total) => {
        setZipProgress({ done, total });
      });
      const blob = new Blob([new Uint8Array(zipBytes)], {
        type: "application/zip",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `sode-clipboard-${code}.zip`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setZipError(
        err instanceof Error
          ? err.message
          : "Could not create ZIP archive. Try downloading files individually."
      );
    } finally {
      setZipProgress(null);
    }
  };

  const renderPreview = (entry: Pick<ClipboardEntry, "previewUrl" | "mimeType" | "fileName">) => {
    if (!entry.previewUrl || !entry.mimeType) return null;

    if (entry.mimeType.startsWith("image/")) {
      return (
        <div className="max-h-72 rounded-xl bg-[#F7F8FA] p-3 dark:bg-black">
          <Image
            src={entry.previewUrl}
            alt={entry.fileName ?? "Retrieved image"}
            width={800}
            height={500}
            unoptimized
            className="mx-auto max-h-64 w-auto rounded object-contain"
          />
        </div>
      );
    }

    if (entry.mimeType.startsWith("video/")) {
      return (
        <video
          src={entry.previewUrl}
          controls
          className="max-h-72 w-full rounded-xl bg-[#0B162C]"
        />
      );
    }

    if (entry.mimeType.startsWith("audio/")) {
      return (
        <audio src={entry.previewUrl} controls className="w-full" />
      );
    }

    if (entry.mimeType === "application/pdf") {
      return (
        <iframe
          src={entry.previewUrl}
          title={entry.fileName ?? "PDF preview"}
          className="h-80 w-full rounded-xl border border-[#E2E6EE] dark:border-neutral-800"
        />
      );
    }

    return null;
  };

  return (
    <div role="tabpanel" className="animate-panel-enter space-y-6 p-5 text-left sm:p-7">
      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#0B162C] dark:text-neutral-100">
              6-digit retrieval code
            </h2>
            <p className="mt-0.5 text-xs text-[#5B6475] dark:text-neutral-400">
              Type, paste, or scan a QR code.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E6EE] bg-[#FAFBFD] px-2.5 py-1 text-xs font-medium text-[#0B162C] transition-colors duration-150 hover:bg-[#EEF1F6] dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800"
            >
              <QrCodeIcon className="h-3.5 w-3.5" />
              <span>Scan QR</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onReset();
                digitRefs.current[0]?.focus();
              }}
              className="text-xs font-medium text-[#5B6475] transition-colors duration-150 hover:text-[#0B162C] dark:text-neutral-400 dark:hover:text-neutral-100"
            >
              Reset
            </button>
          </div>
        </div>

        <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
          <div
            data-cursor-clear="true"
            className="relative z-20 grid flex-1 grid-cols-6 gap-2"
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
                className="otp-digit-input h-12 w-full rounded-xl border border-[#CBD3E1] bg-[#FAFBFD] font-mono text-lg font-semibold text-[#0B162C] transition-colors duration-150 focus:border-[#0B162C] focus:bg-white focus:outline-none dark:border-neutral-800 dark:bg-black dark:text-neutral-100 dark:focus:border-neutral-300 dark:focus:bg-neutral-900 sm:h-13 sm:text-xl"
              />
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              setCopiedRetrievedText(false);
              void onRetrieveCode(digits.join(""));
            }}
            disabled={isLoading}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[#0B162C] px-6 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#16294D] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-neutral-100 dark:text-black dark:hover:bg-white sm:h-13"
          >
            <span>{isLoading ? "Retrieving..." : "Retrieve"}</span>
            <ArrowRightIcon className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div
        data-cursor-clear="true"
        className="relative z-20 border-t border-[#E2E6EE] bg-white pt-5 dark:border-neutral-800 dark:bg-neutral-950"
      >
        {retrieveStatus.kind === "idle" ? (
          <div className="rounded-xl bg-[#F7F8FA] px-4 py-6 dark:bg-black">
            <p className="text-sm font-medium text-[#0B162C] dark:text-neutral-100">
              Waiting for a code
            </p>
            <p className="mt-1 text-xs text-[#5B6475] dark:text-neutral-400">
              Shared text, images, and files appear here.
            </p>
          </div>
        ) : null}

        {retrieveStatus.kind === "loading" ? (
          <div className="rounded-xl bg-[#F7F8FA] px-4 py-6 dark:bg-black">
            <p className="text-sm font-medium text-[#0B162C] dark:text-neutral-100">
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
                <span className="rounded-md bg-[#0B162C] px-2 py-0.5 font-mono text-xs font-medium text-white dark:bg-neutral-100 dark:text-black">
                  {retrieveStatus.entry.code}
                </span>
                <span className="text-xs font-medium capitalize text-[#5B6475] dark:text-neutral-400">
                  {retrieveStatus.entry.type}
                </span>
              </div>
              <span className="inline-flex items-center gap-1.5 font-mono text-xs text-[#5B6475] dark:text-neutral-400">
                <ClockIcon className="h-3.5 w-3.5" />
                {formatCountdown(retrieveStatus.entry.expiresAt, now)} left
              </span>
            </div>

            {retrieveStatus.entry.type === "text" && retrieveStatus.entry.text ? (
              <div className="space-y-3">
                <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-[#F7F8FA] p-4 font-mono text-xs leading-relaxed text-[#0B162C] dark:bg-black dark:text-neutral-100">
                  {retrieveStatus.entry.text}
                </pre>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyRetrievedText(retrieveStatus.entry.text ?? "")
                    }
                    className="inline-flex items-center gap-2 rounded-lg bg-[#0B162C] px-4 py-2 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[#16294D] dark:bg-neutral-100 dark:text-black dark:hover:bg-white"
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

            {(retrieveStatus.entry.type === "image" ||
              retrieveStatus.entry.type === "file") &&
            retrieveStatus.entry.downloadUrl ? (
              <div className="space-y-3">
                {renderPreview(retrieveStatus.entry)}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#F7F8FA] p-4 dark:bg-black">
                  <div className="flex min-w-0 items-center gap-3">
                    <FileIcon className="h-5 w-5 shrink-0 text-[#0B162C] dark:text-neutral-100" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[#0B162C] dark:text-neutral-100">
                        {retrieveStatus.entry.fileName}
                      </p>
                      <p className="font-mono text-xs text-[#5B6475] dark:text-neutral-400">
                        {formatBytes(retrieveStatus.entry.fileSize ?? 0)}
                      </p>
                    </div>
                  </div>
                  <a
                    href={retrieveStatus.entry.downloadUrl}
                    download={retrieveStatus.entry.fileName ?? "sode-clipboard-file"}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B162C] px-4 py-2 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[#16294D] dark:bg-neutral-100 dark:text-black dark:hover:bg-white"
                  >
                    <DownloadIcon className="h-3.5 w-3.5" />
                    <span>Download</span>
                  </a>
                </div>
              </div>
            ) : null}

            {retrieveStatus.entry.type === "bundle" &&
            retrieveStatus.entry.items &&
            retrieveStatus.entry.items.length > 0 ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#F7F8FA] px-4 py-3 dark:bg-black">
                  <div className="text-xs">
                    <span className="font-semibold text-[#0B162C] dark:text-neutral-100">
                      {retrieveStatus.entry.totalFiles ??
                        retrieveStatus.entry.items.length}{" "}
                      files
                    </span>
                    <span className="mx-1.5 text-[#8A94A6]">·</span>
                    <span className="font-mono text-[#5B6475] dark:text-neutral-400">
                      {formatBytes(retrieveStatus.entry.totalSize ?? 0)}
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={zipProgress !== null}
                    onClick={() =>
                      void handleDownloadZip(
                        retrieveStatus.entry.code,
                        retrieveStatus.entry.items ?? []
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B162C] px-3.5 py-2 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[#16294D] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-neutral-100 dark:text-black dark:hover:bg-white"
                  >
                    <DownloadIcon className="h-3.5 w-3.5" />
                    <span>
                      {zipProgress
                        ? `Zipping (${zipProgress.done}/${zipProgress.total})...`
                        : "Download all as ZIP"}
                    </span>
                  </button>
                </div>

                {zipError ? (
                  <p role="alert" className="text-xs font-medium text-[#B42318]">
                    {zipError}
                  </p>
                ) : null}

                {previewItem ? (
                  <div className="space-y-2 rounded-xl border border-[#E2E6EE] p-3 dark:border-neutral-800">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-mono text-[#0B162C] dark:text-neutral-100">
                        {previewItem.relativePath}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPreviewItem(null)}
                        className="rounded px-2 py-0.5 text-xs text-[#5B6475] hover:bg-[#F1F3F7] dark:text-neutral-400 dark:hover:bg-neutral-900"
                      >
                        Close preview
                      </button>
                    </div>
                    {renderPreview(previewItem)}
                  </div>
                ) : null}

                <ul className="max-h-72 divide-y divide-[#E2E6EE] overflow-y-auto rounded-xl border border-[#E2E6EE] dark:divide-neutral-800 dark:border-neutral-800">
                  {retrieveStatus.entry.items.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 bg-white px-4 py-2.5 text-xs dark:bg-neutral-950"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <FileIcon className="h-4 w-4 shrink-0 text-[#5B6475] dark:text-neutral-400" />
                        <div className="min-w-0">
                          <p className="truncate font-mono text-[11px] font-medium text-[#0B162C] dark:text-neutral-100">
                            {item.relativePath}
                          </p>
                          <p className="font-mono text-[10px] text-[#5B6475] dark:text-neutral-400">
                            {formatBytes(item.fileSize)} · {item.mimeType}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {item.previewUrl ? (
                          <button
                            type="button"
                            onClick={() => setPreviewItem(item)}
                            className="rounded-lg border border-[#E2E6EE] bg-white px-2.5 py-1 text-[11px] font-medium text-[#0B162C] transition-colors duration-150 hover:bg-[#F1F3F7] dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800"
                          >
                            Preview
                          </button>
                        ) : null}
                        {item.downloadUrl ? (
                          <a
                            href={item.downloadUrl}
                            download={item.fileName}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#0B162C] px-2.5 py-1 text-[11px] font-semibold text-white transition-colors duration-150 hover:bg-[#16294D] dark:bg-neutral-100 dark:text-black dark:hover:bg-white"
                          >
                            <DownloadIcon className="h-3 w-3" />
                            <span>Download</span>
                          </a>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {scannerOpen ? (
        <QrScannerModal
          onClose={() => setScannerOpen(false)}
          onDetected={(scannedCode) => {
            setScannerOpen(false);
            setCopiedRetrievedText(false);
            onDigitsChange(scannedCode.split(""));
            void onRetrieveCode(scannedCode);
          }}
        />
      ) : null}
    </div>
  );
}
