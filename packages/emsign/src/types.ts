// Basic types we actually use for PoC (expand later if needed)
export type EmsignEnv = "sandbox" | "prod";

export interface EmsignConfig {
  baseUrl: string;         // Must end with a trailing slash, e.g. https://.../api/
  accountNumber: string;   // From CERTInext (Accounts > details)
  accessKey: string;       // REST Access Key (keep secret)
  // Optional overrides mainly for tests
  defaultVersion?: string; // meta.ver, default "1.0"
  fetchTimeoutMs?: number; // default 20_000
  maxRetries?: number;     // default 2 (idempotent GET/POST with safe bodies)
}

export interface MetaEnvelope {
  ver: string;   // "1.0"
  ts: string;    // timestamp used in authKey calculation
  txn: string;   // unique client txn id used in authKey calculation
  accountNumber: string;
  authKey: string; // SHA256(accessKey + ts + txn) in hex
}

// Vanilla response envelope shape observed across endpoints
export interface EmsignResponse<T = unknown> {
  meta?: Record<string, unknown>;
  status?: { code?: string; message?: string } | string;
  result?: T;
  // Some endpoints respond flat; we keep it typed as unknown and pass through
  [k: string]: unknown;
}

// Minimal request shapes we’ll reuse
export interface ValidateCredentialsReq {}