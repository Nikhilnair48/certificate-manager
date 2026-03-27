IOT-Cert-Manager Test Plan (PoC)

Quick start

# from repo root
npm run dev           # starts all services
npm run stop          # gentle stop

To run individual services, use npm run dev:<service_name>. For more details, refer to the root package.json.

Ports (defaults):
- identity: 4000
- user: 4001
- organization: 4002
- notification: 4003
- api-gateway: 4004
- pki: 4010
- registrar: 4011

Service-to-service key: dev-service-key (override via SERVICE_KEY)

⸻

Layer 0 — Smoke checks (all services up)
- GET /v1/health on each service should return { ok: true }
- curl -s http://localhost:4011/v1/health (registrar)
- curl -s http://localhost:4010/v1/health (pki)
- similarly for user/org/identity/notify/gateway

⸻

Flow 1 — Organization lifecycle (superadmin/admin/user roles)

We validate org creation and membership via the organization-service. Identity/auth wiring for end-user login is tracked as a gap below.

	1.	Create an org
```bash
curl -s -X POST http://localhost:4002/v1/organizations \
  -H 'content-type: application/json' \
  -d '{"name":"Acme Corp"}' | jq .
# capture .id as ORG_ID
```
	2.	Create a user (via user-service)
```bash
curl -s -X POST http://localhost:4001/v1/users \
  -H 'content-type: application/json' \
  -d '{"email":"test@example.com","name":"test Doe"}' | jq .
# capture .id as USER_ID
```
	3.	Invite user to org (admin role)
```bash
curl -s -X POST http://localhost:4002/v1/organizations/$ORG_ID/invites \
  -H 'content-type: application/json' \
  -d '{"email":"test@example.com","role":"admin"}' | jq .
# capture .token as INVITE_TOKEN
```
	4.	Accept invite
(For PoC we accept with a known user id; later we’ll wire identity-service to enforce auth.)
```bash
curl -s -X POST http://localhost:4002/v1/invites/$INVITE_TOKEN/accept \
  -H 'content-type: application/json' \
  -d '{"userId":"'$USER_ID'"}' | jq .
```
	5.	Verify membership
```bash
curl -s http://localhost:4002/v1/organizations/$ORG_ID/memberships | jq .
```
Pass if membership shows test@example.com with admin role.

⸻

Flow 2 — Users & Auth
- What we test now: user records exist (create, lookup, patch).
- Gap: actual login/TOTP/session issuance via identity-service (not fully exercised here). Until that’s wired, S2S calls (like registrar→pki) use x-service-key.

Examples:
# Lookup by email
```bash
curl -s -X POST http://localhost:4001/v1/users/lookup \
  -H 'content-type: application/json' \
  -d '{"email":"test@example.com"}' | jq .
```

# Patch user metadata
```bash
curl -s -X PATCH http://localhost:4001/v1/users/$USER_ID \
  -H 'content-type: application/json' \
  -d '{"name":"test Q. Doe"}' | jq .
```
⸻

Flow 3 — Device onboarding (Manual CSR fallback)

3A) Single device

# Create key + CSR
openssl genrsa -out device.key 2048
cat > req.cnf <<'EOF'
[ req ]
default_bits       = 2048
prompt             = no
default_md         = sha256
req_extensions     = req_ext
distinguished_name = dn
[ dn ]
CN = device:dev123
O  = org_demo
[ req_ext ]
subjectAltName = @alt_names
[ alt_names ]
URI.1 = urn:device:dev123
EOF
openssl req -new -key device.key -out device.csr -config req.cnf

# Issue via registrar (manual path → PKI)
```bash
curl -s http://localhost:4011/v1/manual/issue \
  -H 'x-service-key: dev-service-key' \
  -H 'content-type: application/json' \
  -d '{ "orgId":"org_demo","deviceId":"dev123","csrPem":"'"$(awk 'BEGIN{ORS="\\n"}{print}' device.csr)"'" }' \
  | tee cert.json
jq -r .certPem  cert.json > device.crt
jq -r .chainPem cert.json > chain.pem
```

