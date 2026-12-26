import type { QueuedBundleFile } from "./bundle-client.ts";
import {
  MAX_BUNDLE_FILES,
  MAX_BUNDLE_TOTAL_BYTES,
  MAX_FILE_SIZE_BYTES,
  type ClipboardBundleItem,
  type ClipboardEntry,
} from "../types/clipboard.ts";

type UploadInitResponse =
  | {
      mode: "signed";
      uploadUrl: string;
      storagePath: string;
      contentType: "image" | "file";
      sanitizedFilename: string;
      mimeType: string;
    }
  | {
      mode: "resumable";
      uploadId: string;
      chunkSize: number;
      storagePath: string;
      contentType: "image" | "file";
      sanitizedFilename: string;
      mimeType: string;
    };

async function readErrorMessage(response: Response, fallback: string): Promise<string> {
  const data: unknown = await response.json().catch(() => null);
  if (
    data &&
    typeof data === "object" &&
    "error" in data &&
    typeof data.error === "string"
  ) {
    return data.error;
  }
  return fallback;
}

async function uploadSignedWithProgress(params: {
  uploadUrl: string;
  file: File;
  mimeType: string;
  onProgress: (percent: number) => void;
}): Promise<void> {
  if (typeof XMLHttpRequest === "undefined") {
    const putRes = await fetch(params.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": params.mimeType },
      body: params.file,
    });
    if (!putRes.ok) {
      throw new Error(`Storage upload failed (${putRes.status}).`);
    }
    params.onProgress(95);
    return;
  }

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", params.uploadUrl);
    xhr.setRequestHeader("Content-Type", params.mimeType);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        const pct = Math.min(95, Math.max(5, Math.round((event.loaded / event.total) * 95)));
        params.onProgress(pct);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        params.onProgress(95);
        resolve();
      } else {
        reject(new Error(`Storage upload failed (${xhr.status}).`));
      }
    };

    xhr.onerror = () => reject(new Error("Network error during storage upload."));
    xhr.onabort = () => reject(new Error("Upload was aborted."));
    xhr.send(params.file);
  });
}

async function uploadResumableChunks(params: {
  file: File;
  uploadId: string;
  chunkSize: number;
  onProgress: (percent: number) => void;
}): Promise<void> {
  let offset = 0;
  const total = params.file.size;

  while (offset < total) {
    const end = Math.min(offset + params.chunkSize, total);
    const slice = params.file.slice(offset, end);

    let chunkUploaded = false;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const res = await fetch(
        `/api/clipboard/upload-chunk?uploadId=${encodeURIComponent(params.uploadId)}`,
        {
          method: "PATCH",
          headers: {
            "Upload-Offset": String(offset),
            "Content-Type": "application/offset+octet-stream",
          },
          body: slice,
        }
      );

      if (res.ok) {
        const body = (await res.json()) as { offset?: number };
        offset = typeof body.offset === "number" ? body.offset : end;
        params.onProgress(Math.min(95, Math.round((offset / total) * 95)));
        chunkUploaded = true;
        break;
      }

      if (attempt < 2) {
        const headRes = await fetch(
          `/api/clipboard/upload-chunk?uploadId=${encodeURIComponent(params.uploadId)}`,
          { method: "HEAD" }
        );
        if (headRes.ok) {
          const remoteOffset = Number(headRes.headers.get("upload-offset") ?? offset);
          if (Number.isFinite(remoteOffset) && remoteOffset >= 0) {
            offset = remoteOffset;
          }
        }
      }
    }

    if (!chunkUploaded) {
      throw new Error("Resumable upload interrupted. Please try again.");
    }
  }
}

export interface UploadSecurityOptions {
  extendedExpiry?: boolean;
  password?: string;
}

