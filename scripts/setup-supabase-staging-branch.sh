#!/usr/bin/env bash
# Create or reuse the persistent Supabase branch used by staging.
# Never clones production data. Never prints API keys or database passwords.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

BRANCH_NAME="${SUPABASE_STAGING_BRANCH:-staging}"
GIT_BRANCH="${SUPABASE_STAGING_GIT_BRANCH:-staging}"

if [[ "${SUPABASE_STAGING_WITH_DATA:-}" == "1" || "${SUPABASE_STAGING_WITH_DATA:-}" == "true" ]]; then
  echo "Refusing to clone production data onto the staging branch."
  echo "Leave SUPABASE_STAGING_WITH_DATA unset. Do not pass --with-data."
  exit 1
fi

if ! npx supabase projects list >/dev/null 2>&1; then
  echo "Supabase CLI is not logged in."
  echo "Run: npx supabase login"
  echo "Or set SUPABASE_ACCESS_TOKEN, then re-run this script."
  exit 1
fi

if [[ ! -f supabase/.temp/project-ref ]]; then
  if [[ -z "${SUPABASE_PROJECT_REF:-}" ]]; then
    echo "Link the production project first:"
    echo "  SUPABASE_PROJECT_REF=<project-ref> npx supabase link --project-ref <project-ref>"
    echo "Or export SUPABASE_PROJECT_REF and re-run this script."
    exit 1
  fi
  npx supabase link --project-ref "$SUPABASE_PROJECT_REF" --yes
fi

LINKED_REF="$(tr -d '[:space:]' < supabase/.temp/project-ref)"
if [[ -z "$LINKED_REF" ]]; then
  echo "Linked project ref is empty. Link the production parent project, not a branch."
  exit 1
fi

if npx supabase branches list --output json 2>/dev/null | grep -Eq "\"name\"[[:space:]]*:[[:space:]]*\"${BRANCH_NAME}\""; then
  echo "Persistent branch ${BRANCH_NAME} already exists."
else
  echo "Creating persistent branch ${BRANCH_NAME} without production data."
  npx supabase branches create "$BRANCH_NAME" --persistent --git-branch "$GIT_BRANCH" --yes
fi

echo "Branch ${BRANCH_NAME} is ready to inspect with:"
echo "  npx supabase branches list"
echo "Confirm the branch is persistent, healthy, and was created without --with-data."
echo "Write credentials to a local uncommitted file. Do not paste keys into chat or git:"
echo "  npx supabase branches get ${BRANCH_NAME} -o env > .env.staging.branch"
echo "Copy the branch URL into staging env. Do not copy production keys."
echo "Do not merge this branch into the production project."
echo "Do not run supabase db push, db reset --linked, or config push against the linked parent."
echo "If GitHub integration is off, inspect the branch schema before backend boot."
echo "A gitless branch can dump production schema and write that dump into the parent history."
