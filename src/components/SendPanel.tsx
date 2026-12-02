"use client";

import Image from "next/image";
import { useRef, useState, type DragEvent } from "react";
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
import {
  formatBytes,
  formatCountdown,
  readFileAsDataUrl,
  saveClipboardEntry,
} from "@/lib/clipboard-store";
import type { ClipboardContentType, ClipboardEntry } from "@/types/clipboard";

interface SendPanelProps {
  now: number;
  sentEntry: ClipboardEntry | null;
  onSent: (entry: ClipboardEntry) => void;
  onReset: () => void;
  onTestRetrieve: (code: string) => void;
}

const CONTENT_TYPES: ReadonlyArray<{
  id: ClipboardContentType;
  label: string;
}> = [
  { id: "text", label: "Text" },
  { id: "image", label: "Image" },
  { id: "file", label: "File" },
];

export function SendPanel({
  now,
  sentEntry,
  onSent,
  onReset,
  onTestRetrieve,
}: SendPanelProps) {
  const [contentType, setContentType] = useState<ClipboardContentType>("text");
  const [textValue, setTextValue] = useState("");
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const [selectedImage, setSelectedImage] = useState<{
    file: File;
    previewUrl: string;
  } | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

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
    if (!file.type.startsWith("image/")) {
      setSendError("Select a valid image (PNG, JPG, WebP, GIF).");
      return;
    }
    setSendError(null);
    const previewUrl = await readFileAsDataUrl(file);
    setSelectedImage({ file, previewUrl });
  };

  const handleGenericFile = (file: File | undefined) => {
    if (!file) return;
    setSendError(null);
    setSelectedFile(file);
  };

  const handleDrop = async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const dropped = event.dataTransfer.files?.[0];
    if (!dropped) return;
    if (contentType === "image") {
      await handleImageFile(dropped);
    } else if (contentType === "file") {
      handleGenericFile(dropped);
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
      onSent(saveClipboardEntry({ type: "text", text: textValue }));
      setIsSending(false);
      return;
    }

    if (contentType === "image") {
      if (!selectedImage) {
        setSendError("Choose or drop an image first.");
        return;
      }
      setIsSending(true);
      onSent(
        saveClipboardEntry({
          type: "image",
          fileName: selectedImage.file.name,
          fileSize: selectedImage.file.size,
          mimeType: selectedImage.file.type,
          dataUrl: selectedImage.previewUrl,
        })
      );
      setIsSending(false);
      return;
    }

    if (!selectedFile) {
      setSendError("Choose or drop a file first.");
      return;
    }

    setIsSending(true);
    try {
      const dataUrl = await readFileAsDataUrl(selectedFile);
      onSent(
        saveClipboardEntry({
          type: "file",
          fileName: selectedFile.name,
          fileSize: selectedFile.size,
          mimeType: selectedFile.type || "application/octet-stream",
          dataUrl,
        })
      );
    } catch {
      setSendError("Unable to read that file.");
    } finally {
      setIsSending(false);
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
    setSelectedFile(null);
    setSendError(null);
    setPasteNotice(null);
    setCopiedCode(false);
    onReset();
  };

  if (sentEntry) {
    return (
      <div role="tabpanel" className="animate-panel-enter space-y-6 p-5 sm:p-7">
        <div className="inline-flex items-center gap-2 rounded-full bg-[#F4F7FB] px-3.5 py-1 text-xs font-medium text-[#0B162C]">
          <CheckIcon className="h-3.5 w-3.5" />
          <span>Ready to retrieve</span>
        </div>

        <div>
          <p className="text-sm text-[#5B6475]">Retrieval code</p>
          <p className="mt-2 font-mono text-4xl font-semibold tracking-[0.2em] text-[#0B162C] sm:text-5xl">
            {sentEntry.code}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => handleCopyCode(sentEntry.code)}
            className="inline-flex items-center gap-2 rounded-xl bg-[#0B162C] px-4 py-2.5 text-sm font-medium text-white transition-colors duration-150 hover:bg-[#16294D]"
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
            className="inline-flex items-center gap-2 rounded-xl border border-[#E2E6EE] bg-white px-4 py-2.5 text-sm font-medium text-[#0B162C] transition-colors duration-150 hover:bg-[#F1F3F7]"
          >
            <span>Open in Retrieve</span>
            <ArrowRightIcon className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col items-start justify-between gap-2 border-t border-[#E2E6EE] pt-4 text-xs text-[#5B6475] sm:flex-row sm:items-center">
          <span className="inline-flex items-center gap-1.5 font-mono">
            <ClockIcon className="h-3.5 w-3.5" />
            Expires in {formatCountdown(sentEntry.expiresAt, now)}
          </span>
          <button
            type="button"
            onClick={handleReset}
            className="font-medium text-[#0B162C] underline underline-offset-4 transition-opacity duration-150 hover:opacity-75"
          >
            Send another
          </button>
        </div>
      </div>
    );
  }

  return (
    <div role="tabpanel" className="animate-panel-enter space-y-5 p-5 sm:p-7">
      <div className="inline-flex rounded-xl bg-[#F1F3F7] p-1">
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
                  ? "bg-white text-[#0B162C] shadow-xs"
                  : "text-[#5B6475] hover:text-[#0B162C]"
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
        <div className="space-y-2.5">
          <div className="overflow-hidden rounded-xl bg-[#F7F8FA] ring-1 ring-[#E2E6EE] focus-within:bg-white focus-within:ring-[#0B162C]">
            <textarea
              value={textValue}
              onChange={(e) => {
                setTextValue(e.target.value);
                if (sendError) setSendError(null);
              }}
              rows={7}
              aria-label="Clipboard text content"
              placeholder="Paste text, links, or code snippets..."
              className="w-full resize-y bg-transparent px-4 py-3.5 text-sm leading-relaxed text-[#0B162C] placeholder:text-[#8A94A6] focus:outline-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E6EE] bg-white px-3.5 py-2">
              <span className="font-mono text-xs text-[#5B6475]">
                {textValue.length.toLocaleString()} chars
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePasteFromClipboard}
                  className="rounded-lg bg-[#F1F3F7] px-2.5 py-1 text-xs font-medium text-[#0B162C] transition-colors duration-150 hover:bg-[#E5E9F0]"
                >
                  Paste from clipboard
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTextValue("");
                    setPasteNotice(null);
                  }}
                  disabled={!textValue}
                  className="rounded-lg px-2.5 py-1 text-xs font-medium text-[#5B6475] transition-colors duration-150 hover:bg-[#F1F3F7] hover:text-[#0B162C] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Clear
                </button>
              </div>
            </div>
          </div>
          {pasteNotice ? (
            <p className="text-xs text-[#5B6475]">{pasteNotice}</p>
          ) : null}
        </div>
      ) : null}

      {contentType === "image" ? (
        <div>
          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => handleImageFile(e.target.files?.[0])}
          />
          {selectedImage ? (
            <div className="overflow-hidden rounded-xl bg-[#F7F8FA]">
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
                Drop an image here
              </p>
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className="mt-3 rounded-lg bg-white px-4 py-2 text-xs font-semibold text-[#0B162C] ring-1 ring-[#E2E6EE] transition-colors duration-150 hover:bg-[#F1F3F7]"
              >
                Browse image
              </button>
            </div>
          )}
        </div>
      ) : null}

      {contentType === "file" ? (
        <div>
          <input
            ref={fileInputRef}
            type="file"
            className="sr-only"
            onChange={(e) => handleGenericFile(e.target.files?.[0])}
          />
          {selectedFile ? (
            <div className="flex items-center justify-between gap-4 rounded-xl bg-[#F7F8FA] px-4 py-4">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white text-[#0B162C] ring-1 ring-[#E2E6EE]">
                  <FileIcon className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[#0B162C]">
                    {selectedFile.name}
                  </p>
                  <p className="font-mono text-xs text-[#5B6475]">
                    {formatBytes(selectedFile.size)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedFile(null)}
                className="shrink-0 rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-[#0B162C] ring-1 ring-[#E2E6EE] transition-colors duration-150 hover:bg-[#F1F3F7]"
              >
                Remove
              </button>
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
                Drop a file here
              </p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-3 rounded-lg bg-white px-4 py-2 text-xs font-semibold text-[#0B162C] ring-1 ring-[#E2E6EE] transition-colors duration-150 hover:bg-[#F1F3F7]"
              >
                Browse file
              </button>
            </div>
          )}
        </div>
      ) : null}

      {sendError ? (
        <p role="alert" className="text-xs font-medium text-[#B42318]">
          {sendError}
        </p>
      ) : null}

      <div className="flex flex-col-reverse items-stretch justify-between gap-3 border-t border-[#E2E6EE] pt-4 sm:flex-row sm:items-center">
        <p className="text-xs text-[#5B6475]">
          Expires after <span className="font-medium text-[#0B162C]">1,000 seconds</span>.
        </p>
        <button
          type="button"
          onClick={handleSend}
          disabled={isSending}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#0B162C] px-6 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#16294D] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <span>{isSending ? "Sending..." : "Send"}</span>
          <ArrowRightIcon className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
