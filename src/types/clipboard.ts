export type ClipboardContentType = "text" | "image" | "file";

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
}

export const CLIPBOARD_TTL_SECONDS = 1000;
export const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024;
