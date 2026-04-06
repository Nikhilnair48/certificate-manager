// services/pki-service/src/emsign/factory.ts
/**
 * Factory that returns an emSign-compatible client.
 * - EMSIGN_MODE=live (default)  -> use real @app/emsign client
 * - EMSIGN_MODE=stub            -> use local stub for demos
 *
 * This version is CJS-friendly (no import.meta.url).
 */
import path from "node:path";
import { EmsignClient } from "@app/emsign";
import { StubEmsignClient } from "./stubClient.js";

export function createEmSignClient() {
  const mode = String(process.env.EMSIGN_MODE || "live").toLowerCase();

  if (mode === "stub") {
    // Prefer explicit CA_DATA_DIR; otherwise persist under <service_cwd>/data
    const baseDir =
      process.env.CA_DATA_DIR ||
      path.resolve(process.cwd(), "data");

    return new StubEmsignClient({
      dataDir: baseDir,                                  // persisted under <baseDir>/emsign-stub/*
      issuerCn: process.env.STUB_ISSUER_CN || "Sandrit Demo CA",
      validDays: Number(process.env.STUB_CERT_VALID_DAYS || 90),
      latencyMs: Number(process.env.STUB_LATENCY_MS || 250),
    });
  }

  // default: live REST client (env must be set)
  return new EmsignClient({
    baseUrl: process.env.EMSIGN_BASE_URL!,
    accountNumber: process.env.EMSIGN_ACCOUNT_NUMBER!,
    accessKey: process.env.EMSIGN_ACCESS_KEY!,
  });
}