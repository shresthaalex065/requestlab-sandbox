import { isIP } from "node:net";

/**
 * Escapes HTML special characters to prevent XSS or markup injection
 * inside outbound transactional email templates.
 */
export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Safely extracts a validated client IP address from standard proxy headers.
 * Falls back to a stable local identifier in development.
 */
export function extractClientIp(headers: Headers): string {
  const forwardedFor = headers.get("x-forwarded-for");
  if (forwardedFor) {
    const firstIp = forwardedFor.split(",")[0]?.trim();
    if (firstIp && isIP(firstIp) !== 0) {
      return firstIp;
    }
  }

  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp && isIP(realIp) !== 0) {
    return realIp;
  }

  return "127.0.0.1";
}
