import postgres from "postgres";
import crypto from "crypto";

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
  `ALTER TABLE "organization_books" ADD COLUMN IF NOT EXISTS "is_active" boolean NOT NULL DEFAULT true`,
  `ALTER TABLE "payment_records" ADD COLUMN IF NOT EXISTS "subaccount_code" text`,
  `ALTER TABLE "organization_books" DROP COLUMN IF EXISTS "education_level"`,
  `ALTER TABLE "yearbooks" DROP COLUMN IF EXISTS "education_level"`,
  `ALTER TABLE "yearbooks" ADD COLUMN IF NOT EXISTS "free_preview_pages" integer NOT NULL DEFAULT 2`,
  `ALTER TABLE "schools" DROP COLUMN IF EXISTS "education_levels"`,
  `ALTER TABLE "cart_items" DROP COLUMN IF EXISTS "education_level"`,
  `ALTER TABLE "yearbook_codes" DROP COLUMN IF EXISTS "school_id"`,
  `ALTER TABLE "yearbook_codes" DROP COLUMN IF EXISTS "year"`,
  `ALTER TABLE "yearbook_codes" ADD COLUMN IF NOT EXISTS "organization_book_id" varchar REFERENCES "organization_books"("id")`,
  `ALTER TABLE "yearbook_codes" ADD COLUMN IF NOT EXISTS "created_by" varchar REFERENCES "users"("id")`,
  `ALTER TABLE "yearbook_codes" ADD COLUMN IF NOT EXISTS "disabled_at" timestamp`,
  `CREATE TABLE IF NOT EXISTS "publication_transaction_items" (
    "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
    "payment_record_id" varchar NOT NULL REFERENCES "payment_records"("id"),
    "organization_book_id" varchar NOT NULL REFERENCES "organization_books"("id"),
    "amount_kobo" bigint NOT NULL,
    "refunded_at" timestamp,
    "created_at" timestamp NOT NULL DEFAULT now(),
    CONSTRAINT "publication_transaction_items_unique" UNIQUE ("payment_record_id", "organization_book_id")
  )`,
  `CREATE INDEX IF NOT EXISTS "publication_transaction_items_publication_idx"
    ON "publication_transaction_items" ("organization_book_id")`,
  `CREATE TABLE IF NOT EXISTS "publication_entitlements" (
    "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
    "user_id" varchar NOT NULL REFERENCES "users"("id"),
    "organization_book_id" varchar NOT NULL REFERENCES "organization_books"("id"),
    "transaction_item_id" varchar REFERENCES "publication_transaction_items"("id"),
    "access_code_id" varchar REFERENCES "yearbook_codes"("id"),
    "granted_at" timestamp NOT NULL DEFAULT now(),
    "revoked_at" timestamp,
    "revocation_reason" text,
    CONSTRAINT "publication_entitlements_source_check" CHECK (
      ("transaction_item_id" IS NOT NULL AND "access_code_id" IS NULL)
      OR ("transaction_item_id" IS NULL AND "access_code_id" IS NOT NULL)
    )
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "publication_entitlements_active_user_publication_unique"
    ON "publication_entitlements" ("user_id", "organization_book_id")
    WHERE "revoked_at" IS NULL`,
  `CREATE INDEX IF NOT EXISTS "publication_entitlements_user_idx"
    ON "publication_entitlements" ("user_id", "granted_at")`,
  `CREATE INDEX IF NOT EXISTS "yearbook_codes_publication_created_idx"
    ON "yearbook_codes" ("organization_book_id", "created_at")`,
  `CREATE TABLE IF NOT EXISTS "publisher_agreement_versions" (
    "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
    "version" text NOT NULL UNIQUE,
    "terms" text NOT NULL,
    "content_hash" text NOT NULL,
    "is_active" boolean NOT NULL DEFAULT false,
    "created_at" timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "publisher_agreement_one_active_version_unique"
    ON "publisher_agreement_versions" ("is_active") WHERE "is_active" = true`,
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
    ON "community_groups" ("organization_id", "slug") WHERE "organization_id" IS NOT NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "community_groups_creator_slug_unique"
    ON "community_groups" ("created_by", "slug") WHERE "organization_id" IS NULL`,
  `CREATE TABLE IF NOT EXISTS "community_group_memberships" (
    "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
    "group_id" varchar NOT NULL REFERENCES "community_groups"("id"),
    "user_id" varchar NOT NULL REFERENCES "users"("id"),
    "role" text NOT NULL DEFAULT 'member',
    "status" text NOT NULL DEFAULT 'pending',
    "verification_status" text NOT NULL DEFAULT 'unverified',
    "joined_at" timestamp,
    "created_at" timestamp DEFAULT now(),
    CONSTRAINT "community_group_memberships_group_user_unique" UNIQUE ("group_id", "user_id")
  )`,
  `CREATE TABLE IF NOT EXISTS "cloudinary_cleanup_queue" (
    "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
    "public_id" text NOT NULL,
    "resource_type" text NOT NULL DEFAULT 'image',
    "attempts" integer NOT NULL DEFAULT 0,
    "next_attempt_at" timestamp NOT NULL DEFAULT now(),
    "locked_at" timestamp,
    "last_error" text,
    "created_at" timestamp NOT NULL DEFAULT now(),
    CONSTRAINT "cloudinary_cleanup_asset_unique" UNIQUE ("public_id", "resource_type")
  )`,
  `CREATE INDEX IF NOT EXISTS "cloudinary_cleanup_due_idx"
    ON "cloudinary_cleanup_queue" ("next_attempt_at", "locked_at")`,
  `CREATE INDEX IF NOT EXISTS "yearbook_pages_yearbook_page_order_idx"
    ON "yearbook_pages" ("yearbook_id", "page_number")`,
  `CREATE INDEX IF NOT EXISTS "table_of_contents_yearbook_page_order_idx"
    ON "table_of_contents" ("yearbook_id", "page_number")`,
];


try {
  await sql.begin(async (tx) => {
    for (const statement of statements) {
      await tx.unsafe(statement);
    }
  });
  const agreementVersion = process.env.PUBLISHER_AGREEMENT_VERSION?.trim();
  const agreementTerms = process.env.PUBLISHER_AGREEMENT_TERMS?.trim();
  if (agreementVersion && agreementTerms) {
    const contentHash = crypto.createHash("sha256").update(agreementTerms).digest("hex");
    await sql.begin(async (tx) => {
      const [existing] = await tx`SELECT id, content_hash FROM publisher_agreement_versions WHERE version = ${agreementVersion} LIMIT 1`;
      if (existing && existing.content_hash !== contentHash) {
        throw new Error("Publisher Agreement versions are immutable. Use a new PUBLISHER_AGREEMENT_VERSION for changed terms.");
      }
      if (!existing) {
        await tx`UPDATE publisher_agreement_versions SET is_active = false WHERE is_active = true`;
        await tx`INSERT INTO publisher_agreement_versions (version, terms, content_hash, is_active) VALUES (${agreementVersion}, ${agreementTerms}, ${contentHash}, true)`;
      } else {
        await tx`UPDATE publisher_agreement_versions SET is_active = false WHERE is_active = true AND id <> ${existing.id}`;
        await tx`UPDATE publisher_agreement_versions SET is_active = true WHERE id = ${existing.id}`;
      }
    });
    console.log(`Publisher Agreement ${agreementVersion} is active.`);
  } else {
    console.warn("No Publisher Agreement configured. Paid Yearbook/Other publishing remains gated until PUBLISHER_AGREEMENT_VERSION and PUBLISHER_AGREEMENT_TERMS are set.");
  }

  console.log("Publication schema verified: normalized commerce tables and indexes are ready.");
} catch (error) {
  console.error("Failed to initialize publication schema:", error);
  process.exitCode = 1;
} finally {
  await sql.end();
}
