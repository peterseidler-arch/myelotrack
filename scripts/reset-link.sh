#!/usr/bin/env bash
#
# Print a one-time link that sets a new password on an existing account. For
# when someone is locked out: the app can't send email, so whoever runs the
# server issues the link. Works for 30 minutes and only once.
#
# Needs read access to the SESSION_SECRET secret, which the project owner has.
# Treat the link like a password: anyone who opens it can take the account.
#
# Usage (Cloud Shell, from the repo):
#   PROJECT_ID=<your-project> [REGION=us-east1] [DOMAIN=app.example.com] \
#     bash scripts/reset-link.sh you@example.com
set -euo pipefail

PROJECT_ID="${PROJECT_ID:?set PROJECT_ID to your Google Cloud project id}"
REGION="${REGION:-us-east1}"
SERVICE="${SERVICE:-myelotrack}"
DOMAIN="${DOMAIN:-}"
EMAIL="${1:?usage: PROJECT_ID=... bash scripts/reset-link.sh you@example.com}"

if [ -n "$DOMAIN" ]; then
  URL="https://$DOMAIN"
else
  URL="$(gcloud run services describe "$SERVICE" \
    --project="$PROJECT_ID" --region="$REGION" --format='value(status.url)')"
fi

LINK="$(gcloud secrets versions access latest --secret=SESSION_SECRET --project="$PROJECT_ID" |
  node "$(dirname "$0")/reset-link.mjs" "$EMAIL" "$URL")"

echo ""
echo "Open this within 30 minutes to set a new password (works once):"
echo ""
echo "$LINK"
