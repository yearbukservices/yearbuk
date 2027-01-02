/**
 * Remove obsolete page/TOC version-link columns. The active page workflow uses
 * yearbook_pages.status and table_of_contents.is_draft; PDF batch tracking stays.
 * Non-default legacy values block the migration rather than being discarded.
 */
export const id = "0012_retire_unused_yearbook_version_columns";

export const statements = [
  `DO $migration$
   DECLARE
     has_unsafe_data boolean;
   BEGIN
     IF EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'yearbook_pages' AND column_name = 'is_draft'
     ) THEN
       EXECUTE 'SELECT EXISTS (SELECT 1 FROM yearbook_pages WHERE is_draft IS DISTINCT FROM false)'
       INTO has_unsafe_data;
       IF has_unsafe_data THEN
         RAISE EXCEPTION 'yearbook_pages.is_draft contains values that must be reconciled before removal';
       END IF;
     END IF;

     IF EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'yearbook_pages' AND column_name = 'published_page_id'
     ) THEN
       EXECUTE 'SELECT EXISTS (SELECT 1 FROM yearbook_pages WHERE published_page_id IS NOT NULL)'
       INTO has_unsafe_data;
       IF has_unsafe_data THEN
         RAISE EXCEPTION 'yearbook_pages.published_page_id contains references that must be reconciled before removal';
       END IF;
     END IF;

     IF EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'yearbook_pages' AND column_name = 'original_page_id'
     ) THEN
       EXECUTE 'SELECT EXISTS (SELECT 1 FROM yearbook_pages WHERE original_page_id IS NOT NULL)'
       INTO has_unsafe_data;
       IF has_unsafe_data THEN
         RAISE EXCEPTION 'yearbook_pages.original_page_id contains references that must be reconciled before removal';
       END IF;
     END IF;

     IF EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'table_of_contents' AND column_name = 'published_toc_id'
     ) THEN
       EXECUTE 'SELECT EXISTS (SELECT 1 FROM table_of_contents WHERE published_toc_id IS NOT NULL)'
       INTO has_unsafe_data;
       IF has_unsafe_data THEN
         RAISE EXCEPTION 'table_of_contents.published_toc_id contains references that must be reconciled before removal';
       END IF;
     END IF;
   END
   $migration$`,
  `ALTER TABLE IF EXISTS "yearbook_pages"
   DROP COLUMN IF EXISTS "is_draft",
   DROP COLUMN IF EXISTS "published_page_id",
   DROP COLUMN IF EXISTS "original_page_id"`,
  `ALTER TABLE IF EXISTS "table_of_contents"
   DROP COLUMN IF EXISTS "published_toc_id"`,
] as const;
