# emSign (eMudhra) REST Client — Story 01.1

This package provides a minimal, dependency-light client to call **emSign / CERTInext** REST endpoints.
It builds the `meta` envelope (version, timestamp, txn, accountNumber, authKey), signs requests, retries safe calls,
and redacts secrets in logs. It’s designed for our PoC and will be reused by later stories (REST issuance and order tracking).

> **Scope of this story (01.1):**
> - Add a tiny client library (`packages/emsign/`) and a smoke-check script to validate credentials.
> - No changes to existing services, DB, or gateway yet.

---

## Repo Layout (added by this story)

```
/packages/emsign/
  README.md
  client.ts          # HTTP wrapper + high-level methods (ValidateCredentials, GenerateOrderSSL, ...)
  types.ts
  util.ts
/scripts/
  emsign-validate0creds.ts  # smoke check (ValidateCredentials)
.env.sample
```

---

## Environment variables (server-only)

Create `.env` on your server (do **not** commit real values). For convenience, an `.env.sample` is provided alongside.

```
# REST (CERTInext)
EMSIGN_BASE_URL=https://sandbox-emsignapi.emudhra.net/emSignHub-API/
EMSIGN_ACCOUNT_NUMBER=<YOUR_ACCOUNT_NUMBER>
EMSIGN_ACCESS_KEY=<YOUR_REST_ACCESS_KEY>

# ACME EAB (used in later story 01.2)
EMSIGN_EAB_KID=<YOUR_EAB_KEY_ID>
EMSIGN_EAB_HMAC=<YOUR_EAB_MAC_KEY>
```

**Where to find values**
- `EMSIGN_BASE_URL` — for sandbox use: `https://sandbox-emsignapi.emudhra.net/emSignHub-API/` (trailing slash required).
- `EMSIGN_ACCOUNT_NUMBER` — visible in CERTInext under your Account / Organization profile.
- `EMSIGN_ACCESS_KEY` — from CERTInext **APIs → REST APIs** (the “Access Key” column for your API key).
- `EMSIGN_EAB_KID` & `EMSIGN_EAB_HMAC` — from CERTInext **APIs → ACME APIs** (used in Story 01.2).

---

## Install

From the repository root:

```bash
# Add undici explicitly (Node 18+ includes it, but we pin a version for predictability)
npm i -w packages/emsign undici

# or: pnpm -F packages/emsign add undici
# or: yarn workspace packages/emsign add undici
```

---

## Smoke test: Validate credentials

Export the env vars (or use a dotenv runner), then run:

```bash
npx ts-node scripts/emsign-validate0creds.ts
```

**Expected:** A JSON response confirming credentials (or a clear error with redacted secrets).

---

## Security Notes

- Keep `.env` off version control; treat your **Access Key** and **EAB keys** as passwords.
- The client redacts `accessKey`/`authKey` in error logs.
- This story adds no changes to application services, DB, or gateway; it’s safe to deploy independently.
