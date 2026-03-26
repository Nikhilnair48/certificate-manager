#!/usr/bin/env bash
set -euo pipefail

command -v jq >/dev/null 2>&1 || { echo "jq is required"; exit 1; }

BASE="${BASE:-http://localhost:4004}"
OTP="${OTP:-${OTP_MASTER:-000000}}"   # uses env OTP or OTP_MASTER or defaults to 000000

echo "== Create org"
ORG_JSON=$(curl -sS -X POST "$BASE/organization" \
  -H 'Content-Type: application/json' \
  -d '{ "name":"paravani", "tier":"basic" }')
echo "$ORG_JSON"
ORG_ID=$(echo "$ORG_JSON" | jq -r '._id // .id // .organizationId // empty')
if [[ -z "$ORG_ID" || "$ORG_ID" == "null" ]]; then echo "Failed to parse ORG_ID"; exit 1; fi

echo "== Create admin"
ADMIN_JSON=$(curl -sS -X POST "$BASE/admin" \
  -H 'Content-Type: application/json' \
  -d '{ "organizationId":"'"$ORG_ID"'", "email":"admin@example.com", "phone":"+911234567890" }')
echo "$ADMIN_JSON"

echo "== OTP login (request)"
REQ_JSON=$(curl -sS -X POST "$BASE/login" \
  -H 'Content-Type: application/json' \
  -d '{ "stage":"request","phone":"+911234567890","organizationId":"'"$ORG_ID"'" }')
echo "$REQ_JSON"
LOGIN_ID=$(echo "$REQ_JSON" | jq -r '.loginId // empty')
if [[ -z "$LOGIN_ID" ]]; then echo "Failed to parse loginId"; exit 1; fi

echo "== OTP login (verify) using OTP=${OTP}"
VER_JSON=$(curl -sS -X POST "$BASE/login" \
  -H 'Content-Type: application/json' \
  -d '{ "stage":"verify","loginId":"'"$LOGIN_ID"'","otp":"'"$OTP"'" }')
echo "$VER_JSON"
ACCESS_TOKEN=$(echo "$VER_JSON" | jq -r '.accessToken // empty')

AUTH_HEADER=()
if [[ -n "${ACCESS_TOKEN:-}" ]]; then AUTH_HEADER=(-H "Authorization: Bearer $ACCESS_TOKEN"); fi

echo "== Create org user"
USER_JSON=$(curl -sS -X POST "$BASE/user" \
  -H 'Content-Type: application/json' "${AUTH_HEADER[@]}" \
  -d '{ "organizationId":"'"$ORG_ID"'", "email":"user@example.com", "phone":"+919999999999" }')
echo "$USER_JSON"

echo "ORG_ID: $ORG_ID"
echo "LOGIN_ID: $LOGIN_ID"
echo "ACCESS_TOKEN: ${ACCESS_TOKEN:-<none>}"
