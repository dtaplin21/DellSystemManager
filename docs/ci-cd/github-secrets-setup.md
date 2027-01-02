# GitHub Secrets Setup Guide

This guide explains how to configure GitHub Actions secrets for CI/CD workflows.

## Required Secrets

### 1. Test Credentials

The E2E merge gate boots localhost on the runner and can create an isolated local test user. These secrets remain optional.

#### `TEST_USER_EMAIL`

- **Description**: Email address for the test user account
- **Example**: `playwright-e2e-1767906508@example.com`
- **Required**: No. If unset, CI uses `ci-e2e@localhost.test`
- **Where to get**: Choose a CI-only address. Do not create this user in the production Supabase project.

#### `TEST_USER_PASSWORD`

- **Description**: Password for the test user account
- **Example**: `YOUR_TEST_PASSWORD`
- **Required**: No. If unset, CI generates a password for the local user
- **Where to get**: Set when creating the test user

### 2. Test Configuration (Optional)

#### `PLAYWRIGHT_TEST_BASE_URL`

- **Description**: Base URL for a later staging browser check
- **Default**: CI E2E uses `http://localhost:3000` on the runner
- **Required**: No for the merge gate
- **When to set**: Point this at the staging frontend only after staging exists. Never point it at production.

#### `RUN_LIVE_AI_TESTS`

- **Description**: Enable live AI service tests (makes real API calls)
- **Default**: `false`
- **Required**: No
- **Values**: `true` or `false`
- **Note**: Leave this unset or `false` for staging bring-up. Set to `true` only if you want to run expensive AI tests in CI

### 3. Service URLs (Optional)

#### `BACKEND_URL`

- **Description**: Backend service URL for keep-alive pings
- **Default**: `https://geosyntec-backend-ugea.onrender.com`
- **Required**: No (has default)
- **Used by**: Keep-alive workflow

#### `AI_SERVICE_URL`

- **Description**: AI service URL for keep-alive pings
- **Default**: `https://geosyntec-backend.onrender.com`
- **Required**: No (has default)
- **Used by**: Keep-alive workflow

#### `PLAYWRIGHT_BACKEND_URL`

- **Description**: Staging backend URL for a later deploy check
- **Required**: No for the merge gate. CI E2E uses `http://localhost:8003`
- **When to set**: Point this at the staging backend, never production. The intended host is `https://geosynth-qc-backend-staging.onrender.com`.
- **Used by**: Later staging checks

#### `PLAYWRIGHT_AI_SERVICE_URL`

- **Description**: Staging AI service URL for a later deploy check
- **Required**: No for the merge gate. CI E2E uses `http://localhost:5001`
- **When to set**: Point this at the staging AI service, never production. The intended host is `https://geosynth-qc-ai-staging.onrender.com`.
- **Used by**: Later staging checks

#### `PLAYWRIGHT_SUPABASE_URL`

- **Description**: Staging Supabase branch URL for a later isolation check
- **Required**: No for the merge gate. CI E2E starts local Supabase on the runner
- **When to set**: Point this at the branch `https://<branch-ref>.supabase.co` URL. CI refuses the production project ref `chfdozvsvltdmglcuoqf`.
- **Used by**: Later staging checks

#### `VERCEL_AUTOMATION_BYPASS_SECRET`

- **Description**: Vercel Deployment Protection bypass for the staging frontend
- **Required**: Only for a later staging browser check if the staging frontend still requires Vercel SSO
- **When to set**: After creating `geosynth-qc-staging`, if unauthenticated `/login` redirects to Vercel
- **Used by**: Later staging checks

### 4. GitHub Actions email

These match the Procore as-built notification setup. Actions mail goes to `GMAIL_NOTIFY_TO`.

#### `GMAIL_ADDRESS`

- **Description**: Gmail account used as the SMTP sender
- **Required**: Yes for notify-test and autofix email
- **Used by**: Notify test, CI Autofix

#### `GMAIL_APP_PASSWORD`

- **Description**: Google app password for that Gmail account
- **Required**: Yes for notify-test and autofix email
- **Used by**: Notify test, CI Autofix

#### `GMAIL_NOTIFY_TO`

- **Description**: Inbox that receives GitHub Actions notification mail
- **Required**: Yes for notify-test and autofix email
- **Used by**: Notify test, CI Autofix

#### `DELLSYSTEMMANAGER_CI_AUTOFIX`

- **Description**: API key used by the CI Autofix agent. The GitHub secret name is `DELLSYSTEMMANAGER_CI_AUTOFIX`.
- **Required**: Yes for autofix to run; if missing, autofix skips the agent
- **Used by**: CI Autofix

## How to Set Secrets

### Method 1: GitHub Web Interface (Recommended)