export async function uploadClipboardFile(
  file: File,
  onProgress: (percent: number) => void,
  options?: UploadSecurityOptions
): Promise<ClipboardEntry> {
  if (file.size <= 0) {
    throw new Error("Selected file is empty.");
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    throw new Error("File exceeds the 50 MB maximum limit.");
  }

  onProgress(5);

  const initRes = await fetch("/api/clipboard/upload-init", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fileName: file.name,
      fileSize: file.size,
      mimeType: file.type || "application/octet-stream",
    }),
  });

  if (!initRes.ok) {
    throw new Error(await readErrorMessage(initRes, "Could not initialize file upload."));
  }

  const initData = (await initRes.json()) as UploadInitResponse;

  if (initData.mode === "signed") {
    await uploadSignedWithProgress({
      uploadUrl: initData.uploadUrl,
      file,
      mimeType: initData.mimeType,
      onProgress,
    });
  } else {
    await uploadResumableChunks({
      file,
      uploadId: initData.uploadId,
      chunkSize: initData.chunkSize,
      onProgress,
    });
  }

  const sendRes = await fetch("/api/clipboard/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      type: initData.contentType,
      storagePath: initData.storagePath,
      fileName: initData.sanitizedFilename,
      fileSize: file.size,
      mimeType: initData.mimeType,
      extendedExpiry: options?.extendedExpiry,
      password: options?.password,
    }),
  });

  if (!sendRes.ok) {
    throw new Error(await readErrorMessage(sendRes, "Could not finalize shared file."));
  }

  const saved = (await sendRes.json()) as {
    code: string;
    type: "image" | "file";
    fileName: string;
    fileSize: number;
    mimeType: string;
    passwordProtected?: boolean;
    createdAt: number;
    expiresAt: number;
  };

  onProgress(100);

  return {
    code: saved.code,
    type: saved.type,
    fileName: saved.fileName,
    fileSize: saved.fileSize,
    mimeType: saved.mimeType,
    passwordProtected: saved.passwordProtected,
    createdAt: saved.createdAt,
    expiresAt: saved.expiresAt,
  };
}

type BatchUploadInitTarget = UploadInitResponse & { clientId: string };

