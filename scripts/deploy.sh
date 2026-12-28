#!/usr/bin/env bash
#
# Deploy MyeloTrack to Cloud Run — first deploy and every manual one after.
# Builds the image from the repo Dockerfile via Cloud Build and rolls out a new
# revision. Run scripts/setup-gcp.sh first (APIs, bucket, secrets).
#
# Sign-in is a passkey or an email + password. Passkeys (WebAuthn) bind credentials to an exact origin, so the service
# needs to know its own public host. Sign-in is ALWAYS on (the server refuses
# to start in production without it):
#   • DOMAIN set        → use https://$DOMAIN
#   • else service URL  → reuse the existing *.run.app host
#   • else (very first) → deploy PRIVATE (no public access), read the new URL,
#                          bind passkeys to it, then open public access.
#
# Public access turns off Cloud Run's invoker IAM check rather than granting
# allUsers, which organization policies (domain restricted sharing) often
# block. The app's own sign-in still guards every health-data route.
#
# Usage:
#   PROJECT_ID=<your-project> REGION=us-east1 [DOMAIN=app.example.com] \
#     [ALLOW_SIGNUP=false] [ASK_ENABLED=true] bash scripts/deploy.sh
set -euo pipefail

PROJECT_ID="${PROJECT_ID:?set PROJECT_ID to your Google Cloud project id}"
REGION="${REGION:-us-east1}"
SERVICE="${SERVICE:-myelotrack}"
NETWORK="${NETWORK:-myelotrack-vpc}"
SUBNET="${SUBNET:-myelotrack-run}"
DOMAIN="${DOMAIN:-}"
# Set ALLOW_SIGNUP=false after you have created your account(s). Left unset,
# a redeploy keeps the live service's current value (open on the first deploy).
ALLOW_SIGNUP="${ALLOW_SIGNUP:-}"
# "Ask your results" (Claude on Vertex AI). Run scripts/enable-ask.sh once,
# then deploy with ASK_ENABLED=true. Left unset, a redeploy keeps the live value.
ASK_ENABLED="${ASK_ENABLED:-}"

existing_url() {
  gcloud run services describe "$SERVICE" \
    --project="$PROJECT_ID" --region="$REGION" \
    --format='value(status.url)' 2>/dev/null || true
}

origin_env() {
  local host="$1"
  echo "RP_ID=$host,RP_ORIGIN=https://$host,APP_URL=https://$host,CORS_ORIGINS=https://$host"
}

HOST=""
if [ -n "$DOMAIN" ]; then
  HOST="$DOMAIN"
else
  URL="$(existing_url)"
  HOST="${URL#https://}"
fi

# The live service's value for an env var ("" when unset or not deployed yet).
current_env() {
  gcloud run services describe "$SERVICE" \
    --project="$PROJECT_ID" --region="$REGION" \
    --format=json 2>/dev/null | python3 -c '
import json, sys
try:
    envs = json.load(sys.stdin)["spec"]["template"]["spec"]["containers"][0].get("env", [])
    print(next((e.get("value", "") for e in envs if e["name"] == sys.argv[1]), ""))
except Exception:
    print("")
' "$1" || true
}

if [ -z "$ALLOW_SIGNUP" ]; then
  ALLOW_SIGNUP="$(current_env ALLOW_SIGNUP)"
  ALLOW_SIGNUP="${ALLOW_SIGNUP:-true}"
fi
if [ -z "$ASK_ENABLED" ]; then
  ASK_ENABLED="$(current_env ASK_ENABLED)"
  ASK_ENABLED="${ASK_ENABLED:-false}"
fi
echo "▸ Ask your results (Claude on Vertex AI): ASK_ENABLED=$ASK_ENABLED"
echo "▸ New-account sign-up: ALLOW_SIGNUP=$ALLOW_SIGNUP"

BUCKET="${BUCKET:-${PROJECT_ID}-pallor}"
ENV="DATA_BACKEND=postgres,STORAGE_BACKEND=gcs,STORAGE_BUCKET=$BUCKET"
ENV="$ENV,AUTH_REQUIRED=true,ALLOW_SIGNUP=$ALLOW_SIGNUP,RP_NAME=MyeloTrack"
ENV="$ENV,ASK_ENABLED=$ASK_ENABLED,VERTEX_PROJECT_ID=$PROJECT_ID,VERTEX_REGION=global"

if [ -n "$HOST" ]; then
  echo "▸ Deploying with passkeys bound to: https://$HOST"
  ENV="$ENV,$(origin_env "$HOST")"
  ACCESS="--no-invoker-iam-check"
else
  echo "▸ First deploy: no public host yet. Deploying private, then binding passkeys."
  ENV="$ENV,RP_ID=localhost,RP_ORIGIN=https://localhost"
  ACCESS="--invoker-iam-check"
fi

SECRETS="DATABASE_URL=DATABASE_URL:latest,FIELD_ENCRYPTION_KEY=FIELD_ENCRYPTION_KEY:latest,SESSION_SECRET=SESSION_SECRET:latest"
# Google Cloud Identity Platform sign-in, once scripts/enable-identity.sh has
# stored its API key. Without it, passwords stay in the app's own database.
if gcloud secrets versions access latest --secret=IDENTITY_PLATFORM_API_KEY \
  --project="$PROJECT_ID" >/dev/null 2>&1; then
  echo "▸ Sign-in: Google Cloud Identity Platform"
  SECRETS="$SECRETS,IDENTITY_PLATFORM_API_KEY=IDENTITY_PLATFORM_API_KEY:latest"
  ENV="$ENV,IDENTITY_PROJECT_ID=$PROJECT_ID"
else
  echo "▸ Sign-in: built-in passwords (run scripts/enable-identity.sh to switch)"
fi

gcloud run deploy "$SERVICE" \
  --source . \
  --project="$PROJECT_ID" \
  --region="$REGION" \
  $ACCESS \
  --network="$NETWORK" --subnet="$SUBNET" --vpc-egress=private-ranges-only \
  --set-env-vars="$ENV" \
  --set-secrets="$SECRETS" \
  --quiet

URL="$(existing_url)"
if [ -z "$HOST" ]; then
  HOST="${URL#https://}"
  echo "▸ Binding passkeys to https://$HOST and opening public access…"
  gcloud run services update "$SERVICE" \
    --project="$PROJECT_ID" --region="$REGION" \
    --update-env-vars="$(origin_env "$HOST")" --quiet
  gcloud run services update "$SERVICE" \
    --project="$PROJECT_ID" --region="$REGION" --no-invoker-iam-check --quiet
fi

echo ""
echo "✓ Deployed: $URL"
