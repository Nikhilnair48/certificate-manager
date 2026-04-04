import { request as undiciRequest } from "undici";
import { EmsignConfig, EmsignResponse, MetaEnvelope } from "./types.js";
import { computeAuthKey, nowIso, randomTxn, redactSecrets } from "./util.js";

type HttpMethod = "GET" | "POST";
interface CallOptions {
  path: string;             // e.g. "ValidateCredentials" (no leading slash)
  body?: unknown;           // JSON-serializable
}

/**
 * Minimal, dependency-light client for emSign REST.
 * - Builds the meta envelope (ver, ts, txn, authKey)
 * - Retries idempotent calls (safe POST bodies) on 5xx or connection errors
 * - Redacts secrets in logs
 */
export class EmsignClient {
  private cfg: Required<EmsignConfig>;

  constructor(cfg: EmsignConfig) {
    if (!cfg.baseUrl.endsWith("/")) throw new Error("Emsign baseUrl must end with '/'");
    this.cfg = {
      defaultVersion: "1.0",
      fetchTimeoutMs: 20_000,
      maxRetries: 2,
      ...cfg,
    };
  }

  // ---------- Public high-level APIs we’ll need across the epic ----------

  async validateCredentials(): Promise<EmsignResponse> {
    return this.post("ValidateCredentials", {});
  }

  // Orders (subset we’ll use later, wired now so 01.3 is trivial)
  async generateOrderSSL(payload: unknown): Promise<EmsignResponse> {
    return this.post("GenerateOrderSSL", payload);
  }
  async getDcv(orderNumber: string): Promise<EmsignResponse> {
    return this.post("GetDcv", { orderNumber });
  }
  async verifyDcv(orderNumber: string, token: unknown): Promise<EmsignResponse> {
    return this.post("VerifyDcv", { orderNumber, token });
  }
  async trackOrder(orderNumber: string): Promise<EmsignResponse> {
    return this.post("TrackOrder", { orderNumber });
  }
  async getCertificate(orderNumber: string): Promise<EmsignResponse> {
    return this.post("GetCertificate", { orderNumber });
  }
  async cancelOrder(orderNumber: string): Promise<EmsignResponse> {
    return this.post("CancelOrder", { orderNumber });
  }
  async revokeOrder(orderNumber: string, reason?: string): Promise<EmsignResponse> {
    return this.post("RevokeOrder", { orderNumber, reason });
  }

  // ---------- Core call helper with meta & retries ----------

  private async post(path: string, business: unknown): Promise<EmsignResponse> {
    const meta = this.buildMeta();
    const body = { meta, ...(business && typeof business === "object" ? business : {}) };
    return this.call("POST", { path, body });
  }

  private buildMeta(): MetaEnvelope {
    const ts = nowIso();
    const txn = randomTxn();
    const authKey = computeAuthKey(this.cfg.accessKey, ts, txn);
    return {
      ver: this.cfg.defaultVersion,
      ts, txn,
      accountNumber: this.cfg.accountNumber,
      authKey,
    };
  }

  private async call<T = unknown>(method: HttpMethod, opt: CallOptions): Promise<EmsignResponse<T>> {
    const url = new URL(opt.path, this.cfg.baseUrl).toString();
    const payload = opt.body ? JSON.stringify(opt.body) : undefined;
    let lastErr: unknown;

    for (let attempt = 0; attempt <= this.cfg.maxRetries; attempt++) {
      try {
        const res = await undiciRequest(url, {
          method,
          body: payload,
          headers: { "content-type": "application/json" },
          maxRedirections: 0,
          bodyTimeout: this.cfg.fetchTimeoutMs,
          headersTimeout: this.cfg.fetchTimeoutMs,
        });

        const text = await res.body.text();
        const ok = res.statusCode >= 200 && res.statusCode < 300;
        const json = safeParseJson(text);

        if (!ok) {
          // Some endpoints return structured error in JSON; surface both forms.
          const code = (json && (json.status?.code || json.code)) || res.statusCode;
          const message = (json && (json.status?.message || (json as any).message)) || `HTTP ${res.statusCode}`;
          throw new Error(`emSign ${opt.path} failed: ${code} ${message}`);
        }
        return (json ?? ({} as any)) as EmsignResponse<T>;
      } catch (e) {
        lastErr = e;
        if (attempt < this.cfg.maxRetries) continue;
      }
    }

    // Final failure
    const redacted = redactSecrets(String(opt.body ?? ""));
    throw new Error(`emSign call ${opt.path} failed after retries. payload=${redacted} err=${String(lastErr)}`);
  }
}

function safeParseJson(s: string) {
  try { return JSON.parse(s); } catch { return undefined; }
}