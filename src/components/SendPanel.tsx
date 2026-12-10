"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type DragEvent } from "react";
import {
  ArrowRightIcon,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  FileIcon,
  ImageIcon,
  TextIcon,
  UploadCloudIcon,
} from "@/components/Icons";
import { ShareQrCard } from "@/components/ShareQrCard";
import {
  extractDroppedFiles,
  mergeQueuedFiles,
  sanitizeClientRelativePath,
  type QueuedBundleFile,
} from "@/lib/bundle-client";
import { formatBytes, formatCountdown, readFileAsDataUrl } from "@/lib/clipboard-store";
import { uploadClipboardBundle, uploadClipboardFile } from "@/lib/upload-client";
import {
  MAX_FILE_SIZE_BYTES,
  type ClipboardEntry,
} from "@/types/clipboard";

type SendTabType = "text" | "image" | "file";

interface SendPanelProps {
  now: number;
  sentEntry: ClipboardEntry | null;
  onSent: (entry: ClipboardEntry) => void;
  onReset: () => void;
  onTestRetrieve: (code: string) => void;
}

const CONTENT_TYPES: ReadonlyArray<{
  id: SendTabType;
  label: string;
}> = [
  { id: "text", label: "Text" },
  { id: "image", label: "Image" },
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
  const [selectedImage, setSelectedImage] = useState<{
    file: File;
    previewUrl: string | null;
  } | null>(null);
  const [queuedFiles, setQueuedFiles] = useState<QueuedBundleFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [uploadMenuOpen, setUploadMenuOpen] = useState<"dropzone" | "header" | null>(
    null
  );

  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const uploadMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!uploadMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (
        uploadMenuRef.current &&
        event.target instanceof Node &&
        !uploadMenuRef.current.contains(event.target)
      ) {
        setUploadMenuOpen(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setUploadMenuOpen(null);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [uploadMenuOpen]);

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

  const handleImageFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_FILE_SIZE_BYTES) {
      setSendError("Image exceeds the 50 MB maximum limit.");
      return;
    }
    setSendError(null);
    const isPreviewable = [
      "image/png",
      "image/jpeg",
      "image/gif",
      "image/webp",
    ].includes(file.type.toLowerCase());
    const previewUrl = isPreviewable ? await readFileAsDataUrl(file) : null;
    setSelectedImage({ file, previewUrl });
  };

  const appendSelectedFiles = (
    incoming: Array<{ file: File; relativePath: string }>
  ) => {
    if (incoming.length === 0) return;
    setQueuedFiles((prev) => {
      const merged = mergeQueuedFiles(prev, incoming);
      setSendError(merged.error);
      return merged.files;
    });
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
    if (contentType === "image") {
      const dropped = event.dataTransfer.files?.[0];
      await handleImageFile(dropped);
      return;
    }
    if (contentType === "file") {
      const droppedItems = await extractDroppedFiles(event.dataTransfer);
      appendSelectedFiles(droppedItems);
    }
  };

  const handleSend = async () => {
    setSendError(null);
    setPasteNotice(null);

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
          body: JSON.stringify({ type: "text", text: textValue }),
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

    if (contentType === "image") {
      const activeFile = selectedImage?.file;
      if (!activeFile) {
        setSendError("Choose or drop an image first.");
        return;
      }

      setIsSending(true);
      setUploadProgress(0);
      try {
        const entry = await uploadClipboardFile(activeFile, (pct) => {
          setUploadProgress(pct);
        });
        onSent(entry);
      } catch (err) {
        setSendError(
          err instanceof Error ? err.message : "Upload failed. Please try again."
        );
      } finally {
        setIsSending(false);
        setUploadProgress(null);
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
        const entry = await uploadClipboardFile(single.file, (pct) => {
          setUploadProgress(pct);
          setQueuedFiles((prev) =>
            prev.map((item) =>
              item.id === single.id ? { ...item, progress: pct } : item
            )
          );
        });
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
    setSelectedImage(null);
    setQueuedFiles([]);
    setUploadProgress(null);
    setSendError(null);
    setPasteNotice(null);
    setCopiedCode(false);
    onReset();
  };

  const totalQueuedBytes = queuedFiles.reduce((sum, item) => sum + item.file.size, 0);
  const hasFailedFiles = queuedFiles.some((item) => item.status === "failed");

  if (sentEntry) {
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
              <p className="text-sm text-[#5B6475] dark:text-neutral-400">
                Retrieval code
              </p>
              <p className="mt-2 font-mono text-4xl font-semibold tracking-[0.2em] text-[#0B162C] dark:text-neutral-100 sm:text-5xl">
                {sentEntry.code}
              </p>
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
                    <span>Code copied</span>
                  </>
                ) : (
                  <>
                    <CopyIcon className="h-4 w-4" />
                    <span>Copy code</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => onTestRetrieve(sentEntry.code)}
                className="inline-flex items-center gap-2 rounded-xl border border-[#E2E6EE] bg-white px-4 py-2.5 text-sm font-medium text-[#0B162C] transition-colors duration-150 hover:bg-[#F1F3F7] dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800"
              >
                <span>Open in Retrieve</span>
                <ArrowRightIcon className="h-4 w-4" />
              </button>
            </div>
          </div>

          <ShareQrCard code={sentEntry.code} />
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
              ) : type.id === "image" ? (
                <ImageIcon className="h-4 w-4" />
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

      {contentType === "image" ? (
        <div data-cursor-clear="true" className="relative z-20">
          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => void handleImageFile(e.target.files?.[0])}
          />
          {selectedImage ? (
            <div className="overflow-hidden rounded-xl bg-[#F7F8FA]">
              {selectedImage.previewUrl ? (
                <div className="flex max-h-72 w-full items-center justify-center p-4">
                  <Image
                    src={selectedImage.previewUrl}
                    alt={selectedImage.file.name}
                    width={800}
                    height={500}
                    unoptimized
                    className="max-h-64 w-auto rounded-lg object-contain"
                  />
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-3 border-t border-[#E2E6EE] px-4 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[#0B162C]">
                    {selectedImage.file.name}
                  </p>
                  <p className="font-mono text-xs text-[#5B6475]">
                    {formatBytes(selectedImage.file.size)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedImage(null)}
                  disabled={isSending}
                  className="rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-[#0B162C] ring-1 ring-[#E2E6EE] transition-colors duration-150 hover:bg-[#F1F3F7]"
                >
                  Remove
                </button>
              </div>
            </div>
          ) : (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-12 text-center transition-colors duration-150 ${
                isDragging
                  ? "border-[#0B162C] bg-[#F0F4FA]"
                  : "border-[#CBD3E1] bg-[#FAFBFD]"
              }`}
            >
              <UploadCloudIcon className="h-8 w-8 text-[#0B162C]" />
              <p className="mt-3 text-sm font-medium text-[#0B162C]">
                Drop image
              </p>
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className="mt-3 rounded-lg bg-white px-4 py-2 text-xs font-semibold text-[#0B162C] ring-1 ring-[#E2E6EE] transition-colors duration-150 hover:bg-[#F1F3F7]"
              >
                Browse
              </button>
            </div>
          )}
        </div>
      ) : null}

      {contentType === "file" ? (
        <div
          data-cursor-clear="true"
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className="relative z-20 space-y-3"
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
                <div
                  ref={uploadMenuOpen === "header" ? uploadMenuRef : undefined}
                  className="relative flex items-center gap-2"
                >
                  <button
                    type="button"
                    disabled={isSending}
                    aria-expanded={uploadMenuOpen === "header"}
                    onClick={() =>
                      setUploadMenuOpen((prev) =>
                        prev === "header" ? null : "header"
                      )
                    }
                    className="rounded-lg border border-[#E2E6EE] bg-white px-2.5 py-1 text-xs font-medium text-[#0B162C] transition-colors duration-150 hover:bg-[#F1F3F7] disabled:opacity-40 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800"
                  >
                    + Add
                  </button>
                  {uploadMenuOpen === "header" ? (
                    <div
                      role="menu"
                      className="absolute right-14 top-8 z-30 w-36 overflow-hidden rounded-xl border border-[#E2E6EE] bg-white p-1 shadow-lg dark:border-neutral-800 dark:bg-neutral-900"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setUploadMenuOpen(null);
                          fileInputRef.current?.click();
                        }}
                        className="flex w-full items-center rounded-lg px-3 py-1.5 text-left text-xs font-medium text-[#0B162C] hover:bg-[#F1F3F7] dark:text-neutral-100 dark:hover:bg-neutral-800"
                      >
                        Files
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setUploadMenuOpen(null);
                          folderInputRef.current?.click();
                        }}
                        className="flex w-full items-center rounded-lg px-3 py-1.5 text-left text-xs font-medium text-[#0B162C] hover:bg-[#F1F3F7] dark:text-neutral-100 dark:hover:bg-neutral-800"
                      >
                        Folder
                      </button>
                    </div>
                  ) : null}
                  <button
                    type="button"
                    disabled={isSending}
                    onClick={() => {
                      setQueuedFiles([]);
                      setSendError(null);
                      setUploadMenuOpen(null);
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
                        className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-medium ${
                          item.status === "failed"
                            ? "bg-red-50 text-[#B42318] dark:bg-red-950/60 dark:text-red-300"
                            : item.status === "uploaded"
                              ? "bg-[#EEF1F6] text-[#0B162C] dark:bg-neutral-800 dark:text-neutral-100"
                              : "bg-white text-[#5B6475] ring-1 ring-[#E2E6EE] dark:bg-neutral-900 dark:text-neutral-400 dark:ring-neutral-800"
                        }`}
                      >
                        {item.status === "uploading"
                          ? `${item.progress}%`
                          : item.status === "uploaded"
                            ? "Uploaded"
                            : item.status === "failed"
                              ? "Failed"
                              : "Queued"}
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
                Drop files or folders
              </p>
              <p className="mt-1 text-xs text-[#5B6475] dark:text-neutral-400">
                50 MB/file · 250 MB max
              </p>
              <div
                ref={uploadMenuOpen === "dropzone" ? uploadMenuRef : undefined}
                className="relative mt-4 flex justify-center"
              >
                <button
                  type="button"
                  aria-expanded={uploadMenuOpen === "dropzone"}
                  onClick={() =>
                    setUploadMenuOpen((prev) =>
                      prev === "dropzone" ? null : "dropzone"
                    )
                  }
                  className="rounded-lg bg-white px-4 py-2 text-xs font-semibold text-[#0B162C] ring-1 ring-[#E2E6EE] transition-colors duration-150 hover:bg-[#F1F3F7] dark:bg-neutral-900 dark:text-neutral-100 dark:ring-neutral-800 dark:hover:bg-neutral-800"
                >
                  Browse
                </button>
                {uploadMenuOpen === "dropzone" ? (
                  <div
                    role="menu"
                    className="absolute top-10 z-30 w-36 overflow-hidden rounded-xl border border-[#E2E6EE] bg-white p-1 text-left shadow-lg dark:border-neutral-800 dark:bg-neutral-900"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setUploadMenuOpen(null);
                        fileInputRef.current?.click();
                      }}
                      className="flex w-full items-center rounded-lg px-3 py-1.5 text-xs font-medium text-[#0B162C] hover:bg-[#F1F3F7] dark:text-neutral-100 dark:hover:bg-neutral-800"
                    >
                      Files
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setUploadMenuOpen(null);
                        folderInputRef.current?.click();
                      }}
                      className="flex w-full items-center rounded-lg px-3 py-1.5 text-xs font-medium text-[#0B162C] hover:bg-[#F1F3F7] dark:text-neutral-100 dark:hover:bg-neutral-800"
                    >
                      Folder
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          )}
        </div>
      ) : null}

      {uploadProgress !== null ? (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[#5B6475]">
            <span>Uploading</span>
            <span className="font-mono">{uploadProgress}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EEF1F6]">
            <div
              className="h-full bg-[#0B162C] transition-[width] duration-150"
              style={{ width: `${uploadProgress}%` }}
            />
          </div>
        </div>
      ) : null}

      {sendError ? (
        <p role="alert" className="text-xs font-medium text-[#B42318]">
          {sendError}
        </p>
      ) : null}

      <div className="flex flex-col-reverse items-stretch justify-between gap-3 border-t border-[#E2E6EE] pt-4 dark:border-neutral-800 sm:flex-row sm:items-center">
        <p className="text-xs text-[#5B6475] dark:text-neutral-400">
          TTL <span className="font-medium text-[#0B162C] dark:text-neutral-100">1,000s</span>
        </p>
        <button
          type="button"
          onClick={() => void handleSend()}
          disabled={isSending}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#0B162C] px-6 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#16294D] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-neutral-100 dark:text-black dark:hover:bg-white"
        >
          <span>
            {isSending
              ? "Uploading..."
              : contentType === "file" && hasFailedFiles
                ? "Retry failed"
                : "Send"}
          </span>
          <ArrowRightIcon className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
