// Tiny IAM client for S2S calls.
export class IAMClient {
  private base: string;
  private key: string;

  constructor(opts?: { baseUrl?: string; serviceKey?: string }) {
    this.base = (opts?.baseUrl ?? process.env.IAM_BASE ?? "").replace(/\/+$/, "");
    this.key = opts?.serviceKey ?? process.env.SERVICE_KEY ?? "";
    if (!this.base) throw new Error("IAMClient: IAM_BASE is not configured");
    if (!this.key) throw new Error("IAMClient: SERVICE_KEY is not configured");
  }

  /**
   * GET /v1_s2s/organizations/:orgId/effective-permissions/:userId
   */
  async getEffectivePermissions(orgId: string, userId: string): Promise<string[]> {
    const url = `${this.base}/v1/_s2s/organizations/${encodeURIComponent(orgId)}` +
                `/effective-permissions/${encodeURIComponent(userId)}`;
    const res = await fetch(url, {
      method: "GET",
      headers: {
        "accept": "application/json",
        "x-service-key": this.key,
      },
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`IAMClient: ${res.status} ${res.statusText} - ${text || "effective perms fetch failed"}`);
    }

    const data: any = await res.json().catch(() => ({}));
    // Our IAM returns: { orgId, userId, permissions: [...] }
    if (Array.isArray(data?.permissions)) return data.permissions as string[];
    return [];
  }
}