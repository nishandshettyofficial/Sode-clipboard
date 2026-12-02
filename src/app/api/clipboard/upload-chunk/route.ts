import { NextResponse } from "next/server";
import {
  NO_STORE_SECURITY_HEADERS,
  getServerClipboardEnv,
} from "@/lib/server/clipboard-security";
import { enforceUploadChunkRateLimit, getClientIp } from "@/lib/server/rate-limit";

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
    return new NextResponse(null, { status: 400, headers: NO_STORE_SECURITY_HEADERS });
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
    headers: { ...NO_STORE_SECURITY_HEADERS, "Upload-Offset": offset },
  });
}

export async function PATCH(request: Request) {
  let clipboardCodeSecret: string;
  let supabaseUrl: string;
  let supabaseSecretKey: string;
  try {
    const env = getServerClipboardEnv();
    clipboardCodeSecret = env.clipboardCodeSecret;
    supabaseUrl = env.supabaseUrl;
    supabaseSecretKey = env.supabaseSecretKey;
  } catch {
    return NextResponse.json(
      { error: "Server clipboard configuration is incomplete." },
      { status: 500, headers: NO_STORE_SECURITY_HEADERS }
    );
  }

  const rate = await enforceUploadChunkRateLimit(getClientIp(request), {
    secret: clipboardCodeSecret,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many upload chunk requests. Please wait." },
      {
        status: 429,
        headers: {
          ...NO_STORE_SECURITY_HEADERS,
          "Retry-After": String(rate.retryAfterSeconds),
        },
      }
    );
  }

  const uploadId = parseUploadId(request);
  if (!uploadId) {
    return NextResponse.json(
      { error: "Invalid uploadId." },
      { status: 400, headers: NO_STORE_SECURITY_HEADERS }
    );
  }

  const uploadOffset = request.headers.get("upload-offset") ?? "0";
  if (!/^\d+$/.test(uploadOffset)) {
    return NextResponse.json(
      { error: "Invalid Upload-Offset." },
      { status: 400, headers: NO_STORE_SECURITY_HEADERS }
    );
  }

  const chunkBuffer = await request.arrayBuffer();
  if (chunkBuffer.byteLength === 0 || chunkBuffer.byteLength > MAX_CHUNK_BYTES) {
    return NextResponse.json(
      { error: "Invalid chunk size." },
      { status: 400, headers: NO_STORE_SECURITY_HEADERS }
    );
  }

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
      { error: "Resumable chunk upload failed." },
      { status: upstream.status, headers: NO_STORE_SECURITY_HEADERS }
    );
  }

  const nextOffset = upstream.headers.get("upload-offset") ?? "0";
  return NextResponse.json(
    { offset: Number(nextOffset) },
    {
      status: 200,
      headers: { ...NO_STORE_SECURITY_HEADERS, "Upload-Offset": nextOffset },
    }
  );
}
