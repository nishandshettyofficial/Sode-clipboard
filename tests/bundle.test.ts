import assert from "node:assert/strict";
import test from "node:test";
import { unzipSync } from "fflate";
import {
  buildFolderTree,
  createZipFromBundleItems,
  extractPastedFiles,
  isIgnoredSystemFile,
  mergeQueuedFiles,
  saveBundleToDirectory,
  type DirectoryHandleLike,
  type QueuedBundleFile,
} from "../src/lib/bundle-client.ts";
import { cleanupExpiredClipboardItems } from "../src/lib/server/clipboard-cleanup.ts";
import {
  BUNDLE_MANIFEST_FILENAME,
  BUNDLE_MANIFEST_MIME,
  isBundleManifestRow,
  sanitizeRelativePath,
} from "../src/lib/server/clipboard-security.ts";
import { uploadClipboardBundle } from "../src/lib/upload-client.ts";

test("sanitizeRelativePath preserves nested folders and blocks traversal", () => {
  assert.equal(
    sanitizeRelativePath("project/src/components/App.tsx"),
    "project/src/components/App.tsx"
  );
  assert.equal(
    sanitizeRelativePath("..\\..\\etc\\passwd"),
    "etc/passwd"
  );
  assert.equal(
    sanitizeRelativePath("/docs/../notes/./todo\x00.txt"),
    "docs/notes/todo.txt"
  );
});

test("mergeQueuedFiles supports mixed formats, nested folders, and enforces limits", () => {
  const txt = new File(["hello"], "readme.txt", { type: "text/plain" });
  const png = new File([new Uint8Array([137, 80, 78, 71])], "logo.png", {
    type: "image/png",
  });
  const empty = new File([], "empty.txt", { type: "text/plain" });

  const first = mergeQueuedFiles([], [
    { file: txt, relativePath: "docs/readme.txt" },
    { file: png, relativePath: "docs/assets/logo.png" },
    { file: empty, relativePath: "docs/empty.txt" },
  ]);

  assert.equal(first.files.length, 2);
  assert.equal(first.files[0]?.relativePath, "docs/readme.txt");
  assert.equal(first.files[1]?.relativePath, "docs/assets/logo.png");
  assert.match(first.error ?? "", /empty/i);

  const dup = mergeQueuedFiles(first.files, [
    { file: txt, relativePath: "docs/readme.txt" },
  ]);
  assert.equal(dup.files.length, 3);
  assert.equal(dup.files[2]?.relativePath, "docs/readme (2).txt");
});

test("createZipFromBundleItems preserves nested folder structure and handles failed downloads", async () => {
  const payloads = new Map<string, Uint8Array>([
    ["https://example.test/1", new TextEncoder().encode("# Project\n")],
    ["https://example.test/2", new Uint8Array([1, 2, 3, 4])],
  ]);

  const progressSteps: Array<[number, number]> = [];
  const zipBytes = await createZipFromBundleItems(
    [
      {
        id: "1",
        relativePath: "repo/README.md",
        fileName: "README.md",
        fileSize: 10,
        mimeType: "text/markdown",
        downloadUrl: "https://example.test/1",
      },
      {
        id: "2",
        relativePath: "repo/assets/icon.bin",
        fileName: "icon.bin",
        fileSize: 4,
        mimeType: "application/octet-stream",
        downloadUrl: "https://example.test/2",
      },
    ],
    (done, total) => progressSteps.push([done, total]),
    (async (input: RequestInfo | URL) => {
      const data = payloads.get(String(input));
      if (!data) return new Response(null, { status: 404 });
      return new Response(Buffer.from(data), { status: 200 });
    }) as typeof fetch
  );

  assert.deepEqual(progressSteps, [
    [1, 2],
    [2, 2],
  ]);

  const unzipped = unzipSync(zipBytes);
  assert.deepEqual(Object.keys(unzipped).sort(), [
    "repo/README.md",
    "repo/assets/icon.bin",
  ]);
  assert.equal(new TextDecoder().decode(unzipped["repo/README.md"]), "# Project\n");
  assert.deepEqual(Array.from(unzipped["repo/assets/icon.bin"] ?? []), [1, 2, 3, 4]);

  await assert.rejects(
    () =>
      createZipFromBundleItems(
        [
          {
            id: "missing",
            relativePath: "repo/missing.txt",
            fileName: "missing.txt",
            fileSize: 5,
            mimeType: "text/plain",
            downloadUrl: "https://example.test/missing",
          },
        ],
        undefined,
        (async () => new Response(null, { status: 404 })) as typeof fetch
      ),
    /Failed to download "repo\/missing\.txt"/
  );
});

