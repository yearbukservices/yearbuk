import postgres from "postgres";

/**
 * Idempotent, non-destructive creation of the publication schema.
 *
 * Do not replace this with drizzle-kit push during service startup: push may
 * request destructive changes to existing production-like data when schema
 * constraints differ. These statements only create missing tables/indexes.
 */
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required to initialize publication tables");

const sql = postgres(databaseUrl, {
  max: 1,
  connect_timeout: 15,
  prepare: false,
  onnotice: () => {},
});

const statements = [
  `CREATE TABLE IF NOT EXISTS "community_groups" (
    "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
    "organization_id" varchar REFERENCES "organizations"("id"),
    "name" text NOT NULL,
    "slug" text NOT NULL,
    "group_type" text NOT NULL DEFAULT 'community',
    "description" text,
    "metadata" json DEFAULT '{}'::json,
    "visibility" text NOT NULL DEFAULT 'private',
    "approval_status" text NOT NULL DEFAULT 'pending',
    "is_official" boolean NOT NULL DEFAULT false,
    "start_date" timestamp,
    "end_date" timestamp,
    "created_by" varchar NOT NULL REFERENCES "users"("id"),
    "created_at" timestamp DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "community_groups_org_slug_unique"
    ON "community_groups" ("organization_id", "slug")
    WHERE "organization_id" IS NOT NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "community_groups_creator_slug_unique"
    ON "community_groups" ("created_by", "slug")
    WHERE "organization_id" IS NULL`,
  `CREATE TABLE IF NOT EXISTS "community_group_memberships" (
    "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
    "group_id" varchar NOT NULL REFERENCES "community_groups"("id"),
    "user_id" varchar NOT NULL REFERENCES "users"("id"),
    "role" text NOT NULL DEFAULT 'member',
    "status" text NOT NULL DEFAULT 'pending',
    "verification_status" text NOT NULL DEFAULT 'unverified',
    "joined_at" timestamp,
    "created_at" timestamp DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "community_group_memberships_group_user_unique"
    ON "community_group_memberships" ("group_id", "user_id")`,
  `CREATE TABLE IF NOT EXISTS "interactive_yearbooks" (
    "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
    "school_id" varchar REFERENCES "schools"("id"),
    "education_level" text NOT NULL DEFAULT 'secondary',
    "organization_id" varchar REFERENCES "organizations"("id"),
    "group_id" varchar REFERENCES "community_groups"("id"),
    "title" text NOT NULL,
    "slug" text NOT NULL,
    "description" text,
    "cover_image_url" text,
    "visibility" text NOT NULL DEFAULT 'members',
    "status" text NOT NULL DEFAULT 'draft',
    "created_by" varchar NOT NULL REFERENCES "users"("id"),
    "created_at" timestamp DEFAULT now(),
    "published_at" timestamp
  )`,
  `ALTER TABLE "interactive_yearbooks"
    ADD COLUMN IF NOT EXISTS "school_id" varchar REFERENCES "schools"("id"),
    ADD COLUMN IF NOT EXISTS "education_level" text NOT NULL DEFAULT 'secondary'`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "interactive_yearbooks_school_level_slug_unique"
    ON "interactive_yearbooks" ("school_id", "education_level", "slug")
    WHERE "school_id" IS NOT NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "interactive_yearbooks_org_slug_unique"
    ON "interactive_yearbooks" ("organization_id", "slug")
    WHERE "school_id" IS NULL AND "organization_id" IS NOT NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "interactive_yearbooks_creator_slug_unique"
    ON "interactive_yearbooks" ("created_by", "slug")
    WHERE "school_id" IS NULL AND "organization_id" IS NULL`,
  `CREATE TABLE IF NOT EXISTS "interactive_yearbook_profiles" (
    "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
    "interactive_yearbook_id" varchar NOT NULL REFERENCES "interactive_yearbooks"("id"),
    "user_id" varchar NOT NULL REFERENCES "users"("id"),
    "headline" text,
    "bio" text,
    "department" text,
    "programme" text,
    "class_name" text,
    "admission_year" integer,
    "graduation_year" integer,
    "achievements" json DEFAULT '[]'::json,
    "custom_fields" json DEFAULT '{}'::json,
    "visibility" text NOT NULL DEFAULT 'members',
    "status" text NOT NULL DEFAULT 'pending',
    "reviewed_by" varchar REFERENCES "users"("id"),
    "reviewed_at" timestamp,
    "created_at" timestamp DEFAULT now(),
    "updated_at" timestamp DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "interactive_yearbook_profiles_yearbook_user_unique"
    ON "interactive_yearbook_profiles" ("interactive_yearbook_id", "user_id")`,
  `CREATE TABLE IF NOT EXISTS "interactive_yearbook_events" (
    "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
    "interactive_yearbook_id" varchar NOT NULL REFERENCES "interactive_yearbooks"("id"),
    "title" text NOT NULL,
    "description" text,
    "event_date" timestamp,
    "location" text,
    "cover_image_url" text,
    "metadata" json DEFAULT '{}'::json,
    "visibility" text NOT NULL DEFAULT 'members',
    "status" text NOT NULL DEFAULT 'pending',
    "created_by" varchar NOT NULL REFERENCES "users"("id"),
    "reviewed_by" varchar REFERENCES "users"("id"),
    "reviewed_at" timestamp,
    "created_at" timestamp DEFAULT now(),
    "updated_at" timestamp DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS "interactive_yearbook_memories" (
    "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
    "interactive_yearbook_id" varchar NOT NULL REFERENCES "interactive_yearbooks"("id"),
    "event_id" varchar REFERENCES "interactive_yearbook_events"("id"),
    "user_id" varchar NOT NULL REFERENCES "users"("id"),
    "title" text NOT NULL,
    "description" text,
    "media_url" text NOT NULL,
    "cloudinary_public_id" text,
    "media_type" text NOT NULL DEFAULT 'image',
    "event_date" timestamp,
    "category" text,
    "tags" json DEFAULT '[]'::json,
    "visibility" text NOT NULL DEFAULT 'members',
    "status" text NOT NULL DEFAULT 'pending',
    "reviewed_by" varchar REFERENCES "users"("id"),
    "reviewed_at" timestamp,
    "created_at" timestamp DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS "interactive_yearbook_pages" (
    "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
    "interactive_yearbook_id" varchar NOT NULL REFERENCES "interactive_yearbooks"("id"),
    "template_key" text NOT NULL,
    "title" text NOT NULL,
    "page_order" integer NOT NULL DEFAULT 0,
    "content" jsonb NOT NULL DEFAULT '{}'::jsonb,
    "created_at" timestamp DEFAULT now(),
    "updated_at" timestamp DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS "interactive_yearbook_pages_yearbook_order_idx"
    ON "interactive_yearbook_pages" ("interactive_yearbook_id", "page_order")`,
  `CREATE TABLE IF NOT EXISTS "organization_books" (
    "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
    "school_id" varchar NOT NULL REFERENCES "schools"("id"),
    "book_type" text NOT NULL,
    "category" text,
    "custom_category" text,
    "title" text NOT NULL,
    "description" text,
    "publication_year" integer,
    "education_level" text DEFAULT 'secondary',
    "yearbook_id" varchar REFERENCES "yearbooks"("id"),
    "interactive_yearbook_id" varchar REFERENCES "interactive_yearbooks"("id"),
    "file_url" text,
    "file_public_id" text,
    "file_name" text,
    "mime_type" text,
    "status" text NOT NULL DEFAULT 'draft',
    "created_by" varchar NOT NULL REFERENCES "users"("id"),
    "created_at" timestamp DEFAULT now(),
    "updated_at" timestamp DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS "organization_books_school_created_idx"
    ON "organization_books" ("school_id", "created_at")`,
];

try {
  await sql.begin(async (tx) => {
    for (const statement of statements) {
      await tx.unsafe(statement);
    }
  });
  console.log("Publication schema verified: missing tables and indexes created without truncating existing data.");
} catch (error) {
  console.error("Failed to initialize publication schema:", error);
  process.exitCode = 1;
} finally {
  await sql.end();
}
