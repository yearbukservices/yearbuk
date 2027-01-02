/**
 * Consolidate the remaining repeat-on-startup database repairs into a single
 * versioned migration. This preserves existing Yearbooks and records while
 * making the startup initializer responsible for runtime seeding only.
 */
export const id = "0005_version_initialize_database_schema_repairs";

export const statements = [
  `ALTER TABLE IF EXISTS "memories"
   ADD COLUMN IF NOT EXISTS "user_id" varchar REFERENCES "users"("id")`,
  `ALTER TABLE IF EXISTS "users"
   ADD COLUMN IF NOT EXISTS "two_factor_enabled" boolean NOT NULL DEFAULT false,
   ADD COLUMN IF NOT EXISTS "auth_version" integer NOT NULL DEFAULT 0,
   ADD COLUMN IF NOT EXISTS "two_factor_code" text,
   ADD COLUMN IF NOT EXISTS "two_factor_code_expires_at" timestamp,
   ADD COLUMN IF NOT EXISTS "two_factor_code_sent_at" timestamp,
   ADD COLUMN IF NOT EXISTS "two_factor_code_purpose" text,
   ADD COLUMN IF NOT EXISTS "last_username_change" timestamp`,
  `ALTER TABLE IF EXISTS "table_of_contents" DROP COLUMN IF EXISTS "description"`,
  `CREATE TABLE IF NOT EXISTS "organization_books" (
     "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
     "school_id" varchar NOT NULL REFERENCES "schools"("id"),
     "book_type" text NOT NULL,
     "category" text,
     "custom_category" text,
     "title" text NOT NULL,
     "publication_year" integer,
     "yearbook_id" varchar REFERENCES "yearbooks"("id"),
     "file_url" text,
     "file_public_id" text,
     "file_name" text,
     "mime_type" text,
     "builder_content" jsonb,
     "published_content" jsonb,
     "profile_responses" jsonb NOT NULL DEFAULT '{}'::jsonb,
     "status" text NOT NULL DEFAULT 'draft',
     "is_available_for_sale" boolean NOT NULL DEFAULT false,
     "is_active" boolean NOT NULL DEFAULT true,
     "created_by" varchar NOT NULL REFERENCES "users"("id"),
     "created_at" timestamp DEFAULT now(),
     "updated_at" timestamp DEFAULT now()
   )`,
  `ALTER TABLE "organization_books"
   ADD COLUMN IF NOT EXISTS "category" text,
   ADD COLUMN IF NOT EXISTS "custom_category" text,
   ADD COLUMN IF NOT EXISTS "publication_year" integer,
   ADD COLUMN IF NOT EXISTS "file_url" text,
   ADD COLUMN IF NOT EXISTS "file_public_id" text,
   ADD COLUMN IF NOT EXISTS "file_name" text,
   ADD COLUMN IF NOT EXISTS "mime_type" text,
   ADD COLUMN IF NOT EXISTS "builder_content" jsonb,
   ADD COLUMN IF NOT EXISTS "published_content" jsonb,
   ADD COLUMN IF NOT EXISTS "profile_responses" jsonb NOT NULL DEFAULT '{}'::jsonb,
   ADD COLUMN IF NOT EXISTS "is_available_for_sale" boolean NOT NULL DEFAULT false,
   ADD COLUMN IF NOT EXISTS "is_active" boolean NOT NULL DEFAULT true,
   ADD COLUMN IF NOT EXISTS "updated_at" timestamp DEFAULT now()`,
  `ALTER TABLE "organization_books" DROP COLUMN IF EXISTS "description"`,
  `CREATE INDEX IF NOT EXISTS "organization_books_school_created_idx"
   ON "organization_books" ("school_id", "created_at")`,
  `INSERT INTO "organization_books"
     ("school_id", "book_type", "title", "publication_year", "yearbook_id", "status", "created_by")
   SELECT y."school_id", 'yearbook', y."title", y."year", y."id",
     CASE WHEN y."is_published" THEN 'published' ELSE 'draft' END,
     COALESCE(
       (SELECT u."id" FROM "users" u WHERE u."username" = s."username" LIMIT 1),
       (SELECT u."id" FROM "users" u WHERE u."user_type" = 'super_admin' LIMIT 1)
     )
   FROM "yearbooks" y
   INNER JOIN "schools" s ON s."id" = y."school_id"
   WHERE EXISTS (SELECT 1 FROM "users")
     AND COALESCE(
       (SELECT u."id" FROM "users" u WHERE u."username" = s."username" LIMIT 1),
       (SELECT u."id" FROM "users" u WHERE u."user_type" = 'super_admin' LIMIT 1)
     ) IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM "organization_books" b WHERE b."yearbook_id" = y."id"
     )`,
  `CREATE TABLE IF NOT EXISTS "cloudinary_cleanup_queue" (
     "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
     "public_id" text NOT NULL,
     "resource_type" text NOT NULL DEFAULT 'image',
     "attempts" integer NOT NULL DEFAULT 0,
     "next_attempt_at" timestamp NOT NULL DEFAULT now(),
     "locked_at" timestamp,
     "last_error" text,
     "created_at" timestamp NOT NULL DEFAULT now()
   )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "cloudinary_cleanup_asset_unique"
   ON "cloudinary_cleanup_queue" ("public_id", "resource_type")`,
  `CREATE INDEX IF NOT EXISTS "cloudinary_cleanup_due_idx"
   ON "cloudinary_cleanup_queue" ("next_attempt_at", "locked_at")`,
  `UPDATE "users" SET "role" = 'user' WHERE "role" IN ('viewer', 'school')`,
] as const;
