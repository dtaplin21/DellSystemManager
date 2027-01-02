#!/usr/bin/env bash
# Create a persistent Supabase staging branch after explicit billing approval.
# Never clones production data. Never targets an unverified project.
set -euo pipefail

PARENT_REF="chfdozvsvltdmglcuoqf"
BRANCH_NAME="staging"
GIT_BRANCH="staging"

if [[ "${APPROVE_STAGING_BRANCH:-}" != "1" ]]; then
  echo "Refusing to create billable staging infrastructure."
  echo "Persistent branching requires Supabase Pro and additional branch compute."
  echo "Re-run with APPROVE_STAGING_BRANCH=1 after billing approval."
  exit 2
fi

if [[ "${WITH_DATA:-0}" == "1" ]]; then
  echo "Refusing --with-data. Staging must not clone production rows."
  exit 1
fi

if ! command -v supabase >/dev/null 2>&1 && ! command -v npx >/dev/null 2>&1; then
  echo "Supabase CLI is required."
  exit 1
fi

SUPABASE_BIN=(npx supabase)
if command -v supabase >/dev/null 2>&1; then
  SUPABASE_BIN=(supabase)
fi

echo "Creating persistent branch ${BRANCH_NAME} on parent ${PARENT_REF} without production data."
"${SUPABASE_BIN[@]}" branches create "${BRANCH_NAME}" \
  --project-ref "${PARENT_REF}" \
  --persistent \
  --git-branch "${GIT_BRANCH}"

echo "Branch create requested. Verify the branch project ref before any migration."
"${SUPABASE_BIN[@]}" branches list --project-ref "${PARENT_REF}"
