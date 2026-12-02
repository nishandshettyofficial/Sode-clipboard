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
}

export const CLIPBOARD_TTL_SECONDS = 1000;
