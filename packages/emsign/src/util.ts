import crypto from "node:crypto";

export function nowIso(): string {
  // Use compact ISO without milliseconds to match common API expectations
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function randomTxn(): string {
  // 16 hex chars is enough uniqueness for our demo
  return crypto.randomBytes(8).toString("hex");
}

export function computeAuthKey(accessKey: string, ts: string, txn: string): string {
  // Per collection semantics: SHA256(accessKey + ts + txn), lowercase hex
  return crypto.createHash("sha256").update(accessKey + ts + txn, "utf8").digest("hex");
}

// Lightweight redactor for logs
export function redactSecrets(s: string): string {
  return s
    .replace(/(accessKey|authKey|authorization)["']?\s*[:=]\s*["'][^"']+["']/gi, '$1:"***"')
    .replace(/[A-Fa-f0-9]{32,}/g, (m) => (m.length >= 32 ? "***" : m));
}