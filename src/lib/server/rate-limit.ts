import { createHmac } from "node:crypto";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export type ConsumeRateLimitRpc = (
  bucketKey: string,
  limit: number,
  windowSeconds: number
) => Promise<RateLimitResult>;

/**
 * Extracts a best-effort client IP from standard proxy headers for rate limiting.
 */
export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}

function hashIpForRateLimit(ip: string, secret: string): string {
  return createHmac("sha256", secret).update(ip, "utf8").digest("hex").slice(0, 32);
}

async function defaultConsumeRateLimitRpc(
  bucketKey: string,
  limit: number,
  windowSeconds: number
): Promise<RateLimitResult> {
  const { getServerClipboardEnv } = await import("@/lib/server/clipboard-security");
  const { supabaseUrl, supabaseSecretKey } = getServerClipboardEnv();

  try {
    const response = await fetch(
      `${supabaseUrl}/rest/v1/rpc/consume_rate_limit`,
      {
        method: "POST",
        headers: {
          apikey: supabaseSecretKey,
          Authorization: `Bearer ${supabaseSecretKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          p_bucket_key: bucketKey,
          p_limit: limit,
          p_window_seconds: windowSeconds,
        }),
        cache: "no-store",
      }
    );

    if (!response.ok) {
      return { allowed: false, remaining: 0, retryAfterSeconds: 30 };
    }

    const rows = (await response.json()) as Array<{
      allowed?: boolean;
      remaining?: number;
      retry_after_seconds?: number;
    }>;
    const row = rows[0];
    if (!row || typeof row.allowed !== "boolean") {
      return { allowed: false, remaining: 0, retryAfterSeconds: 30 };
    }

    return {
      allowed: row.allowed,
      remaining: typeof row.remaining === "number" ? row.remaining : 0,
      retryAfterSeconds:
        typeof row.retry_after_seconds === "number"
          ? row.retry_after_seconds
          : 0,
    };
  } catch {
    return { allowed: false, remaining: 0, retryAfterSeconds: 30 };
  }
}

export async function checkAtomicRateLimit(params: {
  action: string;
  ip: string;
  limit: number;
  windowSeconds: number;
  secret?: string;
  rpc?: ConsumeRateLimitRpc;
}): Promise<RateLimitResult> {
  const secret =
    params.secret ??
    (await import("@/lib/server/clipboard-security")).getServerClipboardEnv()
      .clipboardCodeSecret;
  const rpc = params.rpc ?? defaultConsumeRateLimitRpc;
  const ipHash = hashIpForRateLimit(params.ip, secret);
  const bucketKey = `${params.action}:${ipHash}`;
  return rpc(bucketKey, params.limit, params.windowSeconds);
}

/**
 * Two-tier brute-force protection for 6-digit code retrieval:
 * - 10 attempts per 60s
 * - 30 attempts per 900s (15 min)
 */
export async function enforceRetrieveRateLimit(
  ip: string,
  opts?: { secret?: string; rpc?: ConsumeRateLimitRpc }
): Promise<RateLimitResult> {
  const burst = await checkAtomicRateLimit({
    action: "retrieve_1m",
    ip,
    limit: 10,
    windowSeconds: 60,
    secret: opts?.secret,
    rpc: opts?.rpc,
  });
  if (!burst.allowed) return burst;

  return checkAtomicRateLimit({
    action: "retrieve_15m",
    ip,
    limit: 30,
    windowSeconds: 900,
    secret: opts?.secret,
    rpc: opts?.rpc,
  });
}

export async function enforceSendRateLimit(
  ip: string,
  opts?: { secret?: string; rpc?: ConsumeRateLimitRpc }
): Promise<RateLimitResult> {
  return checkAtomicRateLimit({
    action: "send_1m",
    ip,
    limit: 20,
    windowSeconds: 60,
    secret: opts?.secret,
    rpc: opts?.rpc,
  });
}

export async function enforceUploadChunkRateLimit(
  ip: string,
  opts?: { secret?: string; rpc?: ConsumeRateLimitRpc }
): Promise<RateLimitResult> {
  return checkAtomicRateLimit({
    action: "chunk_1m",
    ip,
    limit: 120,
    windowSeconds: 60,
    secret: opts?.secret,
    rpc: opts?.rpc,
  });
}
