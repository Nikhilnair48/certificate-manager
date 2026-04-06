import { promises as fs } from "node:fs";
import * as path from "node:path";
import { randomBytes } from "node:crypto";

export type StubOrderState = "PENDING_DCV" | "VERIFIED" | "ISSUED" | "CANCELLED" | "REVOKED";

export interface StubDcv {
  method: "HTTP";
  domain: string;
  filename: string;
  content: string;
  expiresAt: string;      // ISO
}

export interface StubOrder {
  orderNumber: string;
  domain: string;
  csrPem: string;
  state: StubOrderState;
  createdAt: string;      // ISO
  dcv: StubDcv;
  certPem?: string;
  chainPem?: string;
}

export interface StubStore {
  orders: Record<string, StubOrder>;
}

export class FileStore {
  private readonly dir: string;
  private readonly file: string;

  constructor(baseDir: string) {
    this.dir = path.join(baseDir, "emsign-stub");
    this.file = path.join(this.dir, "orders.json");
  }

  async init(): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true });
    try { await fs.access(this.file); }
    catch { await this.save({ orders: {} }); }
  }

  async load(): Promise<StubStore> {
    const raw = await fs.readFile(this.file, "utf8");
    return JSON.parse(raw) as StubStore;
  }

  async save(store: StubStore): Promise<void> {
    const tmp = this.file + ".tmp";
    await fs.writeFile(tmp, JSON.stringify(store, null, 2), "utf8");
    await fs.rename(tmp, this.file);
  }

  async with<R>(fn: (s: StubStore) => R | Promise<R>): Promise<R> {
    const s = await this.load();
    const out = await fn(s);
    await this.save(s);
    return out;
  }

  static newOrderNumber(): string {
    return `STB-${randomBytes(4).toString("hex")}`;
  }
}