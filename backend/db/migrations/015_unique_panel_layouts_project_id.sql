-- Phase 7: merge duplicate panel_layouts rows, then enforce one layout per project.
-- applyMigrations() already wraps this file in a transaction.

DO $$
DECLARE
  duplicate_project uuid;
  keeper_id uuid;
  merged_panels jsonb;
  merged_patches jsonb;
  merged_tests jsonb;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'panel_layouts'
  ) THEN
    RAISE EXCEPTION 'panel_layouts is missing; cannot enforce unique project_id';
  END IF;

  FOR duplicate_project IN
    SELECT project_id
    FROM public.panel_layouts
    GROUP BY project_id
    HAVING COUNT(*) > 1
  LOOP
    SELECT id
      INTO keeper_id
    FROM public.panel_layouts
    WHERE project_id = duplicate_project
    ORDER BY last_updated DESC NULLS LAST, id DESC
    LIMIT 1;

    SELECT COALESCE(jsonb_agg(item ORDER BY item_key), '[]'::jsonb)
      INTO merged_panels
    FROM (
      SELECT DISTINCT ON (COALESCE(item->>'id', item::text))
        COALESCE(item->>'id', item::text) AS item_key,
        item
      FROM public.panel_layouts layout
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE
          WHEN jsonb_typeof(COALESCE(layout.panels, '[]'::jsonb)) = 'array'
            THEN COALESCE(layout.panels, '[]'::jsonb)
          ELSE '[]'::jsonb
        END
      ) AS item
      WHERE layout.project_id = duplicate_project
      ORDER BY COALESCE(item->>'id', item::text), layout.last_updated DESC NULLS LAST
    ) deduped_panels;

    SELECT COALESCE(jsonb_agg(item ORDER BY item_key), '[]'::jsonb)
      INTO merged_patches
    FROM (
      SELECT DISTINCT ON (COALESCE(item->>'id', item::text))
        COALESCE(item->>'id', item::text) AS item_key,
        item
      FROM public.panel_layouts layout
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE
          WHEN jsonb_typeof(COALESCE(layout.patches, '[]'::jsonb)) = 'array'
            THEN COALESCE(layout.patches, '[]'::jsonb)
          ELSE '[]'::jsonb
        END
      ) AS item
      WHERE layout.project_id = duplicate_project
      ORDER BY COALESCE(item->>'id', item::text), layout.last_updated DESC NULLS LAST
    ) deduped_patches;

    SELECT COALESCE(jsonb_agg(item ORDER BY item_key), '[]'::jsonb)
      INTO merged_tests
    FROM (
      SELECT DISTINCT ON (COALESCE(item->>'id', item::text))
        COALESCE(item->>'id', item::text) AS item_key,
        item
      FROM public.panel_layouts layout
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE
          WHEN jsonb_typeof(COALESCE(layout.destructive_tests, '[]'::jsonb)) = 'array'
            THEN COALESCE(layout.destructive_tests, '[]'::jsonb)
          ELSE '[]'::jsonb
        END
      ) AS item
      WHERE layout.project_id = duplicate_project
      ORDER BY COALESCE(item->>'id', item::text), layout.last_updated DESC NULLS LAST
    ) deduped_tests;

    UPDATE public.panel_layouts
    SET
      panels = COALESCE(merged_panels, '[]'::jsonb),
      patches = COALESCE(merged_patches, '[]'::jsonb),
      destructive_tests = COALESCE(merged_tests, '[]'::jsonb),
      last_updated = NOW()
    WHERE id = keeper_id;

    DELETE FROM public.panel_layouts
    WHERE project_id = duplicate_project
      AND id <> keeper_id;
  END LOOP;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.panel_layouts
    GROUP BY project_id
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'panel_layouts still has duplicate project_id rows after merge';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'panel_layouts'
      AND c.contype IN ('u', 'p')
      AND pg_get_constraintdef(c.oid) ILIKE '%(project_id)%'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_index ix
    JOIN pg_class t ON t.oid = ix.indrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    JOIN pg_attribute a
      ON a.attrelid = t.oid
     AND a.attnum = ix.indkey[0]
    WHERE n.nspname = 'public'
      AND t.relname = 'panel_layouts'
      AND ix.indisunique
      AND ix.indnkeyatts = 1
      AND a.attname = 'project_id'
  ) THEN
    ALTER TABLE public.panel_layouts
      ADD CONSTRAINT panel_layouts_project_id_key UNIQUE (project_id);
  END IF;
END $$;
