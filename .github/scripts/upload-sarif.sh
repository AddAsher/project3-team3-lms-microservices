#!/usr/bin/env bash
# Uploads one Trivy SARIF report to GitHub code scanning through the REST API (no third-party action;
# .github/workflows/security.yml). Needs GH_TOKEN (security-events: write), SARIF (the file) and CATEGORY
# (one per report, so the reports don't replace each other). Code scanning must be available for the
# repository (public, or GitHub Advanced Security); the workflow step is continue-on-error either way.
set -euo pipefail

if [ ! -s "$SARIF" ]; then
  echo "No SARIF report at $SARIF (the scan did not run): nothing to upload."
  exit 0
fi

tagged=$(mktemp)
jq --arg c "$CATEGORY/" '.runs[].automationDetails = {id: $c}' "$SARIF" > "$tagged"
gzip -c "$tagged" | base64 -w0 > "$tagged.b64"

gh api -X POST "repos/$GITHUB_REPOSITORY/code-scanning/sarifs" \
  -f commit_sha="$GITHUB_SHA" \
  -f ref="$GITHUB_REF" \
  -F sarif=@"$tagged.b64" \
  --jq '"Uploaded to code scanning: \(.id)"' \
  || { echo "::notice::Code scanning did not accept the SARIF upload ($CATEGORY); the report is in the job's artifact."; exit 1; }
