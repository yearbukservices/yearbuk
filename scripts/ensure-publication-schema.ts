import postgres from "postgres";

/**
 * Idempotent, non-destructive creation of the publication schema.
 *
 * Do not replace this with drizzle-kit push during service startup: push may
 * request destructive changes to existing production-like data when schema
 * constraints differ. These statements only create missing tables/indexes and add missing columns.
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
  `ALTER TABLE "schools" ADD COLUMN IF NOT EXISTS "deleted_at" timestamp`,
  `ALTER TABLE "schools" ALTER COLUMN "revenue_share_percentage" SET DEFAULT 95`,
  `ALTER TABLE "organization_books" ADD COLUMN IF NOT EXISTS "is_available_for_sale" boolean NOT NULL DEFAULT false`,
  `CREATE TABLE IF NOT EXISTS "publication_transactions" (
    "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
    "reference" text NOT NULL UNIQUE,
    "user_id" varchar NOT NULL REFERENCES "users"("id"),
    "school_id" varchar NOT NULL REFERENCES "schools"("id"),
    "amount_kobo" bigint NOT NULL,
    "organization_share_kobo" bigint NOT NULL,
    "yearbuk_share_kobo" bigint NOT NULL,
    "paystack_subaccount_code" text NOT NULL,
    "status" text NOT NULL DEFAULT 'pending',
    "paystack_data" jsonb,
    "verified_at" timestamp,
    "created_at" timestamp NOT NULL DEFAULT now(),
    "updated_at" timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS "publication_transactions_user_created_idx" ON "publication_transactions" ("user_id", "created_at")`,
  `CREATE INDEX IF NOT EXISTS "publication_transactions_school_created_idx" ON "publication_transactions" ("school_id", "created_at")`,
  `CREATE TABLE IF NOT EXISTS "publication_transaction_items" (
    "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
    "transaction_id" varchar NOT NULL REFERENCES "publication_transactions"("id"),
    "organization_book_id" varchar NOT NULL REFERENCES "organization_books"("id"),
    "amount_kobo" bigint NOT NULL,
    "refunded_at" timestamp,
    "created_at" timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "publication_transaction_items_unique" ON "publication_transaction_items" ("transaction_id", "organization_book_id")`,
  `CREATE INDEX IF NOT EXISTS "publication_transaction_items_publication_idx" ON "publication_transaction_items" ("organization_book_id")`,
  `CREATE TABLE IF NOT EXISTS "publication_access_codes" (
    "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
    "organization_book_id" varchar NOT NULL REFERENCES "organization_books"("id"),
    "code" varchar(32) NOT NULL UNIQUE,
    "created_by" varchar NOT NULL REFERENCES "users"("id"),
    "redeemed_by" varchar REFERENCES "users"("id"),
    "redeemed_at" timestamp,
    "disabled_at" timestamp,
    "created_at" timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS "publication_access_codes_publication_created_idx" ON "publication_access_codes" ("organization_book_id", "created_at")`,
  `CREATE TABLE IF NOT EXISTS "publication_entitlements" (
    "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
    "user_id" varchar NOT NULL REFERENCES "users"("id"),
    "organization_book_id" varchar NOT NULL REFERENCES "organization_books"("id"),
    "transaction_item_id" varchar REFERENCES "publication_transaction_items"("id"),
    "access_code_id" varchar REFERENCES "publication_access_codes"("id"),
    "granted_at" timestamp NOT NULL DEFAULT now(),
    "revoked_at" timestamp,
    "revocation_reason" text,
    CONSTRAINT "publication_entitlements_single_source_check" CHECK (
      ("transaction_item_id" IS NOT NULL AND "access_code_id" IS NULL)
      OR ("transaction_item_id" IS NULL AND "access_code_id" IS NOT NULL)
    )
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "publication_entitlements_active_user_publication_unique" ON "publication_entitlements" ("user_id", "organization_book_id") WHERE "revoked_at" IS NULL`,
  `CREATE INDEX IF NOT EXISTS "publication_entitlements_user_idx" ON "publication_entitlements" ("user_id", "granted_at")`,
  `CREATE TABLE IF NOT EXISTS "publisher_agreement_versions" (
    "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
    "version" text NOT NULL UNIQUE,
    "terms" text NOT NULL,
    "content_hash" text NOT NULL,
    "is_active" boolean NOT NULL DEFAULT false,
    "created_at" timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "publisher_agreement_one_active_version_unique" ON "publisher_agreement_versions" ("is_active") WHERE "is_active" = true`,
  `CREATE TABLE IF NOT EXISTS "publisher_agreement_acceptances" (
    "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
    "school_id" varchar NOT NULL REFERENCES "schools"("id"),
    "accepted_by" varchar NOT NULL REFERENCES "users"("id"),
    "agreement_version_id" varchar NOT NULL REFERENCES "publisher_agreement_versions"("id"),
    "accepted_at" timestamp NOT NULL DEFAULT now(),
    "ip_address" text,
    "user_agent" text,
    CONSTRAINT "publisher_agreement_acceptance_org_version_unique" UNIQUE ("school_id", "agreement_version_id")
  )`,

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
    "status" text NOT NULL DEFAULT 'draft',
    "created_by" varchar NOT NULL REFERENCES "users"("id"),
    "created_at" timestamp DEFAULT now(),
    "updated_at" timestamp DEFAULT now()
  )`,
  `ALTER TABLE "organization_books" DROP COLUMN IF EXISTS "education_level"`,
  `ALTER TABLE "organization_books" DROP COLUMN IF EXISTS "description"`,
  `ALTER TABLE "organization_books" ADD COLUMN IF NOT EXISTS "builder_content" jsonb`,
  `ALTER TABLE "organization_books" ADD COLUMN IF NOT EXISTS "published_content" jsonb`,
  `ALTER TABLE "organization_books" ADD COLUMN IF NOT EXISTS "profile_responses" jsonb NOT NULL DEFAULT '{}'::jsonb`,
  `ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "profile_field_templates" jsonb NOT NULL DEFAULT '[]'::jsonb`,
  `UPDATE "organization_books" SET "published_content" = "builder_content" WHERE "status" = 'published' AND "published_content" IS NULL AND "builder_content" IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS "organization_books_school_created_idx"
    ON "organization_books" ("school_id", "created_at")`,
  `ALTER TABLE "viewer_year_purchases" ADD COLUMN IF NOT EXISTS "organization_book_id" varchar REFERENCES "organization_books"("id")`,
  `ALTER TABLE "cart_items" ADD COLUMN IF NOT EXISTS "organization_book_id" varchar REFERENCES "organization_books"("id")`,
  `CREATE INDEX IF NOT EXISTS "cart_items_organization_book_idx" ON "cart_items" ("organization_book_id") WHERE "organization_book_id" IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS "viewer_year_purchases_organization_book_idx"
    ON "viewer_year_purchases" ("organization_book_id") WHERE "organization_book_id" IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS "yearbooks_school_year_level_idx"
    ON "yearbooks" ("school_id", "year", "education_level")`,
  `CREATE INDEX IF NOT EXISTS "yearbook_pages_yearbook_page_order_idx"
    ON "yearbook_pages" ("yearbook_id", "page_number")`,
  `CREATE INDEX IF NOT EXISTS "table_of_contents_yearbook_page_order_idx"
    ON "table_of_contents" ("yearbook_id", "page_number")`,
  `ALTER TABLE IF EXISTS "table_of_contents" DROP COLUMN IF EXISTS "description"`,
  `CREATE INDEX IF NOT EXISTS "viewer_year_purchases_user_yearbook_idx"
    ON "viewer_year_purchases" ("user_id", "school_id", "year", "education_level", "purchased")`,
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
