"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent as ReactClipboardEvent,
  type DragEvent,
} from "react";
import {
  ArrowRightIcon,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
  FileIcon,
  KeyIcon,
  LockIcon,
  TextIcon,
  UploadCloudIcon,
} from "@/components/Icons";
import { ShareQrCard } from "@/components/ShareQrCard";
import {
  extractDroppedFiles,
  extractPastedFiles,
  mergeQueuedFiles,
  sanitizeClientRelativePath,
  type QueuedBundleFile,
} from "@/lib/bundle-client";
import { formatBytes, formatCountdown } from "@/lib/clipboard-store";
import { uploadClipboardBundle, uploadClipboardFile } from "@/lib/upload-client";
import {
  MAX_CLIPBOARD_PASSWORD_LEN,
  MIN_CLIPBOARD_PASSWORD_LEN,
  type ClipboardEntry,
} from "@/types/clipboard";

type SendTabType = "text" | "file";

interface SendPanelProps {
  now: number;
  sentEntry: ClipboardEntry | null;
  onSent: (entry: ClipboardEntry) => void;
  onReset: () => void;
  onTestRetrieve: (code: string, isCustomPassword?: boolean) => void;
}

function Spinner({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={`upload-spinner ${className}`}
    >
      <circle
        cx="12"
        cy="12"
        r="9"
        stroke="currentColor"
        strokeWidth="2.5"
        className="opacity-25"
      />
      <path
        d="M21 12a9 9 0 0 0-9-9"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

const CONTENT_TYPES: ReadonlyArray<{
  id: SendTabType;
  label: string;
}> = [
  { id: "text", label: "Text" },
  { id: "file", label: "Files" },
];

export function SendPanel({
  now,
  sentEntry,
  onSent,
  onReset,
  onTestRetrieve,
}: SendPanelProps) {
  const [contentType, setContentType] = useState<SendTabType>("text");
  const [textValue, setTextValue] = useState("");
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const [queuedFiles, setQueuedFiles] = useState<QueuedBundleFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [extendedExpiry, setExtendedExpiry] = useState(false);
  const [useCustomKey, setUseCustomKey] = useState(false);
  const [customPassword, setCustomPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [revealSentKey, setRevealSentKey] = useState(true);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const filesZoneRef = useRef<HTMLDivElement>(null);
  const isFilesHoveredRef = useRef(false);

  const handlePasteFromClipboard = async () => {
    setPasteNotice(null);
    if (!navigator.clipboard || typeof navigator.clipboard.readText !== "function") {
      setPasteNotice("Clipboard read unavailable. Paste with Ctrl/Cmd + V.");
      return;
    }
    try {
      const clipText = await navigator.clipboard.readText();
      if (!clipText) {
        setPasteNotice("System clipboard is empty.");
        return;
      }
      setTextValue(clipText);
      setSendError(null);
    } catch {
      setPasteNotice("Clipboard access blocked. Paste into the editor.");
    }
  };

  const appendSelectedFiles = useCallback(
    (incoming: Array<{ file: File; relativePath: string }>) => {
      if (incoming.length === 0) return;
      setQueuedFiles((prev) => {
        const merged = mergeQueuedFiles(prev, incoming);
        setSendError(merged.error);
        return merged.files;
      });
    },
    []
  );

  const handlePasteDataTransfer = useCallback(
    async (dataTransfer: DataTransfer | null) => {
      const pasted = await extractPastedFiles(dataTransfer);
      if (pasted.length > 0) {
        appendSelectedFiles(pasted);
        return true;
      }
      return false;
    },
    [appendSelectedFiles]
  );

  useEffect(() => {
    if (contentType !== "file" || sentEntry) return;

    const onWindowPaste = (event: ClipboardEvent) => {
      const target = event.target;
      const isInsideZone =
        isFilesHoveredRef.current ||
        (filesZoneRef.current !== null &&
          target instanceof Node &&
          filesZoneRef.current.contains(target));

      if (!isInsideZone) return;

      const hasClipboardFiles =
        (event.clipboardData?.files?.length ?? 0) > 0 ||
        Array.from(event.clipboardData?.items ?? []).some(
          (item) => item.kind === "file"
        );
      if (!hasClipboardFiles) return;

      event.preventDefault();
      void handlePasteDataTransfer(event.clipboardData);
    };

    window.addEventListener("paste", onWindowPaste);
    return () => window.removeEventListener("paste", onWindowPaste);
  }, [contentType, sentEntry, handlePasteDataTransfer]);

  const handleFilesZonePaste = async (
    event: ReactClipboardEvent<HTMLDivElement>
  ) => {
    const pasted = await extractPastedFiles(event.clipboardData);
    if (pasted.length > 0) {
      event.preventDefault();
      event.stopPropagation();
      appendSelectedFiles(pasted);
    }
  };

  const handleFileInputSelection = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const incoming = Array.from(fileList).map((file) => ({
      file,
      relativePath: sanitizeClientRelativePath(file.webkitRelativePath || file.name),
    }));
    appendSelectedFiles(incoming);
  };

  const handleDrop = async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (contentType === "file") {
      const droppedItems = await extractDroppedFiles(event.dataTransfer);
      appendSelectedFiles(droppedItems);
    }
  };

  const handleSend = async () => {
    setSendError(null);
    setPasteNotice(null);

    const activePassword = useCustomKey ? customPassword : "";
    if (
      activePassword.length > 0 &&
      (activePassword.length < MIN_CLIPBOARD_PASSWORD_LEN ||
        activePassword.length > MAX_CLIPBOARD_PASSWORD_LEN)
    ) {
      setSendError(
        `Secret key must be ${MIN_CLIPBOARD_PASSWORD_LEN}–${MAX_CLIPBOARD_PASSWORD_LEN} characters.`
      );
      return;
    }

    const securityOptions =
      extendedExpiry || activePassword
        ? {
            extendedExpiry: extendedExpiry || undefined,
            password: activePassword || undefined,
          }
        : undefined;

    if (contentType === "text") {
      if (!textValue.trim()) {
        setSendError("Enter or paste text first.");
        return;
      }
      setIsSending(true);
      try {
        const response = await fetch("/api/clipboard/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "text",
            text: textValue,
            extendedExpiry: securityOptions?.extendedExpiry,
            password: securityOptions?.password,
          }),
        });

        const data: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          const message =
            data &&
            typeof data === "object" &&
            "error" in data &&
            typeof data.error === "string"
              ? data.error
              : "Could not send text. Please try again.";
          setSendError(message);
          return;
        }

        if (
          !data ||
          typeof data !== "object" ||
          !("code" in data) ||
          typeof data.code !== "string" ||
          !("createdAt" in data) ||
          typeof data.createdAt !== "number" ||
          !("expiresAt" in data) ||
          typeof data.expiresAt !== "number"
        ) {
          setSendError("Unexpected response from server.");
          return;
        }

        onSent({
          code: data.code,
          type: "text",
          text: textValue,
          passwordProtected: Boolean(activePassword),
          createdAt: data.createdAt,
          expiresAt: data.expiresAt,
        });
      } catch {
        setSendError("Network error while sending. Please try again.");
      } finally {
        setIsSending(false);
      }
      return;
    }

    if (queuedFiles.length === 0) {
      setSendError("Choose or drop files or folders first.");
      return;
    }

    const isSingleFlatFile =
      queuedFiles.length === 1 &&
      !queuedFiles[0].relativePath.includes("/") &&
      queuedFiles[0].status !== "uploaded";

    setIsSending(true);
    setUploadProgress(0);
    try {
      if (isSingleFlatFile) {
        const single = queuedFiles[0];
        setQueuedFiles((prev) =>
          prev.map((item) =>
            item.id === single.id ? { ...item, status: "uploading", progress: 5 } : item
          )
        );
        const entry = await uploadClipboardFile(
          single.file,
          (pct) => {
            setUploadProgress(pct);
            setQueuedFiles((prev) =>
              prev.map((item) =>
                item.id === single.id ? { ...item, progress: pct } : item
              )
            );
          },
          securityOptions
        );
        onSent(entry);
      } else {
        const entry = await uploadClipboardBundle({
          files: queuedFiles,
          onFileUpdate: (id, patch) => {
            setQueuedFiles((prev) =>
              prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
            );
          },
          onOverallProgress: (pct) => {
            setUploadProgress(pct);
          },
          options: securityOptions,
        });
        onSent(entry);
      }
    } catch (err) {
      setSendError(
        err instanceof Error ? err.message : "Upload failed. Please try again."
      );
    } finally {
      setIsSending(false);
      setUploadProgress(null);
    }
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      setCopiedCode(false);
    }
  };

  const handleReset = () => {
    setTextValue("");
    setQueuedFiles([]);
    setUploadProgress(null);
    setSendError(null);
    setPasteNotice(null);
    setCopiedCode(false);
    setExtendedExpiry(false);
    setUseCustomKey(false);
    setCustomPassword("");
    setShowPassword(false);
    setRevealSentKey(true);
    onReset();
  };

  const totalQueuedBytes = queuedFiles.reduce((sum, item) => sum + item.file.size, 0);
  const uploadedCount = queuedFiles.filter((item) => item.status === "uploaded").length;
  const hasFailedFiles = queuedFiles.some((item) => item.status === "failed");

  if (sentEntry) {
    const isCustomPassword = sentEntry.passwordProtected === true;
    return (
      <div
        role="tabpanel"
        data-cursor-clear="true"
        className="animate-panel-enter relative z-20 space-y-6 bg-white p-5 dark:bg-neutral-950 sm:p-7"
      >
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-5">
            <div className="inline-flex items-center gap-2 rounded-full bg-[#F4F7FB] px-3.5 py-1 text-xs font-medium text-[#0B162C] dark:bg-neutral-900 dark:text-neutral-100">
              <CheckIcon className="h-3.5 w-3.5" />
              <span>Ready to retrieve</span>
            </div>

            <div>
              <div className="flex items-center gap-2 text-sm text-[#5B6475] dark:text-neutral-400">
                {isCustomPassword ? (
                  <LockIcon className="h-3.5 w-3.5 text-[#0B162C] dark:text-neutral-200" />
                ) : null}
                <span>{isCustomPassword ? "Secret key" : "Retrieval code"}</span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <p
                  className={`font-mono font-semibold text-[#0B162C] dark:text-neutral-100 ${
                    isCustomPassword
                      ? "break-all text-2xl tracking-normal sm:text-3xl"
                      : "text-4xl tracking-[0.2em] sm:text-5xl"
                  }`}
                >
                  {isCustomPassword && !revealSentKey
                    ? "•".repeat(Math.min(sentEntry.code.length, 16))
                    : sentEntry.code}
                </p>
                {isCustomPassword ? (
                  <button
                    type="button"
                    onClick={() => setRevealSentKey((prev) => !prev)}
                    aria-label={revealSentKey ? "Hide secret key" : "Reveal secret key"}
                    className="rounded-lg border border-[#E2E6EE] bg-[#FAFBFD] p-2 text-[#5B6475] transition-colors duration-150 hover:bg-[#EEF1F6] hover:text-[#0B162C] dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
                  >
                    {revealSentKey ? (
                      <EyeOffIcon className="h-4 w-4" />
                    ) : (
                      <EyeIcon className="h-4 w-4" />
                    )}
                  </button>
                ) : null}
              </div>
              {sentEntry.type === "bundle" ? (
                <p className="mt-2 font-mono text-xs text-[#5B6475] dark:text-neutral-400">
                  {sentEntry.totalFiles ?? sentEntry.items?.length ?? 0} files ·{" "}
                  {formatBytes(sentEntry.totalSize ?? 0)}
                </p>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => handleCopyCode(sentEntry.code)}
                className="inline-flex items-center gap-2 rounded-xl bg-[#0B162C] px-4 py-2.5 text-sm font-medium text-white transition-colors duration-150 hover:bg-[#16294D] dark:bg-neutral-100 dark:text-black dark:hover:bg-white"
              >
                {copiedCode ? (
                  <>
                    <CheckIcon className="h-4 w-4" />
                    <span>{isCustomPassword ? "Key copied" : "Code copied"}</span>
                  </>
                ) : (
                  <>
                    <CopyIcon className="h-4 w-4" />
                    <span>{isCustomPassword ? "Copy key" : "Copy code"}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => onTestRetrieve(sentEntry.code, isCustomPassword)}
                className="inline-flex items-center gap-2 rounded-xl border border-[#E2E6EE] bg-white px-4 py-2.5 text-sm font-medium text-[#0B162C] transition-colors duration-150 hover:bg-[#F1F3F7] dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800"
              >
                <span>Open in Retrieve</span>
                <ArrowRightIcon className="h-4 w-4" />
              </button>
            </div>
          </div>

          {!isCustomPassword ? <ShareQrCard code={sentEntry.code} /> : null}
        </div>

        <div className="flex flex-col items-start justify-between gap-2 border-t border-[#E2E6EE] pt-4 text-xs text-[#5B6475] dark:border-neutral-800 dark:text-neutral-400 sm:flex-row sm:items-center">
          <span className="inline-flex items-center gap-1.5 font-mono">
            <ClockIcon className="h-3.5 w-3.5" />
            Expires in {formatCountdown(sentEntry.expiresAt, now)}
          </span>
          <button
            type="button"
            onClick={handleReset}
            className="font-medium text-[#0B162C] underline underline-offset-4 transition-opacity duration-150 hover:opacity-75 dark:text-neutral-100"
          >
            Send another
          </button>
        </div>
      </div>
    );
  }

  return (
    <div role="tabpanel" className="animate-panel-enter space-y-5 p-5 sm:p-7">
      <div className="inline-flex rounded-xl bg-[#F1F3F7] p-1 dark:bg-black">
        {CONTENT_TYPES.map((type) => {
          const active = contentType === type.id;
          return (
            <button
              key={type.id}
              type="button"
              onClick={() => {
                setContentType(type.id);
                setSendError(null);
                setPasteNotice(null);
              }}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors duration-150 ${
                active
                  ? "bg-white text-[#0B162C] shadow-xs dark:bg-neutral-900 dark:text-neutral-100"
                  : "text-[#5B6475] hover:text-[#0B162C] dark:text-neutral-400 dark:hover:text-neutral-100"
              }`}
            >
              {type.id === "text" ? (
                <TextIcon className="h-4 w-4" />
              ) : (
                <FileIcon className="h-4 w-4" />
              )}
              <span>{type.label}</span>
            </button>
          );
        })}
      </div>

      {contentType === "text" ? (
        <div data-cursor-clear="true" className="relative z-20 space-y-2.5">
          <div className="overflow-hidden rounded-xl bg-[#F7F8FA] ring-1 ring-[#E2E6EE] focus-within:bg-white focus-within:ring-[#0B162C] dark:bg-black dark:ring-neutral-800 dark:focus-within:bg-neutral-950 dark:focus-within:ring-neutral-300">
            <textarea
              value={textValue}
              onChange={(e) => {
                setTextValue(e.target.value);
                if (sendError) setSendError(null);
              }}
              rows={7}
              aria-label="Clipboard text content"
              placeholder="Paste text, links, or code snippets..."
              className="w-full resize-y bg-transparent px-4 py-3.5 text-sm leading-relaxed text-[#0B162C] placeholder:text-[#8A94A6] focus:outline-2 focus:outline-offset-[-2px] focus:outline-[#0B162C] dark:text-neutral-100 dark:placeholder:text-neutral-500 dark:focus:outline-neutral-200"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E6EE] bg-white px-3.5 py-2 dark:border-neutral-800 dark:bg-neutral-950">
              <span className="font-mono text-xs text-[#5B6475] dark:text-neutral-400">
                {textValue.length.toLocaleString()} chars
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePasteFromClipboard}
                  className="rounded-lg bg-[#F1F3F7] px-2.5 py-1 text-xs font-medium text-[#0B162C] transition-colors duration-150 hover:bg-[#E5E9F0] dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800"
                >
                  Paste
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTextValue("");
                    setPasteNotice(null);
                  }}
                  disabled={!textValue}
                  className="rounded-lg px-2.5 py-1 text-xs font-medium text-[#5B6475] transition-colors duration-150 hover:bg-[#F1F3F7] hover:text-[#0B162C] disabled:cursor-not-allowed disabled:opacity-40 dark:text-neutral-400 dark:hover:bg-neutral-900 dark:hover:text-neutral-100"
                >
                  Clear
                </button>
              </div>
            </div>
          </div>
          {pasteNotice ? (
            <p className="text-xs text-[#5B6475] dark:text-neutral-400">{pasteNotice}</p>
          ) : null}
        </div>
      ) : null}

      {contentType === "file" ? (
        <div
          ref={filesZoneRef}
          tabIndex={0}
          aria-label="Files drop and paste zone"
          data-cursor-clear="true"
          onMouseEnter={() => {
            isFilesHoveredRef.current = true;
          }}
          onMouseLeave={() => {
            isFilesHoveredRef.current = false;
          }}
          onPaste={(e) => void handleFilesZonePaste(e)}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className="relative z-20 space-y-3 rounded-xl focus:outline-none"
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="sr-only"
            onChange={(e) => {
              handleFileInputSelection(e.target.files);
              e.target.value = "";
            }}
          />
          <input
            ref={(node) => {
              folderInputRef.current = node;
              if (node) {
                node.setAttribute("webkitdirectory", "");
                node.setAttribute("directory", "");
              }
            }}
            type="file"
            multiple
            className="sr-only"
            onChange={(e) => {
              handleFileInputSelection(e.target.files);
              e.target.value = "";
            }}
          />

          {queuedFiles.length > 0 ? (
            <div className="overflow-hidden rounded-xl border border-[#E2E6EE] bg-[#F7F8FA] dark:border-neutral-800 dark:bg-black">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E6EE] bg-white px-4 py-2.5 dark:border-neutral-800 dark:bg-neutral-950">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-semibold text-[#0B162C] dark:text-neutral-100">
                    {queuedFiles.length} {queuedFiles.length === 1 ? "file" : "files"}
                  </span>
                  <span className="text-[#8A94A6]">·</span>
                  <span className="font-mono text-[#5B6475] dark:text-neutral-400">
                    {formatBytes(totalQueuedBytes)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isSending}
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-lg border border-[#E2E6EE] bg-white px-2.5 py-1 text-xs font-medium text-[#0B162C] transition-colors duration-150 hover:bg-[#F1F3F7] disabled:opacity-40 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800"
                  >
                    + Files
                  </button>
                  <button
                    type="button"
                    disabled={isSending}
                    onClick={() => folderInputRef.current?.click()}
                    className="rounded-lg border border-[#E2E6EE] bg-white px-2.5 py-1 text-xs font-medium text-[#0B162C] transition-colors duration-150 hover:bg-[#F1F3F7] disabled:opacity-40 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800"
                  >
                    + Folder
                  </button>
                  <button
                    type="button"
                    disabled={isSending}
                    onClick={() => {
                      setQueuedFiles([]);
                      setSendError(null);
                    }}
                    className="rounded-lg px-2 py-1 text-xs font-medium text-[#5B6475] transition-colors duration-150 hover:bg-[#F1F3F7] hover:text-[#0B162C] disabled:opacity-40 dark:text-neutral-400 dark:hover:bg-neutral-900 dark:hover:text-neutral-100"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <ul className="max-h-56 divide-y divide-[#E2E6EE] overflow-y-auto dark:divide-neutral-800">
                {queuedFiles.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <FileIcon className="h-4 w-4 shrink-0 text-[#5B6475] dark:text-neutral-400" />
                      <div className="min-w-0">
                        <p className="truncate font-mono text-[11px] font-medium text-[#0B162C] dark:text-neutral-100">
                          {item.relativePath}
                        </p>
                        <p className="font-mono text-[10px] text-[#5B6475] dark:text-neutral-400">
                          {formatBytes(item.file.size)}
                          {item.error ? ` · ${item.error}` : ""}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[10px] font-medium ${
                          item.status === "failed"
                            ? "bg-red-50 text-[#B42318] dark:bg-red-950/60 dark:text-red-300"
                            : item.status === "uploaded"
                              ? "bg-[#EEF1F6] text-[#0B162C] dark:bg-neutral-800 dark:text-neutral-100"
                              : "bg-white text-[#5B6475] ring-1 ring-[#E2E6EE] dark:bg-neutral-900 dark:text-neutral-400 dark:ring-neutral-800"
                        }`}
                      >
                        {item.status === "uploading" ? (
                          <>
                            <Spinner className="h-2.5 w-2.5" />
                            <span>{item.progress}%</span>
                          </>
                        ) : item.status === "uploaded" ? (
                          "Uploaded"
                        ) : item.status === "failed" ? (
                          "Failed"
                        ) : (
                          "Queued"
                        )}
                      </span>
                      {!isSending ? (
                        <button
                          type="button"
                          aria-label={`Remove ${item.relativePath}`}
                          onClick={() =>
                            setQueuedFiles((prev) =>
                              prev.filter((entry) => entry.id !== item.id)
                            )
                          }
                          className="rounded px-1.5 py-0.5 text-xs text-[#5B6475] hover:bg-[#E2E6EE] hover:text-[#0B162C] dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
                        >
                          ×
                        </button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div
              className={`flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-10 text-center transition-colors duration-150 ${
                isDragging
                  ? "border-[#0B162C] bg-[#F0F4FA] dark:border-neutral-300 dark:bg-neutral-900"
                  : "border-[#CBD3E1] bg-[#FAFBFD] dark:border-neutral-800 dark:bg-black"
              }`}
            >
              <UploadCloudIcon className="h-8 w-8 text-[#0B162C] dark:text-neutral-100" />
              <p className="mt-3 text-sm font-medium text-[#0B162C] dark:text-neutral-100">
                Drop or paste files &amp; folders
              </p>
              <p className="mt-1 text-xs text-[#5B6475] dark:text-neutral-400">
                50 MB/file · 250 MB max
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-lg bg-white px-4 py-2 text-xs font-semibold text-[#0B162C] ring-1 ring-[#E2E6EE] transition-colors duration-150 hover:bg-[#F1F3F7] dark:bg-neutral-900 dark:text-neutral-100 dark:ring-neutral-800 dark:hover:bg-neutral-800"
                >
                  Files
                </button>
                <button
                  type="button"
                  onClick={() => folderInputRef.current?.click()}
                  className="rounded-lg bg-white px-4 py-2 text-xs font-semibold text-[#0B162C] ring-1 ring-[#E2E6EE] transition-colors duration-150 hover:bg-[#F1F3F7] dark:bg-neutral-900 dark:text-neutral-100 dark:ring-neutral-800 dark:hover:bg-neutral-800"
                >
                  Folder
                </button>
              </div>
            </div>
          )}
        </div>
      ) : null}

      {uploadProgress !== null ? (
        <div
          role="status"
          aria-live="polite"
          className="space-y-2 rounded-xl border border-[#E2E6EE] bg-[#F7F8FA] p-3.5 dark:border-neutral-800 dark:bg-neutral-900"
        >
          <div className="flex items-center justify-between text-xs text-[#0B162C] dark:text-neutral-100">
            <span className="inline-flex items-center gap-2 font-medium">
              <Spinner className="h-3.5 w-3.5" />
              <span>
                {uploadProgress === 0
                  ? "Preparing..."
                  : uploadProgress >= 95
                    ? "Finalizing..."
                    : queuedFiles.length > 1
                      ? `${uploadedCount}/${queuedFiles.length} uploaded`
                      : "Uploading..."}
              </span>
            </span>
            <span className="font-mono text-[#5B6475] dark:text-neutral-400">
              {uploadProgress}%
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[#E2E6EE] dark:bg-neutral-800">
            <div
              className={`h-full rounded-full bg-[#0B162C] transition-[width] duration-200 dark:bg-neutral-100 ${
                uploadProgress === 0 || uploadProgress >= 95 ? "animate-pulse" : ""
              }`}
              style={{ width: `${Math.max(8, uploadProgress)}%` }}
            />
          </div>
        </div>
      ) : null}

      {sendError ? (
        <p role="alert" className="text-xs font-medium text-[#B42318]">
          {sendError}
        </p>
      ) : null}

      <div data-cursor-clear="true" className="relative z-20 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div
            role="group"
            aria-label="Expiry duration"
            className="inline-flex items-center rounded-xl bg-[#F1F3F7] p-1 dark:bg-black"
          >
            <button
              type="button"
              onClick={() => setExtendedExpiry(false)}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors duration-150 ${
                !extendedExpiry
                  ? "bg-white text-[#0B162C] shadow-xs dark:bg-neutral-900 dark:text-neutral-100"
                  : "text-[#5B6475] hover:text-[#0B162C] dark:text-neutral-400 dark:hover:text-neutral-100"
              }`}
            >
              1,000s
            </button>
            <button
              type="button"
              onClick={() => setExtendedExpiry(true)}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors duration-150 ${
                extendedExpiry
                  ? "bg-white text-[#0B162C] shadow-xs dark:bg-neutral-900 dark:text-neutral-100"
                  : "text-[#5B6475] hover:text-[#0B162C] dark:text-neutral-400 dark:hover:text-neutral-100"
              }`}
            >
              <ClockIcon className="h-3 w-3" />
              <span>7h</span>
            </button>
          </div>

          <button
            type="button"
            aria-pressed={useCustomKey}
            onClick={() => {
              setUseCustomKey((prev) => !prev);
              setSendError(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition-all duration-150 ${
              useCustomKey
                ? "bg-[#0B162C] text-white shadow-xs dark:bg-neutral-100 dark:text-black"
                : "border border-[#E2E6EE] bg-[#FAFBFD] text-[#5B6475] hover:border-[#CBD3E1] hover:text-[#0B162C] dark:border-neutral-800 dark:bg-black dark:text-neutral-400 dark:hover:border-neutral-700 dark:hover:text-neutral-100"
            }`}
          >
            {useCustomKey ? (
              <LockIcon className="h-3.5 w-3.5" />
            ) : (
              <KeyIcon className="h-3.5 w-3.5" />
            )}
            <span>{useCustomKey ? "Secret key on" : "Use secret key"}</span>
          </button>
        </div>

        {useCustomKey ? (
          <div className="animate-panel-enter space-y-2 rounded-xl border border-[#CBD3E1] bg-white px-3 py-2.5 transition-colors duration-150 focus-within:border-[#0B162C] dark:border-neutral-800 dark:bg-neutral-950 dark:focus-within:border-neutral-300">
            <div className="flex items-center gap-2">
              <KeyIcon className="h-4 w-4 shrink-0 text-[#5B6475] dark:text-neutral-400" />
              <input
                type={showPassword ? "text" : "password"}
                value={customPassword}
                onChange={(e) => {
                  setCustomPassword(e.target.value);
                  if (sendError) setSendError(null);
                }}
                aria-label="Custom secret key"
                placeholder="Choose a secret key (replaces 6-digit code)"
                className="min-w-0 flex-1 bg-transparent font-mono text-xs text-[#0B162C] placeholder:font-sans placeholder:text-[#8A94A6] focus:outline-none dark:text-neutral-100 dark:placeholder:text-neutral-500"
              />
              {customPassword ? (
                <button
                  type="button"
                  aria-label="Clear secret key"
                  onClick={() => setCustomPassword("")}
                  className="rounded-md px-1.5 py-0.5 text-xs text-[#8A94A6] transition-colors hover:bg-[#F1F3F7] hover:text-[#0B162C] dark:text-neutral-500 dark:hover:bg-neutral-900 dark:hover:text-neutral-100"
                >
                  ×
                </button>
              ) : null}
              <button
                type="button"
                aria-label={showPassword ? "Hide secret key" : "Show secret key"}
                onClick={() => setShowPassword((prev) => !prev)}
                className="shrink-0 rounded-lg p-1 text-[#5B6475] transition-colors hover:bg-[#F1F3F7] hover:text-[#0B162C] dark:text-neutral-400 dark:hover:bg-neutral-900 dark:hover:text-neutral-100"
              >
                {showPassword ? (
                  <EyeOffIcon className="h-4 w-4" />
                ) : (
                  <EyeIcon className="h-4 w-4" />
                )}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <div className="grid flex-1 grid-cols-4 gap-1" aria-hidden="true">
                {[4, 8, 12, 16].map((threshold) => {
                  const active = customPassword.length >= threshold;
                  return (
                    <span
                      key={threshold}
                      className={`h-1 rounded-full transition-colors duration-200 ${
                        active
                          ? "bg-[#0B162C] dark:bg-neutral-100"
                          : "bg-[#E2E6EE] dark:bg-neutral-800"
                      }`}
                    />
                  );
                })}
              </div>
              <span className="shrink-0 font-mono text-[10px] text-[#5B6475] dark:text-neutral-400">
                {customPassword.length === 0
                  ? `${MIN_CLIPBOARD_PASSWORD_LEN}+ chars`
                  : customPassword.length < MIN_CLIPBOARD_PASSWORD_LEN
                    ? `${MIN_CLIPBOARD_PASSWORD_LEN - customPassword.length} more`
                    : `${customPassword.length} chars`}
              </span>
            </div>
          </div>
        ) : null}
      </div>

      <div className="flex flex-col-reverse items-stretch justify-between gap-3 border-t border-[#E2E6EE] pt-4 dark:border-neutral-800 sm:flex-row sm:items-center">
        <p className="text-xs text-[#5B6475] dark:text-neutral-400">
          TTL{" "}
          <span className="font-medium text-[#0B162C] dark:text-neutral-100">
            {extendedExpiry ? "7h" : "1,000s"}
          </span>
          <span className="mx-1.5 text-[#CBD3E1] dark:text-neutral-700">·</span>
          <span className="font-medium text-[#0B162C] dark:text-neutral-100">
            {useCustomKey && customPassword.length >= MIN_CLIPBOARD_PASSWORD_LEN
              ? "Key-locked"
              : "6-digit code"}
          </span>
        </p>
        <button
          type="button"
          onClick={() => void handleSend()}
          disabled={isSending}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#0B162C] px-6 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#16294D] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-neutral-100 dark:text-black dark:hover:bg-white"
        >
          {isSending ? (
            <>
              <Spinner className="h-4 w-4" />
              <span>Uploading...</span>
            </>
          ) : (
            <>
              <span>
                {contentType === "file" && hasFailedFiles ? "Retry" : "Send"}
              </span>
              <ArrowRightIcon className="h-4 w-4" />
            </>
          )}
        </button>
      </div>
    </div>
  );
}
