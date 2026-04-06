/**
 * Smoke test for emSign (eMudhra) REST credentials.
 * Usage:
 *   # load your .env first (however you prefer)
 *   export EMSIGN_BASE_URL="https://sandbox-emsignapi.emudhra.net/emSignHub-API/"
 *   export EMSIGN_ACCOUNT_NUMBER="41105684656"
 *   export EMSIGN_ACCESS_KEY="5a1d43b0902f457d86c1749307b5b003"
 *   npx ts-node scripts/emsign-validate-creds.ts
 */

import { EmsignClient } from "../packages/emsign/src/client.ts"
// import { EmsignClient } from "@app/emsign";

// Tiny helper to enforce required env vars
function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v || !v.trim()) throw new Error(`Missing environment variable: ${name}`);
  return v.trim();
}

async function main() {
  const baseUrl       = requireEnv("EMSIGN_BASE_URL");
  const accountNumber = requireEnv("EMSIGN_ACCOUNT_NUMBER");
  const accessKey     = requireEnv("EMSIGN_ACCESS_KEY");
  console.log({ baseUrl, accountNumber, accessKey });
  const client = new EmsignClient({ baseUrl, accountNumber, accessKey });

  const res = await client.validateCredentials();
  console.log(JSON.stringify(res, null, 2));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});