#!/usr/bin/env bash
# One-time setup for Google Cloud Identity Platform sign-in (email + password,
# with password-reset and verification emails). Run in Cloud Shell from the
# repo:
#
#   PROJECT_ID=<your-project> bash scripts/enable-identity.sh
#
# It enables the APIs, creates an API key limited to Identity Platform, stores
# it in Secret Manager, and lets the Cloud Run service account manage accounts
# (needed to delete them and to move existing logins over). Then it prints the
# two console steps that have no command-line equivalent. Safe to re-run.
set -euo pipefail

PROJECT_ID="${PROJECT_ID:?set PROJECT_ID to your Google Cloud project id}"
KEY_NAME="${KEY_NAME:-myelotrack-identity}"
SECRET="IDENTITY_PLATFORM_API_KEY"

echo "▸ Enabling Identity Platform and API Keys APIs…"
gcloud services enable identitytoolkit.googleapis.com apikeys.googleapis.com \
  --project="$PROJECT_ID"

echo "▸ API key limited to Identity Platform…"
KEY_ID="$(gcloud services api-keys list --project="$PROJECT_ID" \
  --filter="displayName=$KEY_NAME" --format='value(name)' | head -n1)"
if [ -z "$KEY_ID" ]; then
  gcloud services api-keys create --project="$PROJECT_ID" \
    --display-name="$KEY_NAME" \
    --api-target=service=identitytoolkit.googleapis.com >/dev/null
  KEY_ID="$(gcloud services api-keys list --project="$PROJECT_ID" \
    --filter="displayName=$KEY_NAME" --format='value(name)' | head -n1)"
  echo "  created $KEY_NAME"
else
  echo "  $KEY_NAME exists"
fi

echo "▸ Storing the key in Secret Manager ($SECRET)…"
if ! gcloud secrets describe "$SECRET" --project="$PROJECT_ID" >/dev/null 2>&1; then
  gcloud secrets create "$SECRET" --project="$PROJECT_ID" --replication-policy=automatic
fi
if gcloud secrets versions access latest --secret="$SECRET" --project="$PROJECT_ID" >/dev/null 2>&1; then
  echo "  already set"
else
  gcloud services api-keys get-key-string "$KEY_ID" --project="$PROJECT_ID" \
    --format='value(keyString)' | tr -d '\n' |
    gcloud secrets versions add "$SECRET" --project="$PROJECT_ID" --data-file=- >/dev/null
  echo "  stored"
fi

PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
RUNTIME_SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"
echo "▸ Letting the Cloud Run service account manage sign-in accounts…"
gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:${RUNTIME_SA}" \
  --role="roles/identitytoolkit.admin" --condition=None >/dev/null
echo "  ${RUNTIME_SA} → roles/identitytoolkit.admin"

cat <<MSG

Two steps in the console:
  1. Open https://console.cloud.google.com/customer-identity?project=${PROJECT_ID}
     and click "Enable Identity Platform" if asked.
  2. Providers → Add a provider → Email / Password → Enable → Save.
     (Leave "Passwordless" off.)
Then redeploy; deploy.sh picks up the key automatically:
  PROJECT_ID=${PROJECT_ID} bash scripts/deploy.sh
MSG
