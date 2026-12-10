import { zipSync } from "fflate";
import {
  MAX_BUNDLE_FILES,
  MAX_BUNDLE_TOTAL_BYTES,
  MAX_FILE_SIZE_BYTES,
  type ClipboardBundleItem,
} from "../types/clipboard.ts";

export type FileUploadStatus = "queued" | "uploading" | "uploaded" | "failed";

export interface QueuedBundleFile {
  id: string;
  file: File;
  relativePath: string;
  status: FileUploadStatus;
  progress: number;
  storagePath?: string;
  mimeType: string;
  error?: string;
}

const IGNORED_SYSTEM_NAMES = new Set([
  ".ds_store",
  "ds_store",
  "thumbs.db",
  "desktop.ini",
  "__macosx",
]);

export function isIgnoredSystemFile(relativePath: string): boolean {
  const segments = relativePath.replace(/\\/g, "/").split("/");
  return segments.some((seg) => {
    const lower = seg.trim().toLowerCase();
    return IGNORED_SYSTEM_NAMES.has(lower) || lower.startsWith("._");
  });
}

export function sanitizeClientRelativePath(rawPath: string): string {
  const normalized = rawPath.replace(/\\/g, "/");
  const segments = normalized
    .split("/")
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== "." && s !== "..");
  return segments.join("/") || "file";
}

function makeFileId(relativePath: string, size: number, index: number): string {
  return `${relativePath}:${size}:${index}:${Math.random().toString(36).slice(2, 8)}`;
}

async function readAllDirectoryEntries(
  reader: FileSystemDirectoryReader
): Promise<FileSystemEntry[]> {
  const entries: FileSystemEntry[] = [];
  while (true) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => {
      reader.readEntries(resolve, reject);
    });
    if (batch.length === 0) break;
    entries.push(...batch);
  }
  return entries;
}

async function traverseEntry(
  entry: FileSystemEntry,
  parentPath: string,
  out: Array<{ file: File; relativePath: string }>
): Promise<void> {
  if (entry.isFile) {
    const fileEntry = entry as FileSystemFileEntry;
    const file = await new Promise<File>((resolve, reject) => {
      fileEntry.file(resolve, reject);
    });
    const rel = parentPath ? `${parentPath}/${file.name}` : file.name;
    out.push({ file, relativePath: sanitizeClientRelativePath(rel) });
    return;
  }

  if (entry.isDirectory) {
    const dirEntry = entry as FileSystemDirectoryEntry;
    const nextParent = parentPath ? `${parentPath}/${dirEntry.name}` : dirEntry.name;
    const reader = dirEntry.createReader();
    const children = await readAllDirectoryEntries(reader);
    for (const child of children) {
      await traverseEntry(child, nextParent, out);
    }
  }
}

export async function extractDroppedFiles(
  dataTransfer: DataTransfer
): Promise<Array<{ file: File; relativePath: string }>> {
  const items = dataTransfer.items ? Array.from(dataTransfer.items) : [];
  const entries = items
    .map((item) =>
      typeof item.webkitGetAsEntry === "function" ? item.webkitGetAsEntry() : null
    )
    .filter((entry): entry is FileSystemEntry => entry !== null);

  if (entries.length > 0) {
    const collected: Array<{ file: File; relativePath: string }> = [];
    for (const entry of entries) {
      await traverseEntry(entry, "", collected);
    }
    return collected;
  }

  return Array.from(dataTransfer.files ?? []).map((file) => ({
    file,
    relativePath: sanitizeClientRelativePath(file.webkitRelativePath || file.name),
  }));
}

export async function extractPastedFiles(
  clipboardData: DataTransfer | null
): Promise<Array<{ file: File; relativePath: string }>> {
  if (!clipboardData) return [];

  // Snapshot entries and files synchronously before any await clears DataTransferItemList.
  const fileItems = clipboardData.items
    ? Array.from(clipboardData.items).filter((item) => item.kind === "file")
    : [];

  const entries = fileItems
    .map((item) =>
      typeof item.webkitGetAsEntry === "function" ? item.webkitGetAsEntry() : null
    )
    .filter((entry): entry is FileSystemEntry => entry !== null);

  const fallbackFiles =
    fileItems.length > 0
      ? fileItems
          .map((item) => item.getAsFile())
          .filter((file): file is File => file !== null)
      : Array.from(clipboardData.files ?? []);

  if (entries.length > 0) {
    const collected: Array<{ file: File; relativePath: string }> = [];
    for (const entry of entries) {
      await traverseEntry(entry, "", collected);
    }
    if (collected.length > 0) {
      return collected;
    }
  }

  return fallbackFiles.map((file) => ({
    file,
    relativePath: sanitizeClientRelativePath(
      file.webkitRelativePath || file.name || "pasted-file"
    ),
  }));
}

