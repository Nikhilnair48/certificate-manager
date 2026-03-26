#!/usr/bin/env bash
set -euo pipefail

BASE="${BASE:-http://localhost:4003}"
KEY="${SERVICE_KEY:-dev-service-key}"

need() { command -v "$1" >/dev/null 2>&1 || { echo "Missing: $1"; exit 1; }; }
need curl; need jq

say(){ printf "\n\033[1m%s\033[0m\n" "$*"; }
call(){ curl -sS -X "$1" "$2" -H "x-service-key: $KEY" -H "content-type: application/json" -d "${3:-}" ; }

say "1) Health"
curl -sS "$BASE/v1/health" | jq .

say "2) Send DEV SMS (OTP)"
call POST "$BASE/v1/notifications/sms" \
  '{"to":"+911234567890","templateId":"otp","params":{"code":"123456"}}' | jq .

say "3) Send DEV Email (OTP)"
call POST "$BASE/v1/notifications/email" \
  '{"to":"user@example.com","subject":"Your OTP","templateId":"otp","params":{"code":"123456"}}' | jq .

echo "✅ notify e2e done"