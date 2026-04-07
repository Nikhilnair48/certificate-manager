/**
 * Crypto helpers used by device enrollment (no external deps)
 * - base64url encode/decode
 * - HMAC-SHA256 with base64url output
 * - timing-safe equality
 */
import crypto from "node:crypto";

export function b64urlEncode(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
export function b64urlDecode(s: string): Buffer {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + pad;
  return Buffer.from(b64, "base64");
}

export function randomBytes_b64url(n: number): string {
  return b64urlEncode(crypto.randomBytes(n));
}

/**
 * HMAC-SHA256(key, data) → base64url string.
 * `keyInput` may be base64url or raw bytes buffer.
 */
export function hmacSha256_b64url(keyInput: string | Buffer, data: string | Buffer): string {
  const key = typeof keyInput === "string" ? b64urlDecode(keyInput) : keyInput;
  const mac = crypto.createHmac("sha256", key).update(data).digest();
  return b64urlEncode(mac);
}

/** Constant-time equality on base64url strings */
export function timingSafeEq_b64url(a: string, b: string): boolean {
  try {
    const A = b64urlDecode(a);
    const B = b64urlDecode(b);
    if (A.length !== B.length) return false;
    return crypto.timingSafeEqual(A, B);
  } catch {
    return false;
  }
}