export async function uploadClipboardBundle(params: {
  files: QueuedBundleFile[];
  onFileUpdate: (
    id: string,
    patch: Partial<Pick<QueuedBundleFile, "status" | "progress" | "storagePath" | "error">>
  ) => void;
  onOverallProgress: (percent: number) => void;
  options?: UploadSecurityOptions;
}): Promise<ClipboardEntry> {
  const { files, onFileUpdate, onOverallProgress, options } = params;

  if (files.length === 0) {
    throw new Error("Select at least one file or folder.");
  }
  if (files.length > MAX_BUNDLE_FILES) {
    throw new Error(`Maximum ${MAX_BUNDLE_FILES} files allowed per session.`);
  }

  let totalBytes = 0;
  for (const item of files) {
    if (item.file.size <= 0) {
      throw new Error(`File "${item.relativePath}" is empty.`);
    }
    if (item.file.size > MAX_FILE_SIZE_BYTES) {
      throw new Error(`File "${item.relativePath}" exceeds the 50 MB limit.`);
    }
    totalBytes += item.file.size;
  }
  if (totalBytes > MAX_BUNDLE_TOTAL_BYTES) {
    throw new Error("Total upload size exceeds the 250 MB limit.");
  }

  const progressMap = new Map<string, number>();
  const storagePathMap = new Map<string, string>();

  for (const item of files) {
    if (item.status === "uploaded" && item.storagePath) {
      progressMap.set(item.id, 100);
      storagePathMap.set(item.id, item.storagePath);
    } else {
      progressMap.set(item.id, 0);
    }
  }

  const emitOverall = () => {
    const weighted = files.reduce((sum, item) => {
      const pct = progressMap.get(item.id) ?? 0;
      return sum + (item.file.size * pct) / 100;
    }, 0);
    const pct = totalBytes > 0 ? Math.min(95, Math.round((weighted / totalBytes) * 95)) : 0;
    onOverallProgress(pct);
  };

  emitOverall();

  const pending = files.filter((item) => !(item.status === "uploaded" && item.storagePath));

  if (pending.length > 0) {
    const initRes = await fetch("/api/clipboard/upload-init", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        files: pending.map((item) => ({
          clientId: item.id,
          fileName: item.file.name,
          fileSize: item.file.size,
          mimeType: item.mimeType,
        })),
      }),
    });

    if (!initRes.ok) {
      throw new Error(await readErrorMessage(initRes, "Could not initialize batch upload."));
    }

    const initJson = (await initRes.json()) as { files?: BatchUploadInitTarget[] };
    const targets = initJson.files ?? [];
    const targetById = new Map(targets.map((t) => [t.clientId, t]));

    let nextIndex = 0;
    let firstError: string | null = null;
    const concurrency = Math.min(8, pending.length);

    const worker = async () => {
      while (nextIndex < pending.length) {
        const currentIndex = nextIndex;
        nextIndex += 1;
        const item = pending[currentIndex];
        const target = targetById.get(item.id);

        if (!target) {
          const msg = `Missing upload target for "${item.relativePath}".`;
          onFileUpdate(item.id, { status: "failed", error: msg });
          firstError = firstError ?? msg;
          continue;
        }

        onFileUpdate(item.id, { status: "uploading", progress: 5, error: undefined });
        progressMap.set(item.id, 5);
        emitOverall();

        try {
          if (target.mode === "signed") {
            await uploadSignedWithProgress({
              uploadUrl: target.uploadUrl,
              file: item.file,
              mimeType: target.mimeType,
              onProgress: (pct) => {
                progressMap.set(item.id, pct);
                onFileUpdate(item.id, { progress: pct });
                emitOverall();
              },
            });
          } else {
            await uploadResumableChunks({
              file: item.file,
              uploadId: target.uploadId,
              chunkSize: target.chunkSize,
              onProgress: (pct) => {
                progressMap.set(item.id, pct);
                onFileUpdate(item.id, { progress: pct });
                emitOverall();
              },
            });
          }

          storagePathMap.set(item.id, target.storagePath);
          progressMap.set(item.id, 100);
          onFileUpdate(item.id, {
            status: "uploaded",
            progress: 100,
            storagePath: target.storagePath,
            error: undefined,
          });
          emitOverall();
        } catch (err) {
          const message = err instanceof Error ? err.message : "Upload failed.";
          onFileUpdate(item.id, { status: "failed", error: message });
          firstError = firstError ?? `${item.relativePath}: ${message}`;
        }
      }
    };

    await Promise.all(Array.from({ length: concurrency }, () => worker()));

    if (firstError) {
      throw new Error(firstError);
    }
  }

  onOverallProgress(97);

  const sendRes = await fetch("/api/clipboard/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      type: "bundle",
      files: files.map((item) => ({
        relativePath: item.relativePath,
        storagePath: storagePathMap.get(item.id),
        fileSize: item.file.size,
        mimeType: item.mimeType,
      })),
      extendedExpiry: options?.extendedExpiry,
      password: options?.password,
    }),
  });

  if (!sendRes.ok) {
    throw new Error(await readErrorMessage(sendRes, "Could not finalize shared folder."));
  }

  const saved = (await sendRes.json()) as {
    code: string;
    type: "bundle";
    totalFiles: number;
    totalSize: number;
    items: ClipboardBundleItem[];
    passwordProtected?: boolean;
    createdAt: number;
    expiresAt: number;
  };

  onOverallProgress(100);

  return {
    code: saved.code,
    type: "bundle",
    totalFiles: saved.totalFiles,
    totalSize: saved.totalSize,
    items: saved.items,
    passwordProtected: saved.passwordProtected,
    createdAt: saved.createdAt,
    expiresAt: saved.expiresAt,
  };
}