export function mergeQueuedFiles(
  existing: QueuedBundleFile[],
  incoming: Array<{ file: File; relativePath: string }>
): { files: QueuedBundleFile[]; error: string | null } {
  const next = [...existing];
  const seenPaths = new Set(existing.map((item) => item.relativePath));
  let totalBytes = existing.reduce((sum, item) => sum + item.file.size, 0);
  const errors: string[] = [];

  for (let i = 0; i < incoming.length; i += 1) {
    const { file, relativePath } = incoming[i];
    const rawTarget = relativePath || file.name;
    if (isIgnoredSystemFile(rawTarget)) {
      continue;
    }
    const cleanPath = sanitizeClientRelativePath(rawTarget);

    if (file.size <= 0) {
      errors.push(`"${cleanPath}" is empty (0 B) and was skipped.`);
      continue;
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      errors.push(`"${cleanPath}" exceeds the 50 MB per-file limit.`);
      continue;
    }
    if (next.length >= MAX_BUNDLE_FILES) {
      errors.push(`Maximum ${MAX_BUNDLE_FILES} files allowed per session.`);
      break;
    }
    if (totalBytes + file.size > MAX_BUNDLE_TOTAL_BYTES) {
      errors.push("Total selection exceeds the 250 MB session limit.");
      break;
    }

    let uniquePath = cleanPath;
    let suffix = 2;
    while (seenPaths.has(uniquePath)) {
      const dotIdx = cleanPath.lastIndexOf(".");
      const slashIdx = cleanPath.lastIndexOf("/");
      uniquePath =
        dotIdx > slashIdx
          ? `${cleanPath.slice(0, dotIdx)} (${suffix})${cleanPath.slice(dotIdx)}`
          : `${cleanPath} (${suffix})`;
      suffix += 1;
    }

    seenPaths.add(uniquePath);
    totalBytes += file.size;

    next.push({
      id: makeFileId(uniquePath, file.size, next.length + i),
      file,
      relativePath: uniquePath,
      status: "queued",
      progress: 0,
      mimeType: file.type || "application/octet-stream",
    });
  }

  return {
    files: next,
    error: errors.length > 0 ? errors[0] : null,
  };
}

export async function createZipFromBundleItems(
  items: ClipboardBundleItem[],
  onProgress?: (completed: number, total: number) => void,
  fetchFn: typeof fetch = fetch
): Promise<Uint8Array> {
  const filesMap: Record<string, Uint8Array> = {};
  const total = items.length;

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!item.downloadUrl) {
      throw new Error(`Missing download link for "${item.relativePath}".`);
    }

    const response = await fetchFn(item.downloadUrl);
    if (!response.ok) {
      throw new Error(
        `Failed to download "${item.relativePath}" (${response.status}).`
      );
    }

    const buffer = await response.arrayBuffer();
    const cleanPath = sanitizeClientRelativePath(item.relativePath || item.fileName);
    filesMap[cleanPath] = new Uint8Array(buffer);
    onProgress?.(i + 1, total);
  }

  return zipSync(filesMap, { level: 6 });
}

export interface FolderTreeNode {
  name: string;
  path: string;
  folders: FolderTreeNode[];
  files: ClipboardBundleItem[];
}

export function buildFolderTree(items: ClipboardBundleItem[]): FolderTreeNode {
  const root: FolderTreeNode = {
    name: "",
    path: "",
    folders: [],
    files: [],
  };

  const folderMap = new Map<string, FolderTreeNode>();
  folderMap.set("", root);

  const ensureFolder = (folderPath: string): FolderTreeNode => {
    const existing = folderMap.get(folderPath);
    if (existing) return existing;

    const parts = folderPath.split("/");
    const name = parts[parts.length - 1] ?? folderPath;
    const parentPath = parts.slice(0, -1).join("/");
    const parent = ensureFolder(parentPath);

    const node: FolderTreeNode = {
      name,
      path: folderPath,
      folders: [],
      files: [],
    };
    parent.folders.push(node);
    folderMap.set(folderPath, node);
    return node;
  };

  for (const item of items) {
    const cleanPath = sanitizeClientRelativePath(item.relativePath || item.fileName);
    const slashIdx = cleanPath.lastIndexOf("/");
    if (slashIdx === -1) {
      root.files.push(item);
    } else {
      const folderPath = cleanPath.slice(0, slashIdx);
      const folder = ensureFolder(folderPath);
      folder.files.push(item);
    }
  }

  return root;
}

export interface DirectoryWritableLike {
  write: (data: Uint8Array | ArrayBuffer | Blob) => Promise<void>;
  close: () => Promise<void>;
}

export interface DirectoryHandleLike {
  getDirectoryHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<DirectoryHandleLike>;
  getFileHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<{ createWritable: () => Promise<DirectoryWritableLike> }>;
}

export async function saveBundleToDirectory(
  items: ClipboardBundleItem[],
  rootHandle: DirectoryHandleLike,
  onProgress?: (completed: number, total: number) => void,
  fetchFn: typeof fetch = fetch
): Promise<void> {
  const total = items.length;

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!item.downloadUrl) {
      throw new Error(`Missing download link for "${item.relativePath}".`);
    }

    const response = await fetchFn(item.downloadUrl);
    if (!response.ok) {
      throw new Error(
        `Failed to download "${item.relativePath}" (${response.status}).`
      );
    }

    const buffer = await response.arrayBuffer();
    const cleanPath = sanitizeClientRelativePath(item.relativePath || item.fileName);
    const parts = cleanPath.split("/");
    const fileName = parts.pop() || item.fileName || "file";

    let dir = rootHandle;
    for (const segment of parts) {
      dir = await dir.getDirectoryHandle(segment, { create: true });
    }

    const fileHandle = await dir.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    try {
      await writable.write(new Uint8Array(buffer));
    } finally {
      await writable.close();
    }

    onProgress?.(i + 1, total);
  }
}
