# Registrar Service — Thunk 2 (Voucher + Enroll, MASA Stub)

## What’s here
- `POST /v1/brski/pledge/start` — issues a stub voucher (no MASA call yet).
- `POST /v1/brski/pledge/enroll` — accepts a CSR and calls PKI to issue a cert.
- `GET  /v1/devices/:id` — lightweight status for console/QA.
- Keeps your manual endpoints untouched.

## Configure
```bash
cp .env.example .env
# adjust PKI_URL, if needed