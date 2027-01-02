# Staging stack

Staging is a separate copy of the web stack. GitHub Actions E2E merge-gate tests boot localhost on the runner. These public URLs are for a later staging deploy check. Production hosts stay refused.

## Intended services

| Role          | Name                                         | Public URL                                         |
| ------------- | -------------------------------------------- | -------------------------------------------------- |
| Frontend      | Vercel project `geosynth-qc-staging`         | `https://geosynth-qc-staging.vercel.app`           |
| Backend       | Render `geosynth-qc-backend-staging`         | `https://geosynth-qc-backend-staging.onrender.com` |
| AI            | Render `geosynth-qc-ai-staging`              | `https://geosynth-qc-ai-staging.onrender.com`      |
| Worker        | Render `geosynth-qc-worker-staging`          | none                                               |
| Redis         | Render Key Value `geosynth-qc-redis-staging` | internal only                                      |
| Data and auth | Persistent Supabase branch `staging`         | assigned branch `*.supabase.co` URL                |

Use the URLs assigned after create if a platform adds a suffix. Staging hostnames must not contain:

- `dellsystemmanager.vercel.app`
- `geosyntec-backend-ugea.onrender.com`
- `geosyntec-backend.onrender.com`

Do not use `https://staging.dellsystemmanager.vercel.app`. That hostname contains the production frontend host and fails the E2E matcher. It also currently fails the HTTPS handshake.

## Isolation rules

- Staging uses a persistent Supabase branch, its own Redis, and its own object-store credentials.
- Do not clone production data onto the staging branch (`--with-data` stays off).
- Do not merge the staging Supabase branch into the production project.
- Staging Vercel `NEXT_PUBLIC_*` values point at staging backend, AI, and Supabase.
- Staging backend sets `CORS_ISOLATED=1` so the production frontend origin is not allowed.
- Production `render.yaml`, production Vercel env, and production keep-alive defaults stay unchanged.
- Do not copy production database rows into staging.
- Deploy branch: `staging`, created from current `main`.
- Apply Render services from `render.staging.yaml`, not from production `render.yaml`.
- AI `/health` cannot pass unless `OPENAI_API_KEY` is set. The AI process exits during startup without that key.

## Current status

- Vercel project `geosynth-qc-staging` exists on team `dtaplin21s-projects`. Root directory `frontend`, Next.js, Node 22.x. Git is not connected yet. No environment variables are set. `https://geosynth-qc-staging.vercel.app/login` currently returns `DEPLOYMENT_NOT_FOUND`.
- GitHub environment `staging` exists. Playwright staging URL secrets are not set.
- Render staging services are not created yet.
- Supabase CLI is logged in and linked to parent project `QC Automation` (`chfdozvsvltdmglcuoqf`). Persistent branch `staging` is not created. Branching requires the Pro plan or above on org `Grand Gaia`. See [Supabase cloud branching](./supabase-cloud-branching.md).

## Create order

1. Commit and push the staging blueprint, then fast-forward Git branch `staging` to that commit. `origin/staging` currently matches `origin/main` and does not yet contain this blueprint.
2. Log in with `npx supabase login`, link the production parent project, and run `npm run supabase:staging-branch`. Confirm the branch is persistent and data-less. Inspect whether app tables already exist. Set Auth site URL and redirect URLs on the branch to the staging frontend.
3. Apply `render.staging.yaml` in Oregon. Fill every `sync: false` secret from the staging data plane. Set `AI_SERVICE_URL` on the backend and worker to the assigned staging AI URL. Set AI `OPENAI_API_KEY`. Leave Redis internal auth off unless `REDIS_PASSWORD` is also set on the AI service.
4. Wait for backend `/health` after migrations create `users`.
5. Create a confirmed staging-only E2E user with `CREATE_STAGING_TEST_USER=1` and `STAGING_SUPABASE_PROJECT_REF`. Confirm the process inserted the `users` row. A zero exit is not enough if the database insert failed.
6. Connect existing Vercel project `geosynth-qc-staging` to GitHub after branch `staging` exists. Production branch `staging`. Set staging `NEXT_PUBLIC_BACKEND_URL`, `NEXT_PUBLIC_AI_SERVICE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `NEXT_PUBLIC_FRONTEND_URL`. Do not copy production `NEXT_PUBLIC_*` values.
7. Keep Standard Protection so `https://geosynth-qc-staging.vercel.app` stays public and git/preview URLs stay behind Vercel SSO. Confirm unauthenticated `/login` on the production staging URL. If that URL still requires Vercel SSO, set GitHub secret `VERCEL_AUTOMATION_BYPASS_SECRET`.
8. Set GitHub secrets `PLAYWRIGHT_TEST_BASE_URL`, `PLAYWRIGHT_BACKEND_URL`, `PLAYWRIGHT_AI_SERVICE_URL`, and staging `TEST_USER_EMAIL` / `TEST_USER_PASSWORD` only after the assigned URLs respond. Leave `RUN_LIVE_AI_TESTS` unset or `false`.

## Required operator credentials

This machine can use the logged-in Vercel and GitHub CLIs. Creating the data plane still needs:

- The Grand Gaia org on the Pro plan or above, then `npm run supabase:staging-branch` to create the persistent `staging` branch
- A Render API key or dashboard session for Key Value, web, and worker services
- Staging branch URL, anon key, service role key, JWT secret, and database URL
- Staging `OPENAI_API_KEY` so the AI service can boot
- Optional staging object-store credentials; uploads stay fail-closed without a durable store

## Verification

- `GET` staging backend `/health` and `/api/health` return 200 after a cold start.
- `GET` staging AI `/health` returns 200.
- Unauthenticated `GET` of the staging frontend `/login` returns the app, not a Vercel login redirect.
- Browser calls from the staging frontend go to staging backend, AI, and Supabase only.
- Staging backend CORS allows `https://geosynth-qc-staging.vercel.app` and does not allow `https://dellsystemmanager.vercel.app`.
- Staging E2E user can sign in, and authenticated backend calls succeed.
- E2E secret gate accepts the staging URLs and still refuses the production hosts, including the production Supabase project ref.
- `RUN_LIVE_AI_TESTS` stays false.

See [GitHub Secrets Setup](../ci-cd/github-secrets-setup.md).
