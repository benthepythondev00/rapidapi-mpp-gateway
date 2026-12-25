#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${1:-http://localhost:4242}"

echo "=== 1. Free health check ==="
curl -sS "${BASE_URL}/health"
echo ""

echo "=== 2. Free OpenAPI 3.1 x-payment-info discovery ==="
curl -sS "${BASE_URL}/openapi.json" | head -n 30
echo ""

echo "=== 3. Free RapidAPI catalog ==="
curl -sS "${BASE_URL}/v1/apis" | head -n 30
echo ""

echo "=== 4. Unpaid POST triggers HTTP 402 + WWW-Authenticate: Payment ==="
curl -i -sS -X POST "${BASE_URL}/v1/apis/socialblade-scraper/call" \
  -H "Content-Type: application/json" \
  -d '{"profileUrls":[{"url":"https://www.youtube.com/@mkbhd"}],"maxProfiles":1}'
echo ""
