import test from "node:test";
import assert from "node:assert/strict";

const ECHO_PATH = "/api/lab/echo";
const MAX_BODY_BYTES = 16 * 1024;

function isAllowedTarget(rawUrl, origin = "https://alex-shrestha-portfolio.vercel.app") {
  try {
    const parsed = new URL(rawUrl, origin);
    return parsed.origin === origin && parsed.pathname === ECHO_PATH;
  } catch {
    return false;
  }
}

test("accepts same-origin echo path", () => {
  assert.equal(isAllowedTarget("/api/lab/echo"), true);
  assert.equal(isAllowedTarget("/api/lab/echo?foo=bar"), true);
});

test("rejects external or arbitrary paths", () => {
  assert.equal(isAllowedTarget("https://example.com/api/lab/echo"), false);
  assert.equal(isAllowedTarget("/api/contact"), false);
  assert.equal(isAllowedTarget("javascript:alert(1)"), false);
});

test("body byte cap constant is 16 KB", () => {
  assert.equal(MAX_BODY_BYTES, 16384);
});
