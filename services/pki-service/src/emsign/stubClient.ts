/**
 * Stub emSign client for demos (EMSIGN_MODE=stub).
 * - Persists orders to <CA_DATA_DIR>/emsign-stub/orders.json
 * - Creates a demo CA (if missing) under the same folder
 * - Signs incoming CSR on finalize using openssl
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { FileStore, StubOrder, StubDcv } from "./store.js";

function delay(ms: number) { return new Promise(res => setTimeout(res, ms)); }
function nowIso() { return new Date().toISOString(); }

async function sh(cmd: string, args: string[], cwd?: string): Promise<{stdout:string,stderr:string}> {
  return new Promise((resolve, reject) => {
    const p = execFile(cmd, args, { cwd }, (err, stdout, stderr) => {
      if (err) return reject(Object.assign(err, { stdout, stderr }));
      resolve({ stdout: String(stdout), stderr: String(stderr) });
    });
  });
}

export interface StubOptions {
  dataDir: string;          // typically CA_DATA_DIR
  issuerCn: string;         // e.g. "Sandrit Demo CA"
  validDays: number;        // cert validity for demo certs
  latencyMs: number;        // artificial latency per call
}

export class StubEmsignClient {
  private readonly store: FileStore;
  private readonly caDir: string;
  private readonly caKey: string;
  private readonly caCrt: string;

  constructor(private readonly opt: StubOptions) {
    this.store = new FileStore(opt.dataDir);
    this.caDir = path.join(opt.dataDir, "emsign-stub");
    this.caKey = path.join(this.caDir, "demo-ca.key");
    this.caCrt = path.join(this.caDir, "demo-ca.crt");
  }

  // ---------- bootstrap ----------
  private async init(): Promise<void> {
    await this.store.init();
    await fs.mkdir(this.caDir, { recursive: true });
    // ensure CA exists
    try {
      await fs.access(this.caKey);
      await fs.access(this.caCrt);
    } catch {
      // Create a simple self-signed CA for demo use
      // NOTE: requires `openssl` to be installed (which you already use for CSRs).
      await sh("openssl", ["genrsa", "-out", this.caKey, "2048"]);
      await sh("openssl", [
        "req", "-x509", "-new", "-nodes",
        "-key", this.caKey,
        "-sha256",
        "-days", "3650",
        "-subj", `/CN=${this.opt.issuerCn}`,
        "-out", this.caCrt,
      ]);
    }
  }

  // ---------- emSign-like surface ----------

  async validateCredentials() {
    await this.init(); await delay(this.opt.latencyMs);
    return { meta: { status: "1", message: "ok (stub)" } };
  }

  async generateOrderSSL(payload: any) {
    await this.init(); await delay(this.opt.latencyMs);
    const domain = String(payload?.domain || payload?.fqdn || "");
    const csrPem = String(payload?.csrPem || payload?.csr || "");
    if (!domain || !csrPem) {
      return { meta: { status: "0", errorCode: "STB-400", errorMessage: "domain/csrPem required" } };
    }

    const orderNumber = FileStore.newOrderNumber();
    const dcv: StubDcv = {
      method: "HTTP",
      domain,
      filename: `${orderNumber}.txt`,
      content: `sandrit-verify-${randomBytes(8).toString("hex")}`,
      expiresAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
    };

    await this.store.with((s) => {
      s.orders[orderNumber] = {
        orderNumber,
        domain,
        csrPem,
        state: "PENDING_DCV",
        createdAt: nowIso(),
        dcv,
      } as StubOrder;
      return null;
    });

    return { meta: { status: "1" }, orderNumber };
  }

  async getDcv(orderNumber: string) {
    await this.init(); await delay(this.opt.latencyMs);
    const ord = (await this.store.load()).orders[orderNumber];
    if (!ord) return { meta: { status: "0", errorCode: "STB-404", errorMessage: "order not found" } };
    return {
      meta: { status: "1" },
      dcvList: [{
        domain: ord.dcv.domain,
        method: ord.dcv.method,
        filename: ord.dcv.filename,
        content: ord.dcv.content,
        expiresAt: ord.dcv.expiresAt,
      }],
    };
  }

  async verifyDcv(orderNumber: string, _token: unknown) {
    await this.init(); await delay(this.opt.latencyMs);
    await this.store.with((s) => {
      const ord = s.orders[orderNumber];
      if (!ord) throw new Error("order not found");
      // Light check only; your route ensures the DCV file is served.
      ord.state = "VERIFIED";
      return null;
    });
    return { meta: { status: "1" }, verified: true };
  }

  async trackOrder(orderNumber: string) {
    await this.init(); await delay(this.opt.latencyMs);
    const ord = (await this.store.load()).orders[orderNumber];
    if (!ord) return { meta: { status: "0", errorCode: "STB-404", errorMessage: "order not found" } };
    return { meta: { status: "1" }, state: ord.state, lastUpdate: nowIso() };
  }

  async getCertificate(orderNumber: string) {
    await this.init(); await delay(this.opt.latencyMs);
    let certPem: string | undefined;

    await this.store.with(async (s) => {
      const ord = s.orders[orderNumber];
      if (!ord) throw new Error("order not found");
      if (ord.state !== "VERIFIED" && ord.state !== "ISSUED") {
        // proceed anyway for demo, but you can enforce "VERIFIED" if you prefer
      }

      if (!ord.certPem) {
        // Write CSR to a temp file and sign it with our demo CA
        const tmpDir = path.join(this.caDir, "tmp");
        await fs.mkdir(tmpDir, { recursive: true });
        const csrPath = path.join(tmpDir, `${orderNumber}.csr`);
        const crtPath = path.join(tmpDir, `${orderNumber}.crt`);
        await fs.writeFile(csrPath, ord.csrPem, "utf8");

        // Sign CSR -> leaf cert
        await sh("openssl", [
          "x509", "-req",
          "-in", csrPath,
          "-CA", this.caCrt,
          "-CAkey", this.caKey,
          "-CAcreateserial",
          "-out", crtPath,
          "-days", String(this.opt.validDays),
          "-sha256",
        ]);

        ord.certPem = await fs.readFile(crtPath, "utf8");
        ord.chainPem = await fs.readFile(this.caCrt, "utf8");
        ord.state = "ISSUED";
      }

      certPem = ord.certPem;
      return null;
    });

    return { meta: { status: "1" }, certPem, chainPem: await fs.readFile(this.caCrt, "utf8") };
  }

  async cancelOrder(orderNumber: string) {
    await this.init(); await delay(this.opt.latencyMs);
    await this.store.with((s) => {
      const ord = s.orders[orderNumber];
      if (ord) ord.state = "CANCELLED";
      return null;
    });
    return { meta: { status: "1" } };
  }

  async revokeOrder(orderNumber: string, _reason?: string) {
    await this.init(); await delay(this.opt.latencyMs);
    await this.store.with((s) => {
      const ord = s.orders[orderNumber];
      if (ord) ord.state = "REVOKED";
      return null;
    });
    return { meta: { status: "1" } };
  }
}