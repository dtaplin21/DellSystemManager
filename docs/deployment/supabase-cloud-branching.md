# Supabase CLI and cloud branching

Staging uses a persistent Supabase branch of the production project. The branch has its own URL and keys. It starts without production rows.

## What is already in the repo

- Supabase CLI is a project dev dependency: `supabase@^3.8.0`
- Local config: `supabase/config.jsonc`
- Schema remains owned by `backend/db/migrations` and backend boot
- `db.migrations.enabled` is `false` so branching does not apply a second migration history
- `supabase/migrations` stays empty. Do not copy `backend/db/migrations` into it
- Seed is disabled; `supabase/seed.sql` is a placeholder and must not contain production data
- `backend/db/migrations/002_create_uploaded_files_table.sql` is replay-safe if a branch already has dumped schema and an empty `schema_migrations` table

## Login

The CLI on this machine is logged in as `dtaplin21`. If a later session is logged out:

```bash
npx supabase login
```

Or set `SUPABASE_ACCESS_TOKEN` to a user-scoped personal access token.

## Link and create the staging branch

Link the CLI to the **production parent** project. Branch commands are parent-scoped. Linking to the branch ref makes later `branches` commands fail.

```bash
npx supabase link --project-ref chfdozvsvltdmglcuoqf
npm run supabase:staging-branch
```

Use the parent project ref, not a branch name or the placeholder text.

The setup script creates a persistent branch named `staging`, associates Git branch `staging`, and never passes `--with-data`.

Branch create is currently blocked. The linked parent is `QC Automation` (`chfdozvsvltdmglcuoqf`) in org `Grand Gaia`. The API returned HTTP 402: branching requires the Pro plan or above. After that failed create, `branches list` shows only the production `main` branch. No `staging` branch exists. Upgrade: https://supabase.com/dashboard/org/imhqbvzeqzqqfkausppk/billing?panel=subscriptionPlan&source=cli

Do not merge the staging branch into the production project. A merge deploys branch changes to production.

After link, do not run these against the parent:

- `supabase db push`
- `supabase db reset --linked`
- `supabase db pull --remote`
- `supabase db dump --remote`
- `supabase config push`

## Schema on a new branch

The database schema is not cloned with production rows.

- A GitHub-connected branch builds schema from `supabase/migrations`. That directory is empty here, so the branch should start without app tables. Staging backend boot then runs `backend/db/migrations`.
- A gitless CLI or dashboard branch reads the parent project's Supabase migration history. If that history is empty, Supabase dumps the parent schema onto the branch and records the dump in the **parent** history table. That is a production-side write. Staging boot then re-runs `backend/db/migrations` because `public.schema_migrations` is empty on a data-less branch.

After create, inspect the branch before pointing staging services at it:

1. Confirm the branch is persistent, healthy, and was created without `--with-data`.
2. Check whether `users` and `uploaded_files` already exist.
3. If those tables exist, confirm `public.schema_migrations` is empty or already records the backend files.
4. Boot the staging backend and confirm `/health` after migrations finish.

Keep GitHub automatic branching and **Deploy to production** off until preview-branch policy is explicit. Production schema is applied today by Render boot, not by Supabase migrations.

## After the branch exists

1. Write branch credentials to a local uncommitted file:

```bash
npx supabase branches get staging -o env > .env.staging.branch
```

That file contains `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`, `POSTGRES_URL`, and `POSTGRES_URL_NON_POOLING`. Map either Postgres URL to `DATABASE_URL`.

2. Point staging Render and Vercel at those branch values only.
3. Set Auth site URL and redirect URLs on the branch to `https://geosynth-qc-staging.vercel.app`, including `/reset-password`. Branches copy parent Auth settings, so production URLs would send staging users to the live site.
4. Let the staging backend boot so `backend/db/migrations` create `users`.
5. If document reads fail with a permission error, grant Data API access on the **branch** only. New branches can start without default `public` privileges. Do not apply operator RLS artifacts to production.
6. Create the staging E2E user with `CREATE_STAGING_TEST_USER=1` and `STAGING_SUPABASE_PROJECT_REF` set to the **branch** ref.

## GitHub integration

If you later connect this repository in the Supabase dashboard:

- Working directory: `.`
- Leave automatic branching off until preview-branch policy is explicit
- Keep **Deploy to production** off
- Persistent branch config applies only after `remotes.staging.project_id` is set to the branch ref
- Do not add a production `remotes` entry that would push localhost Auth at the live project
- Do not add `remotes.staging` until the branch exists, and override Auth site URL there if you add it

See [Staging stack](./staging-stack.md).
