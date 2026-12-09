export type ClipboardContentType = "text" | "image" | "file" | "bundle";

export interface ClipboardBundleItem {
  id: string;
  relativePath: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  downloadUrl?: string;
  previewUrl?: string | null;
}

export interface ClipboardEntry {
  code: string;
  type: ClipboardContentType;
  createdAt: number;
  expiresAt: number;
  text?: string;
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
  dataUrl?: string;
  downloadUrl?: string;
  previewUrl?: string | null;
  totalFiles?: number;
  totalSize?: number;
  items?: ClipboardBundleItem[];
}

export const CLIPBOARD_TTL_SECONDS = 1000;
export const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024;
export const MAX_BUNDLE_FILES = 100;
export const MAX_BUNDLE_TOTAL_BYTES = 250 * 1024 * 1024;
