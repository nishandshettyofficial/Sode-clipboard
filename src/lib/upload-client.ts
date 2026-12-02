import { MAX_FILE_SIZE_BYTES, type ClipboardEntry } from "@/types/clipboard";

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

export async function uploadClipboardFile(
  file: File,
  onProgress: (percent: number) => void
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
    const putRes = await fetch(initData.uploadUrl, {
      method: "PUT",
      headers: {
        "Content-Type": initData.mimeType,
      },
      body: file,
    });
    if (!putRes.ok) {
      throw new Error(`Storage upload failed (${putRes.status}).`);
    }
    onProgress(92);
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
    createdAt: saved.createdAt,
    expiresAt: saved.expiresAt,
  };
}