# (Optional) split chain for verify
```bash
awk 'BEGIN{n=0}/-----BEGIN CERTIFICATE-----/{n++}{print > (n==1?"intermediate.pem":"root.pem")}' chain.pem
```
# Verify chain (be aware: if PKI restarted, CA changed → verification may fail)
```bash
openssl verify -CAfile root.pem -untrusted intermediate.pem device.crt
```
# Revoke & check CRL
```bash
SERIAL=$(jq -r .meta.serial cert.json)
curl -s http://localhost:4011/v1/manual/revoke \
  -H 'x-service-key: dev-service-key' \
  -H 'content-type: application/json' \
  -d '{"serial":"'"$SERIAL"'"}'
```
```bash
curl -s http://localhost:4010/v1/crl.json | jq .
```
3B) Bulk CSV → ZIP

# Prepare CSV with Base64 CSR
{
  echo "device_id,org_id,csr_b64"
  printf "dev123,org_demo,"; base64 < device.csr | tr -d '\n'; echo
} > batch.csv

```bash
curl -s -X POST "http://localhost:4011/v1/manual/bulk/issue" \
  -H "x-service-key: dev-service-key" \
  -F "csv=@batch.csv;type=text/csv" \
  --output cert-bundle.zip
```

```bash
unzip -l cert-bundle.zip
unzip -p cert-bundle.zip results.csv
```
Pass if ZIP contains dev123/device.crt, dev123/chain.pem, and results.csv shows ISSUED.

⸻

Flow 4 — Device onboarding (Automated BRSKI/EST, MASA stub)

For PoC we simulate voucher issuance (MASA stub) and then enroll via registrar.

# Start voucher flow
```bash
curl -s http://localhost:4011/v1/brski/pledge/start \
  -H 'content-type: application/json' \
  -d '{ "pledgeId":"dev123" }' | tee start.json
SESSION=$(jq -r .sessionId start.json)
```
# New device key/CSR
```bash
openssl genrsa -out device.key 2048
openssl req -new -key device.key -out device.csr -config req.cnf
```

# Enroll with CSR
```bash
curl -s http://localhost:4011/v1/brski/pledge/enroll \
  -H 'content-type: application/json' \
  -d '{ "sessionId":"'"$SESSION"'", "csrPem":"'"$(awk 'BEGIN{ORS="\\n"}{print}' device.csr)"'" }' \
  | tee cert.json
```
# (Optional) verify as in 3A

Pass if cert is returned and (when mTLS is later enforced at the gateway) the first mTLS counts as “first-seen/Active”.

⸻

Negative / robustness checks
- Missing/invalid service key on registrar /v1/manual/* → 403
- Invalid CSR (garbled base64 or wrong PEM) → 400
- Duplicate device_id in a single CSV → row marked SKIPPED_DUPLICATE
- Oversized CSV (beyond BULK_MAX_BYTES or row cap) → 413 / clear error
- Re-issue then verify with a chain fetched before PKI restart → verify fails (expected); fetch /v1/chain.pem again

⸻

Postman (optional)
- Import “IoT Cert Manager (Local)” collection + environment (kept append-only).
- Run folders:
	1.	Organization → create, invite, accept
	2.	Users → create, lookup
	3.	PKI → issue/revoke, CRL
	4.	Registrar → manual issue/revoke, bulk issue, BRSKI start/enroll

⸻

Known gaps
- Gateway mTLS enforcement: assumed for “first-seen/Active”; currently not verified in tests.
- MASA: stubbed; replace with real manufacturer service later.
- Bulk route “polish”: advanced ZIP naming/dup-detection/sanitization improvements in progress.
- Renewal: EST re-enroll flow not covered in tests.
- Persistence: PKI CA is ephemeral in dev; restarting PKI invalidates old chains (OK for PoC).
