import crypto from "crypto";

const DEFAULT_LENGTH = 6;
const PEPPER = process.env.OTP_PEPPER || "dev-pepper";

/** Generate a numeric OTP (default 6 digits) */
export function generateOtp(length = 6) {
  let code = "";
  for (let i = 0; i < length; i++) code += crypto.randomInt(0, 10).toString();
  return code;
}

/** Hash an OTP with HMAC-SHA256 (+pepper). Store only hashes. */
export function hashOtp(code: string, salt: string = "") {
  return crypto.createHmac("sha256", PEPPER).update(`${salt}:${code}`).digest("hex");
}

/** Constant-time compare for hashes */
export function timingSafeEq(a: string, b: string) {
  const ba = Buffer.from(a), bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

/** Simple TTL helper (ms) */
export function ttlMs(minutes = Number(process.env.OTP_TTL_MINUTES || 5)) {
  return minutes * 60 * 1000;
}