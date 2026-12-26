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
  passwordProtected?: boolean;
}

export const CLIPBOARD_TTL_SECONDS = 1000;
export const CLIPBOARD_EXTENDED_TTL_SECONDS = 7 * 60 * 60; // 7 hours (25,200s)
export const MIN_CLIPBOARD_PASSWORD_LEN = 4;
export const MAX_CLIPBOARD_PASSWORD_LEN = 128;
export const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024;
export const MAX_BUNDLE_FILES = 100;
export const MAX_BUNDLE_TOTAL_BYTES = 250 * 1024 * 1024;
