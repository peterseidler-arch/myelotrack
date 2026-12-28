#!/usr/bin/env bash
# One-time setup for "Ask your results": lets the Cloud Run service call
# Claude through Vertex AI in this project. Run in Cloud Shell from the repo:
#
#   PROJECT_ID=<your-project> bash scripts/enable-ask.sh
#
# Then, in the console, enable the Claude model in Vertex AI Model Garden
# (link printed below), and redeploy with Ask switched on:
#
#   PROJECT_ID=<your-project> ASK_ENABLED=true bash scripts/deploy.sh
#
# Requests stay inside this Google Cloud project, covered by your Google
# Cloud BAA once it is accepted. Keep the hosted app on sample data until then.
set -euo pipefail

PROJECT_ID="${PROJECT_ID:?set PROJECT_ID to your Google Cloud project id}"
MODEL="${ASK_MODEL:-claude-opus-5-6}"

echo "▸ Enabling the Vertex AI API…"
gcloud services enable aiplatform.googleapis.com --project="$PROJECT_ID"

PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
RUNTIME_SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"
echo "▸ Letting the Cloud Run service account call Vertex AI…"
gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:${RUNTIME_SA}" \
  --role="roles/aiplatform.user" --condition=None >/dev/null
echo "  ${RUNTIME_SA} → roles/aiplatform.user"

cat <<MSG

Next, one step in the console:
  1. Open https://console.cloud.google.com/vertex-ai/model-garden?project=${PROJECT_ID}
  2. Search for "Claude", open ${MODEL}, and click Enable (accept the terms).
     Also enable claude-opus-4-8, used only if ${MODEL} declines a question.
Then redeploy with Ask on:
  PROJECT_ID=${PROJECT_ID} ASK_ENABLED=true bash scripts/deploy.sh
MSG
