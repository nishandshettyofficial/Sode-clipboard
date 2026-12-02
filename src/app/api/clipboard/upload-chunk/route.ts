import { NextResponse } from "next/server";
import { getServerClipboardEnv } from "@/lib/server/clipboard-security";

const MAX_CHUNK_BYTES = 3.5 * 1024 * 1024;

function parseUploadId(request: Request): string | null {
  const url = new URL(request.url);
  const uploadId = url.searchParams.get("uploadId")?.trim() ?? "";
  if (!uploadId || !/^[A-Za-z0-9_-]{8,512}$/.test(uploadId)) {
    return null;
  }
  return uploadId;
}

export async function HEAD(request: Request) {
  const uploadId = parseUploadId(request);
  if (!uploadId) {
    return new NextResponse(null, { status: 400 });
  }

  const { supabaseUrl, supabaseSecretKey } = getServerClipboardEnv();
  const upstream = await fetch(
    `${supabaseUrl}/storage/v1/upload/resumable/${uploadId}`,
    {
      method: "HEAD",
      headers: {
        apikey: supabaseSecretKey,
        Authorization: `Bearer ${supabaseSecretKey}`,
        "Tus-Resumable": "1.0.0",
      },
      cache: "no-store",
    }
  );

  const offset = upstream.headers.get("upload-offset") ?? "0";
  return new NextResponse(null, {
    status: upstream.status,
    headers: { "Upload-Offset": offset },
  });
}

export async function PATCH(request: Request) {
  const uploadId = parseUploadId(request);
  if (!uploadId) {
    return NextResponse.json({ error: "Invalid uploadId." }, { status: 400 });
  }

  const uploadOffset = request.headers.get("upload-offset") ?? "0";
  if (!/^\d+$/.test(uploadOffset)) {
    return NextResponse.json({ error: "Invalid Upload-Offset." }, { status: 400 });
  }

  const chunkBuffer = await request.arrayBuffer();
  if (chunkBuffer.byteLength === 0 || chunkBuffer.byteLength > MAX_CHUNK_BYTES) {
    return NextResponse.json({ error: "Invalid chunk size." }, { status: 400 });
  }

  const { supabaseUrl, supabaseSecretKey } = getServerClipboardEnv();
  const upstream = await fetch(
    `${supabaseUrl}/storage/v1/upload/resumable/${uploadId}`,
    {
      method: "PATCH",
      headers: {
        apikey: supabaseSecretKey,
        Authorization: `Bearer ${supabaseSecretKey}`,
        "Tus-Resumable": "1.0.0",
        "Upload-Offset": uploadOffset,
        "Content-Type": "application/offset+octet-stream",
      },
      body: chunkBuffer,
      cache: "no-store",
    }
  );

  if (!upstream.ok) {
    return NextResponse.json(
      { error: `Resumable chunk upload failed (${upstream.status}).` },
      { status: upstream.status }
    );
  }

  const nextOffset = upstream.headers.get("upload-offset") ?? "0";
  return NextResponse.json(
    { offset: Number(nextOffset) },
    { status: 200, headers: { "Upload-Offset": nextOffset } }
  );
}
