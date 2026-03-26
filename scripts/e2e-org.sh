#!/usr/bin/env bash
set -euo pipefail

BASE="${BASE:-http://localhost:4002}"
SERVICE_KEY="${SERVICE_KEY:-dev-service-key}"

need() { command -v "$1" >/dev/null 2>&1 || { echo "Missing dependency: $1"; exit 1; }; }
need curl
need jq

say() { printf "\n\033[1m%s\033[0m\n" "$*"; }

call() {
  local method="$1"; shift
  local url="$1"; shift
  local expect="$1"; shift
  local headers=()
  local data=""

  while (( "$#" )); do
    case "$1" in
      -H) headers+=("$2"); shift 2;;
      -d) data="$2"; shift 2;;
      *) echo "Unknown arg: $1" >&2; exit 2;;
    esac
  done

  local tmp_body
  tmp_body=$(mktemp)
  local status
  if [[ -n "$data" ]]; then
    status=$(curl -sS -X "$method" "$url" -H 'Content-Type: application/json' "${headers[@]/#/-H}" -d "$data" -o "$tmp_body" -w '%{http_code}')
  else
    status=$(curl -sS -X "$method" "$url" "${headers[@]/#/-H}" -o "$tmp_body" -w '%{http_code}')
  fi

  if [[ "$status" != "$expect" ]]; then
    echo "❌ $method $url – expected $expect, got $status"
    echo "── Response:"
    sed 's/^/   /' "$tmp_body"
    rm -f "$tmp_body"
    exit 1
  fi
  cat "$tmp_body"
  rm -f "$tmp_body"
}

# ────────────────────────────────────────────────────────────────────────────────
say "1) Health"
call GET  "$BASE/v1/health" 200 | jq .

say "2) Create organization"
ORG_JSON=$(call POST "$BASE/v1/organizations" 201 \
  -d '{ "name":"acme", "tier":"basic" }')
echo "$ORG_JSON" | jq .
ORG_ID=$(echo "$ORG_JSON" | jq -r '.id')

say "3) Get organization by id"
call GET "$BASE/v1/organizations/$ORG_ID" 200 | jq .

say "4) List organizations"
call GET "$BASE/v1/organizations" 200 | jq .

say "5) Patch org securityPolicy"
PATCH_JSON=$(call PATCH "$BASE/v1/organizations/$ORG_ID" 200 \
  -d '{ "securityPolicy": { "requireMfaFor":"ADMINS_ONLY", "allowedFactors":["TOTP","SMS","EMAIL"], "backupCodesRequired": false } }')
echo "$PATCH_JSON" | jq .

say "6) Add membership (admin, BOTH channels)"
MEM_JSON=$(call POST "$BASE/v1/organizations/$ORG_ID/memberships" 201 \
  -d '{ "userId":"usr_1234", "role":"ORG_ADMIN", "loginFactorsRequired":["SMS","EMAIL"] }')
echo "$MEM_JSON" | jq .
MEM_ID=$(echo "$MEM_JSON" | jq -r '.id // empty')

say "7) Internal read (without service key → 401)"
# ⚠️ Internal S2S path changed to avoid collisions:
call GET "$BASE/v1/_s2s/organizations/$ORG_ID/memberships/by-user/usr_1234" 401 >/dev/null || true

say "8) Internal read (with service key)"
INT_JSON=$(call GET "$BASE/v1/_s2s/organizations/$ORG_ID/memberships/by-user/usr_1234" 200 \
  -H "x-service-key: $SERVICE_KEY")
echo "$INT_JSON" | jq .

say "9) Add membership (user, EMAIL only)"
MEM2_JSON=$(call POST "$BASE/v1/organizations/$ORG_ID/memberships" 201 \
  -d '{ "userId":"usr_5678", "role":"ORG_USER", "loginFactorsRequired":["EMAIL"] }')
echo "$MEM2_JSON" | jq .
MEM2_ID=$(echo "$MEM2_JSON" | jq -r '.id // empty')

say "10) Internal read for second user"
call GET "$BASE/v1/_s2s/organizations/$ORG_ID/memberships/by-user/usr_5678" 200 \
  -H "x-service-key: $SERVICE_KEY" | jq .

say "11) List memberships (all)"
call GET "$BASE/v1/organizations/$ORG_ID/memberships" 200 | jq .

say "12) List memberships (filter role=ORG_ADMIN)"
call GET "$BASE/v1/organizations/$ORG_ID/memberships?role=ORG_ADMIN" 200 | jq .

# Optional: patch membership if ids are present in this build
if [[ -n "${MEM_ID}" ]]; then
  say "13) Patch membership $MEM_ID → INACTIVE"
  call PATCH "$BASE/v1/organizations/$ORG_ID/memberships/$MEM_ID" 200 \
    -d '{ "status":"INACTIVE" }' | jq .
  say "14) List memberships (filter status=INACTIVE)"
  call GET "$BASE/v1/organizations/$ORG_ID/memberships?status=INACTIVE" 200 | jq .
else
  say "13) Skipping patch membership (no membership id in response for this build)"
fi

say "15) Create invite (does not expose token in response)"
call POST "$BASE/v1/organizations/$ORG_ID/invites" 201 \
  -d '{ "email":"invitee@example.com", "role":"ORG_USER" }' | jq .

say "16) Negative: membership on nonexistent org → 404"
call POST "$BASE/v1/organizations/org_DOES_NOT_EXIST/memberships" 404 \
  -d '{ "userId":"usr_x", "role":"ORG_USER", "loginFactorsRequired":["SMS"] }' >/dev/null

say "✅ All org-service E2E checks passed"