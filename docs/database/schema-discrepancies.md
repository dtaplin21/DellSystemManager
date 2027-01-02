# Production schema discrepancies

Read-only inspection of project `chfdozvsvltdmglcuoqf` on 2027-01-02. No production objects were changed.

Production `public.schema_migrations` records all 18 custom files as successful. Supabase migration history is empty.

## Documented discrepancies

| ID | Finding | Production | Repository expectation | Resolution |
| --- | --- | --- | --- | --- |
| D1 | `asbuilt_records.domain` type | `varchar` plus check constraint | Migration 001 creates enum `asbuilt_domain` | Empty-db baseline uses varchar + check to match live production. Enum type is retained unused. Production is not altered. |
| D2 | `projects.client` type | `text` | `000b` uses `varchar(255)` | Baseline uses `text`. Production is not altered. |
| D3 | `projects.subscription` | Present, default `basic` | Absent from boot migrations | Baseline includes the column. Production already has it. |
| D4 | `projects` defaults | `scale=0.0025`, `layout_width=10000`, `layout_height=15000` | `000b` uses `1.0`, `15000`, `15000` | Baseline uses live production defaults because project create omits these columns. |
| D5 | `panel_layouts.patches` / `destructive_tests` | Nullable, default `[]` | `000b`/`008` not-null default `[]` | Baseline keeps not-null default `[]` for new databases. Production nullability is unchanged. |
| D6 | `panel_layouts` project FK | No `ON DELETE CASCADE` | `000b` and Drizzle specify cascade | Baseline uses cascade on empty databases. Production FK is unchanged pending approval. |
| D7 | Extra production tables | `profiles`, `ai_jobs`, `asbuilt_records_backup_20241003` | Absent from boot migrations | Baseline includes `profiles` and `ai_jobs`. Backup table is excluded. |
| D8 | `profiles` auth hook | FK to `auth.users`, trigger `on_auth_user_created` | Operator SQL only | Guarded auth migration adds the FK and trigger when `auth.users` exists. |
| D9 | RLS | Enabled only on `excel_column_knowledge`, `excel_imports`, `profiles` | Excel migration enables RLS; most tables unprotected | New databases enable RLS on application tables. Production RLS is unchanged. |
| D10 | Grants | `anon` and `authenticated` have full grants on most public tables, including `users` and `schema_migrations` | Excel tables revoked | New databases revoke `anon` and grant only the Data API tables the app uses. Production grants are unchanged. |
| D11 | Missing FKs | `asbuilt_records.project_id`, `file_metadata.project_id`, `automation_jobs.project_id` have no FK | Application treats these as project children | Baseline adds the FKs on empty databases. Production FKs are unchanged pending approval. |
| D12 | `asbuilt_records` unique key | Unique constraint from 001 is absent | `UNIQUE(project_id, panel_id, domain, source_doc_id, created_at)` | Not added to the baseline. Live production does not enforce it. |
| D13 | `user_settings.auto_create_from_forms` default | `false` | Migration 010 and settings route default `true` | Baseline uses `true` to match application behavior. Production default is unchanged. |
| D14 | `idx_documents_text_content` and `idx_panel_requirements_confidence` | Present | Absent from boot migrations | Baseline includes the live indexes. |
| D15 | Storage | 0 buckets, 0 storage policies | App stores uploads on disk / app paths | No storage objects in the baseline. |
| D16 | Tenant isolation | Most tenant tables have RLS off and public Data API grants | Application checks ownership in API code | New databases enforce owner policies. Production remains a documented security finding until an approved hardening migration. |

## Objects excluded from the baseline

- `asbuilt_records_backup_20241003`
- Supabase-managed `auth`, `storage`, `realtime`, and `vault` objects
- Production customer rows, credentials, and tokens

## Production registration rule

Do not replay this baseline against the existing production schema. Registration, if later approved, must record the baseline as already represented and then apply only reviewed repair migrations for the unresolved production discrepancies.
