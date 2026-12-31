import { NextRequest, NextResponse } from "next/server";
import { extractClientIp } from "@/lib/sanitize";

const MAX_BODY_BYTES = 16 * 1024;
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_REQUESTS = 60;
const RATE_MAX_TRACKED_IPS = 2000;

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

const REDACTED_HEADERS = new Set(["cookie", "authorization", "proxy-authorization"]);

type AllowedMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

// Separate, looser limiter for the interactive lab (contact has its own 5/15min budget).
const labRequestLog = new Map<string, number[]>();

function checkLabRateLimit(ip: string): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const windowStart = now - RATE_WINDOW_MS;

  if (labRequestLog.size >= RATE_MAX_TRACKED_IPS) {
    for (const [key, timestamps] of labRequestLog.entries()) {
      const fresh = timestamps.filter((ts) => ts > windowStart);
      if (fresh.length === 0) labRequestLog.delete(key);
      else labRequestLog.set(key, fresh);
    }
    while (labRequestLog.size >= RATE_MAX_TRACKED_IPS) {
      const oldest = labRequestLog.keys().next().value;
      if (oldest === undefined) break;
      labRequestLog.delete(oldest);
    }
  }

  const active = (labRequestLog.get(ip) ?? []).filter((ts) => ts > windowStart);
  if (active.length >= RATE_MAX_REQUESTS) {
    const oldest = active[0] ?? now;
    labRequestLog.set(ip, active);
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil(Math.max(1000, oldest + RATE_WINDOW_MS - now) / 1000),
    };
  }

  active.push(now);
  labRequestLog.set(ip, active);
  return { allowed: true, retryAfterSeconds: 0 };
}

function isSameOriginRequest(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;

  const expectedHost = (
    request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? ""
  )
    .split(",")[0]
    ?.trim();
  if (!expectedHost) return false;

  try {
    const originUrl = new URL(origin);
    if (originUrl.host !== expectedHost) return false;
    const forwardedProto = request.headers
      .get("x-forwarded-proto")
      ?.split(",")[0]
      ?.trim();
    if (forwardedProto && originUrl.protocol !== `${forwardedProto}:`) return false;
    return true;
  } catch {
    return false;
  }
}

type BodyReadResult =
  | { ok: true; text: string; bytes: number }
  | { ok: false; reason: "too_large" | "unreadable" };

async function readLimitedBody(request: NextRequest): Promise<BodyReadResult> {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return { ok: false, reason: "too_large" };
  }
  if (!request.body) return { ok: true, text: "", bytes: 0 };

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel();
        return { ok: false, reason: "too_large" };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, reason: "unreadable" };
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return { ok: true, text: new TextDecoder().decode(combined), bytes: total };
}

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
) {
  return NextResponse.json(body, {
    status,
    headers: { ...NO_STORE_HEADERS, ...extraHeaders },
  });
}

async function handleEcho(request: NextRequest, method: AllowedMethod) {
  if (!isSameOriginRequest(request)) {
    return jsonResponse(
      { ok: false, error: "Cross-origin requests are not allowed for this lab endpoint." },
      403
    );
  }

  const rateLimit = checkLabRateLimit(extractClientIp(request.headers));
  if (!rateLimit.allowed) {
    return jsonResponse(
      { ok: false, error: "Too many lab requests. Please slow down for a moment." },
      429,
      { "Retry-After": String(rateLimit.retryAfterSeconds) }
    );
  }

  const contentType = request.headers.get("content-type") ?? "";
  const isJsonContentType = /^application\/json(?:\s*;|$)/i.test(contentType);
  const declaresBody =
    (Boolean(request.headers.get("content-length")) &&
      request.headers.get("content-length") !== "0") ||
    Boolean(request.headers.get("transfer-encoding"));

  if (declaresBody && !isJsonContentType) {
    return jsonResponse(
      { ok: false, error: "Request bodies must use Content-Type: application/json." },
      415
    );
  }

  const bodyResult = await readLimitedBody(request);
  if (!bodyResult.ok) {
    if (bodyResult.reason === "too_large") {
      return jsonResponse({ ok: false, error: "Request body exceeds the 16 KB limit." }, 413);
    }
    return jsonResponse({ ok: false, error: "Unable to read request body." }, 400);
  }

  let parsedBody: unknown = null;
  const hasTextBody = bodyResult.text.trim().length > 0;
  if (hasTextBody) {
    if (!isJsonContentType) {
      return jsonResponse(
        { ok: false, error: "Request bodies must use Content-Type: application/json." },
        415
      );
    }
    try {
      parsedBody = JSON.parse(bodyResult.text);
    } catch {
      return jsonResponse({ ok: false, error: "Request body is not valid JSON." }, 400);
    }
  }

  const headers: Record<string, string> = {};
  request.headers.forEach((value, key) => {
    headers[key] = REDACTED_HEADERS.has(key.toLowerCase()) ? "[redacted]" : value;
  });

  return jsonResponse(
    {
      ok: true,
      echo: {
        method,
        path: `${request.nextUrl.pathname}${request.nextUrl.search}`,
        receivedAt: new Date().toISOString(),
        headers,
        body: parsedBody,
        bodyBytes: bodyResult.bytes,
      },
    },
    200,
    { "X-Echo-Method": method }
  );
}

export async function GET(request: NextRequest) {
  return handleEcho(request, "GET");
}

export async function POST(request: NextRequest) {
  return handleEcho(request, "POST");
}

export async function PUT(request: NextRequest) {
  return handleEcho(request, "PUT");
}

export async function PATCH(request: NextRequest) {
  return handleEcho(request, "PATCH");
}

export async function DELETE(request: NextRequest) {
  return handleEcho(request, "DELETE");
}
