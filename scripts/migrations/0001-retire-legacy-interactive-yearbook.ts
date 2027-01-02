/**
 * Retire the obsolete page-based Interactive Yearbook schema.
 *
 * This is deliberately a one-time, versioned migration. It does not touch
 * the current interactive Yearbuk builder, traditional Yearbooks, or any
 * Cloudinary assets.
 */
export const id = "0001_retire_legacy_interactive_yearbook";

export const statements = [
  `ALTER TABLE IF EXISTS "organization_books"
   DROP COLUMN IF EXISTS "interactive_yearbook_id"`,
  `DROP TABLE IF EXISTS "interactive_yearbook_memories"`,
  `DROP TABLE IF EXISTS "interactive_yearbook_events"`,
  `DROP TABLE IF EXISTS "interactive_yearbook_profiles"`,
  `DROP TABLE IF EXISTS "interactive_yearbook_pages"`,
  `DROP TABLE IF EXISTS "interactive_yearbooks"`,
] as const;