test("uploadClipboardBundle resumes interrupted uploads without re-uploading completed files", async () => {
  const originalFetch = globalThis.fetch;
  const uploadedPaths: string[] = [];
  let failSecondPut = true;

  const files: QueuedBundleFile[] = [
    {
      id: "f1",
      file: new File(["alpha"], "alpha.txt", { type: "text/plain" }),
      relativePath: "folder/alpha.txt",
      status: "queued",
      progress: 0,
      mimeType: "text/plain",
    },
    {
      id: "f2",
      file: new File(["beta"], "beta.json", { type: "application/json" }),
      relativePath: "folder/sub/beta.json",
      status: "queued",
      progress: 0,
      mimeType: "application/json",
    },
  ];

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/api/clipboard/upload-init") {
      return new Response(
        JSON.stringify({
          files: [
            {
              clientId: "f1",
              mode: "signed",
              uploadUrl: "https://storage.test/put/f1",
              storagePath: "file/2026-12-09/f1.txt",
              contentType: "file",
              sanitizedFilename: "alpha.txt",
              mimeType: "text/plain",
            },
            {
              clientId: "f2",
              mode: "signed",
              uploadUrl: "https://storage.test/put/f2",
              storagePath: "file/2026-12-09/f2.json",
              contentType: "file",
              sanitizedFilename: "beta.json",
              mimeType: "application/json",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    if (url.startsWith("https://storage.test/put/")) {
      const id = url.endsWith("f1") ? "f1" : "f2";
      uploadedPaths.push(id);
      if (id === "f2" && failSecondPut) {
        return new Response(null, { status: 503 });
      }
      return new Response(null, { status: 200 });
    }

    if (url === "/api/clipboard/send") {
      return new Response(
        JSON.stringify({
          code: "654321",
          type: "bundle",
          totalFiles: 2,
          totalSize: 9,
          items: [
            {
              id: "1",
              relativePath: "folder/alpha.txt",
              fileName: "alpha.txt",
              fileSize: 5,
              mimeType: "text/plain",
            },
            {
              id: "2",
              relativePath: "folder/sub/beta.json",
              fileName: "beta.json",
              fileSize: 4,
              mimeType: "application/json",
            },
          ],
          createdAt: 1000,
          expiresAt: 1001000,
        }),
        { status: 201, headers: { "Content-Type": "application/json" } }
      );
    }

    return new Response(null, { status: 404 });
  }) as typeof fetch;

  try {
    const applyPatch = (
      id: string,
      patch: Partial<Pick<QueuedBundleFile, "status" | "progress" | "storagePath" | "error">>
    ) => {
      const target = files.find((f) => f.id === id);
      if (target) Object.assign(target, patch);
    };

    await assert.rejects(
      () =>
        uploadClipboardBundle({
          files,
          onFileUpdate: applyPatch,
          onOverallProgress: () => {},
        }),
      /Storage upload failed \(503\)/
    );

    assert.equal(files[0]?.status, "uploaded");
    assert.equal(files[0]?.storagePath, "file/2026-12-09/f1.txt");
    assert.equal(files[1]?.status, "failed");

    failSecondPut = false;
    uploadedPaths.length = 0;

    const result = await uploadClipboardBundle({
      files,
      onFileUpdate: applyPatch,
      onOverallProgress: () => {},
    });

    assert.equal(result.code, "654321");
    assert.equal(result.type, "bundle");
    assert.deepEqual(uploadedPaths, ["f2"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("cleanupExpiredClipboardItems deletes all bundle child objects before manifest and DB row", async () => {
  const deletedFiles: string[] = [];
  const deletedRows: string[] = [];

  const row = {
    id: "bundle-row-1",
    code_digest: "a".repeat(64),
    content_type: "file" as const,
    text_content: null,
    storage_path: "file/2026-12-09/manifest.json",
    original_filename: BUNDLE_MANIFEST_FILENAME,
    mime_type: BUNDLE_MANIFEST_MIME,
    file_size_bytes: 256,
    created_at: "2026-12-09T09:00:00.000Z",
    expires_at: "2026-12-09T09:16:40.000Z",
  };

  assert.equal(isBundleManifestRow(row), true);

  const summary = await cleanupExpiredClipboardItems({
    nowMs: new Date("2026-12-09T09:20:00.000Z").getTime(),
    fetchExpired: async () => ({ ok: true, rows: [row] }),
    fetchManifest: async () => ({
      ok: true,
      data: {
        version: 1,
        totalFiles: 2,
        totalSize: 100,
        items: [
          {
            id: "1",
            relativePath: "a/1.txt",
            fileName: "1.txt",
            storagePath: "file/2026-12-09/child-1.txt",
            fileSize: 50,
            mimeType: "text/plain",
          },
          {
            id: "2",
            relativePath: "a/2.png",
            fileName: "2.png",
            storagePath: "image/2026-12-09/child-2.png",
            fileSize: 50,
            mimeType: "image/png",
          },
        ],
      },
    }),
    deleteFile: async (path) => {
      deletedFiles.push(path);
      return true;
    },
    deleteRecord: async (id) => {
      deletedRows.push(id);
      return true;
    },
  });

  assert.equal(summary.ok, true);
  assert.equal(summary.cleaned, 1);
  assert.deepEqual(deletedFiles, [
    "file/2026-12-09/child-1.txt",
    "image/2026-12-09/child-2.png",
    "file/2026-12-09/manifest.json",
  ]);
  assert.deepEqual(deletedRows, ["bundle-row-1"]);
});

test("extractPastedFiles extracts pasted images and files from clipboardData", async () => {
  const pastedPng = new File([new Uint8Array([137, 80, 78, 71])], "screenshot.png", {
    type: "image/png",
  });
  const mockClipboard = {
    items: [
      {
        kind: "file",
        getAsFile: () => pastedPng,
      },
    ],
    files: [pastedPng],
  } as unknown as DataTransfer;

  const extracted = await extractPastedFiles(mockClipboard);
  assert.equal(extracted.length, 1);
  assert.equal(extracted[0]?.file.name, "screenshot.png");
  assert.equal(extracted[0]?.relativePath, "screenshot.png");

  const emptyExtracted = await extractPastedFiles(null);
  assert.deepEqual(emptyExtracted, []);

  const nestedFile = new File(["hello"], "notes.md", { type: "text/markdown" });
  const dirEntry = {
    isFile: false,
    isDirectory: true,
    name: "pasted-folder",
    createReader: () => {
      let readOnce = false;
      return {
        readEntries: (cb: (entries: unknown[]) => void) => {
          if (readOnce) {
            cb([]);
            return;
          }
          readOnce = true;
          cb([
            {
              isFile: true,
              isDirectory: false,
              name: "notes.md",
              file: (onFile: (f: File) => void) => onFile(nestedFile),
            },
          ]);
        },
      };
    },
  };

  const folderClipboard = {
    items: [
      {
        kind: "file",
        webkitGetAsEntry: () => dirEntry,
        getAsFile: () => null,
      },
    ],
    files: [],
  } as unknown as DataTransfer;

  const folderExtracted = await extractPastedFiles(folderClipboard);
  assert.equal(folderExtracted.length, 1);
  assert.equal(folderExtracted[0]?.relativePath, "pasted-folder/notes.md");
});

test("mergeQueuedFiles ignores OS metadata files like .DS_Store and Thumbs.db", () => {
  assert.equal(isIgnoredSystemFile("folder/.DS_Store"), true);
  assert.equal(isIgnoredSystemFile("folder/Thumbs.db"), true);
  assert.equal(isIgnoredSystemFile("folder/._poster.png"), true);
  assert.equal(isIgnoredSystemFile("folder/poster.png"), false);

  const dsStore = new File([new Uint8Array([1, 2, 3])], ".DS_Store");
  const poster = new File([new Uint8Array([4, 5, 6])], "poster.png", {
    type: "image/png",
  });

  const merged = mergeQueuedFiles([], [
    { file: dsStore, relativePath: "my-folder/.DS_Store" },
    { file: poster, relativePath: "my-folder/poster.png" },
  ]);

  assert.equal(merged.files.length, 1);
  assert.equal(merged.files[0]?.relativePath, "my-folder/poster.png");
});

test("buildFolderTree and saveBundleToDirectory preserve nested folder structure", async () => {
  const items = [
    {
      id: "1",
      relativePath: "project/src/index.ts",
      fileName: "index.ts",
      fileSize: 12,
      mimeType: "text/plain",
      downloadUrl: "https://example.test/index",
    },
    {
      id: "2",
      relativePath: "project/README.md",
      fileName: "README.md",
      fileSize: 8,
      mimeType: "text/markdown",
      downloadUrl: "https://example.test/readme",
    },
  ];

  const tree = buildFolderTree(items);
  assert.equal(tree.folders.length, 1);
  assert.equal(tree.folders[0]?.name, "project");
  assert.equal(tree.folders[0]?.files.length, 1);
  assert.equal(tree.folders[0]?.folders[0]?.name, "src");
  assert.equal(tree.folders[0]?.folders[0]?.files[0]?.fileName, "index.ts");

  const writtenFiles = new Map<string, Uint8Array>();
  const makeDir = (prefix: string): DirectoryHandleLike => ({
    getDirectoryHandle: async (name: string) =>
      makeDir(prefix ? `${prefix}/${name}` : name),
    getFileHandle: async (name: string) => {
      const fullPath = prefix ? `${prefix}/${name}` : name;
      return {
        createWritable: async () => ({
          write: async (data) => {
            writtenFiles.set(fullPath, new Uint8Array(data as Uint8Array));
          },
          close: async () => {},
        }),
      };
    },
  });

  await saveBundleToDirectory(
    items,
    makeDir(""),
    undefined,
    (async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/index")) {
        return new Response("export {};\n", { status: 200 });
      }
      return new Response("# Docs\n", { status: 200 });
    }) as typeof fetch
  );

  assert.equal(
    new TextDecoder().decode(writtenFiles.get("project/src/index.ts")),
    "export {};\n"
  );
  assert.equal(
    new TextDecoder().decode(writtenFiles.get("project/README.md")),
    "# Docs\n"
  );
});
