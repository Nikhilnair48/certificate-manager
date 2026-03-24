type Bucket = { count: number; resetAt: number };
const buckets = new Map<string, Bucket>();

/**
 * Sliding-window rate limit (in-memory).
 * key: unique string (e.g., "otpSend:+911234..."), limit: max events, windowMs: window size
 * returns { allowed, remaining, resetMs }
 */
export function rateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || now >= b.resetAt) {
    b = { count: 0, resetAt: now + windowMs };
    buckets.set(key, b);
  }
  const allowed = b.count < limit;
  if (allowed) b.count += 1;
  const remaining = Math.max(0, limit - b.count);
  const resetMs = Math.max(0, b.resetAt - now);
  return { allowed, remaining, resetMs };
}

/** Clear a bucket early (e.g., after success) */
export function rateReset(key: string) { buckets.delete(key); }