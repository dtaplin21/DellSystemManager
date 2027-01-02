# Persistent staging database eligibility

## Current status

- Production parent: QC Automation (`chfdozvsvltdmglcuoqf`)
- Organization: Grand Gaia (`imhqbvzeqzqqfkausppk`)
- `npx supabase branches list` currently shows only the production `main` branch
- A previous create attempt returned HTTP 402 because branching requires the Pro plan or above
- No staging branch exists
- No production data has been copied

## Cost

- Pro plan: $25/month
- Persistent branch Micro compute: about $0.01344/hour, about $9.70/month
- Compute credits do not apply to branching compute
- Spend cap does not cover branch compute
- Billing page: https://supabase.com/dashboard/org/imhqbvzeqzqqfkausppk/billing?panel=subscriptionPlan

A separate Supabase project created with `npx supabase projects create` is also potentially billable and has not been created.

## Approval required

Creating either a persistent branch or a separate project is billable infrastructure. This work stops at that gate.

After approval:

```bash
APPROVE_STAGING_BRANCH=1 bash scripts/setup-supabase-staging-branch.sh
```

Then verify the branch project ref, write isolated credentials to an uncommitted file, apply `scripts/apply-supabase-migrations.js` with `EXPECTED_DB_TARGET=staging`, and load synthetic fixtures with `scripts/seed-staging-qc-data.js`.

Do not use `--with-data`. Do not merge the staging branch into production.