1. **Navigate to Repository Settings**:
   - Go to: `https://github.com/dtaplin21/DellSystemManager`
   - Click **Settings** tab
   - Click **Secrets and variables** → **Actions**

2. **Add New Secret**:
   - Click **New repository secret**
   - Enter the **Name** (e.g., `TEST_USER_EMAIL`)
   - Enter the **Secret** value
   - Click **Add secret**

3. **Repeat for Each Secret**:
   - Add all required secrets listed above

### Method 2: GitHub CLI

```bash
# Install GitHub CLI if not installed
brew install gh  # macOS
# or download from https://cli.github.com

# Authenticate
gh auth login

# Set secrets
gh secret set TEST_USER_EMAIL --body "playwright-e2e-1767906508@example.com"
gh secret set TEST_USER_PASSWORD --body "YOUR_TEST_PASSWORD"
gh secret set RUN_LIVE_AI_TESTS --body "false"
```

## Verifying Secrets

### Check if Secrets are Set

1. Go to: `https://github.com/dtaplin21/DellSystemManager/settings/secrets/actions`
2. You should see all configured secrets listed (values are hidden)

### Test Secrets in Workflow

Create a test workflow or check existing workflow runs:

1. Go to: `https://github.com/dtaplin21/DellSystemManager/actions`
2. Click on a workflow run
3. Check if tests run successfully (they'll fail if secrets are missing)

## Security Best Practices

1. **Never commit secrets to repository**:
   - ✅ Use GitHub Secrets
   - ❌ Don't hardcode in workflow files
   - ❌ Don't commit `.env` files with secrets

2. **Use different test accounts**:
   - Create dedicated test users
   - Don't use production accounts
   - Use strong passwords even for test accounts

3. **Rotate secrets regularly**:
   - Update test user passwords periodically
   - Rotate API keys if compromised

4. **Limit secret access**:
   - Only add secrets that are needed
   - Remove unused secrets
   - Use environment-specific secrets when possible

## Troubleshooting

### Tests Fail with "Authentication Error"

**Problem**: The local CI test user was not created, or optional `TEST_USER_EMAIL` / `TEST_USER_PASSWORD` secrets do not match that user

**Solution**:

1. Check the localhost boot logs for test-user creation
2. If secrets are set, confirm they were used only against local Supabase
3. Verify credentials are correct

### Tests Fail with "Connection Error"

**Problem**: The localhost stack did not start, or a configured URL points at the wrong host

**Solution**:

1. Check the E2E boot logs for local Supabase, backend, frontend, and AI health
2. Confirm Playwright is targeting `http://localhost:3000`
3. Production hosts stay refused

### Keep-Alive Pings Fail

**Problem**: `BACKEND_URL` or `AI_SERVICE_URL` incorrect

**Solution**:

1. Verify service URLs are correct
2. Check services are running
3. Update secrets if URLs changed

## Quick Setup Checklist

- [ ] Leave staging URL secrets unset until a later staging deploy check
- [ ] Optionally set `TEST_USER_EMAIL` and `TEST_USER_PASSWORD` for a stable local CI user
- [ ] Leave `RUN_LIVE_AI_TESTS` unset or `false` for the merge gate
- [ ] Set `GMAIL_ADDRESS`, `GMAIL_APP_PASSWORD`, and `GMAIL_NOTIFY_TO`
- [ ] Set `DELLSYSTEMMANAGER_CI_AUTOFIX` if CI Autofix should run
- [ ] Verify secrets are set correctly
- [ ] Test workflow runs successfully
- [ ] Run the **Notify test** workflow and confirm the message arrives

## Example: Complete Setup

```bash
# Optional: pin a stable local CI user. The merge gate can also generate one.
# gh secret set TEST_USER_EMAIL --body "playwright-e2e-test@example.com"
# gh secret set TEST_USER_PASSWORD --body "YOUR_TEST_PASSWORD"

# Staging URL secrets are for a later deploy check, not the localhost merge gate.
# gh secret set PLAYWRIGHT_TEST_BASE_URL --body "https://geosynth-qc-staging.vercel.app"
# gh secret set PLAYWRIGHT_BACKEND_URL --body "https://geosynth-qc-backend-staging.onrender.com"
# gh secret set PLAYWRIGHT_AI_SERVICE_URL --body "https://geosynth-qc-ai-staging.onrender.com"
# After the staging branch exists:
# gh secret set PLAYWRIGHT_SUPABASE_URL --body "https://YOUR_STAGING_BRANCH.supabase.co"

# 4. Verify secrets
gh secret list
```

## Need Help?

- Check workflow logs: `https://github.com/dtaplin21/DellSystemManager/actions`
- Review test documentation: `tests/README.md`
- Check Playwright config: `playwright.config.ts`
