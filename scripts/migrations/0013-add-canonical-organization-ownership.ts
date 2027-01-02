/**
 * Add canonical Organization ownership and publisher operations alongside the
 * legacy School keys. This is deliberately additive: application code can move
 * table-by-table while old readers and existing entitlements remain valid.
 *
 * The legacy School row is retained as a registration/compatibility record
 * until every application path has moved to organizations.
 */
export const id = "0013_add_canonical_organization_ownership";

export const statements = [
  `ALTER TABLE "organizations"
     ADD COLUMN IF NOT EXISTS "paystack_subaccount_code" text,
     ADD COLUMN IF NOT EXISTS "bank_account_number" text,
     ADD COLUMN IF NOT EXISTS "bank_code" text,
     ADD COLUMN IF NOT EXISTS "subaccount_status" text,
     ADD COLUMN IF NOT EXISTS "revenue_share_percentage" integer,
     ADD COLUMN IF NOT EXISTS "last_bank_account_change" timestamptz,
     ADD COLUMN IF NOT EXISTS "deleted_at" timestamptz,
     ADD COLUMN IF NOT EXISTS "logo_cloudinary_id" text,
     ADD COLUMN IF NOT EXISTS "cover_photo_cloudinary_id" text,
     ADD COLUMN IF NOT EXISTS "motto" text`,
  `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "organization_id" varchar`,
  `ALTER TABLE "yearbooks" ADD COLUMN IF NOT EXISTS "organization_id" varchar`,
  `ALTER TABLE "organization_books" ADD COLUMN IF NOT EXISTS "organization_id" varchar`,
  `ALTER TABLE "memories" ADD COLUMN IF NOT EXISTS "organization_id" varchar`,
  `ALTER TABLE "cart_items" ADD COLUMN IF NOT EXISTS "organization_id" varchar`,
  `ALTER TABLE "payment_records" ADD COLUMN IF NOT EXISTS "organization_id" varchar`,
  `ALTER TABLE "public_upload_links" ADD COLUMN IF NOT EXISTS "organization_id" varchar`,
  `ALTER TABLE "publisher_agreement_acceptances" ADD COLUMN IF NOT EXISTS "organization_id" varchar`,
  `ALTER TABLE "school_gallery_images" ADD COLUMN IF NOT EXISTS "organization_id" varchar`,
  `UPDATE "organizations" AS organization
   SET
     "paystack_subaccount_code" = COALESCE(NULLIF(organization."paystack_subaccount_code", ''), school."paystack_subaccount_code"),
     "bank_account_number" = COALESCE(NULLIF(organization."bank_account_number", ''), school."bank_account_number"),
     "bank_code" = COALESCE(NULLIF(organization."bank_code", ''), school."bank_code"),
     "subaccount_status" = CASE
       WHEN organization."paystack_subaccount_code" IS NULL OR btrim(organization."paystack_subaccount_code") = ''
       THEN school."subaccount_status"
       ELSE organization."subaccount_status"
     END,
     "revenue_share_percentage" = COALESCE(organization."revenue_share_percentage", school."revenue_share_percentage"),
     "last_bank_account_change" = COALESCE(organization."last_bank_account_change", school."last_bank_account_change"),
     "deleted_at" = COALESCE(organization."deleted_at", school."deleted_at"),
     "logo_cloudinary_id" = COALESCE(organization."logo_cloudinary_id", school."logo_cloudinary_id"),
     "cover_photo_cloudinary_id" = COALESCE(organization."cover_photo_cloudinary_id", school."cover_photo_cloudinary_id"),
     "motto" = COALESCE(organization."motto", school."motto"),
     "organization_type" = CASE
       WHEN organization."organization_type" = 'other' THEN school."organization_type"
       ELSE organization."organization_type"
     END
   FROM "schools" AS school
   WHERE school."organization_id" = organization."id"`,
  `UPDATE "users" AS dependent
   SET "organization_id" = school."organization_id"
   FROM "schools" AS school
   WHERE dependent."school_id" = school."id"
     AND dependent."organization_id" IS NULL`,
  `UPDATE "yearbooks" AS dependent
   SET "organization_id" = school."organization_id"
   FROM "schools" AS school
   WHERE dependent."school_id" = school."id"
     AND dependent."organization_id" IS NULL`,
  `UPDATE "organization_books" AS dependent
   SET "organization_id" = school."organization_id"
   FROM "schools" AS school
   WHERE dependent."school_id" = school."id"
     AND dependent."organization_id" IS NULL`,
  `UPDATE "memories" AS dependent
   SET "organization_id" = school."organization_id"
   FROM "schools" AS school
   WHERE dependent."school_id" = school."id"
     AND dependent."organization_id" IS NULL`,
  `UPDATE "cart_items" AS dependent
   SET "organization_id" = school."organization_id"
   FROM "schools" AS school
   WHERE dependent."school_id" = school."id"
     AND dependent."organization_id" IS NULL`,
  `UPDATE "payment_records" AS dependent
   SET "organization_id" = school."organization_id"
   FROM "schools" AS school
   WHERE dependent."school_id" = school."id"
     AND dependent."organization_id" IS NULL`,
  `UPDATE "public_upload_links" AS dependent
   SET "organization_id" = school."organization_id"
   FROM "schools" AS school
   WHERE dependent."school_id" = school."id"
     AND dependent."organization_id" IS NULL`,
  `UPDATE "publisher_agreement_acceptances" AS dependent
   SET "organization_id" = school."organization_id"
   FROM "schools" AS school
   WHERE dependent."school_id" = school."id"
     AND dependent."organization_id" IS NULL`,
  `UPDATE "school_gallery_images" AS dependent
   SET "organization_id" = school."organization_id"
   FROM "schools" AS school
   WHERE dependent."school_id" = school."id"
     AND dependent."organization_id" IS NULL`,
  `DO $migration$
   BEGIN
     IF EXISTS (
       SELECT 1 FROM "schools" school
       WHERE school."organization_id" IS NULL
         AND (
           EXISTS (SELECT 1 FROM "users" dependent WHERE dependent."school_id" = school."id")
           OR EXISTS (SELECT 1 FROM "yearbooks" dependent WHERE dependent."school_id" = school."id")
           OR EXISTS (SELECT 1 FROM "organization_books" dependent WHERE dependent."school_id" = school."id")
           OR EXISTS (SELECT 1 FROM "memories" dependent WHERE dependent."school_id" = school."id")
           OR EXISTS (SELECT 1 FROM "cart_items" dependent WHERE dependent."school_id" = school."id")
           OR EXISTS (SELECT 1 FROM "payment_records" dependent WHERE dependent."school_id" = school."id")
           OR EXISTS (SELECT 1 FROM "public_upload_links" dependent WHERE dependent."school_id" = school."id")
           OR EXISTS (SELECT 1 FROM "publisher_agreement_acceptances" dependent WHERE dependent."school_id" = school."id")
           OR EXISTS (SELECT 1 FROM "school_gallery_images" dependent WHERE dependent."school_id" = school."id")
         )
     ) THEN
       RAISE EXCEPTION 'Organization ownership migration blocked: dependent School rows are not linked to a canonical Organization';
     END IF;

     IF EXISTS (
       SELECT 1 FROM (
         SELECT organization_id FROM "users" WHERE school_id IS NOT NULL
         UNION ALL SELECT organization_id FROM "yearbooks"
         UNION ALL SELECT organization_id FROM "organization_books"
         UNION ALL SELECT organization_id FROM "memories"
         UNION ALL SELECT organization_id FROM "cart_items" WHERE school_id IS NOT NULL
         UNION ALL SELECT organization_id FROM "payment_records" WHERE school_id IS NOT NULL
         UNION ALL SELECT organization_id FROM "public_upload_links"
         UNION ALL SELECT organization_id FROM "publisher_agreement_acceptances"
         UNION ALL SELECT organization_id FROM "school_gallery_images"
       ) ownership
       WHERE organization_id IS NULL
     ) THEN
       RAISE EXCEPTION 'Organization ownership migration blocked: one or more dependent rows could not be backfilled';
     END IF;
   END
   $migration$`,
  `UPDATE "organizations"
   SET "subaccount_status" = COALESCE("subaccount_status", 'pending'),
       "revenue_share_percentage" = COALESCE("revenue_share_percentage", 95)`,
  `ALTER TABLE "organizations"
     ALTER COLUMN "subaccount_status" SET DEFAULT 'pending',
     ALTER COLUMN "subaccount_status" SET NOT NULL,
     ALTER COLUMN "revenue_share_percentage" SET DEFAULT 95,
     ALTER COLUMN "revenue_share_percentage" SET NOT NULL`,
  `ALTER TABLE "users" ADD CONSTRAINT "users_organization_id_organizations_fk" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")`,
  `ALTER TABLE "yearbooks" ALTER COLUMN "organization_id" SET NOT NULL`,
  `ALTER TABLE "yearbooks" ADD CONSTRAINT "yearbooks_organization_id_organizations_fk" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")`,
  `ALTER TABLE "organization_books" ALTER COLUMN "organization_id" SET NOT NULL`,
  `ALTER TABLE "organization_books" ADD CONSTRAINT "organization_books_organization_id_organizations_fk" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")`,
  `ALTER TABLE "memories" ALTER COLUMN "organization_id" SET NOT NULL`,
  `ALTER TABLE "memories" ADD CONSTRAINT "memories_organization_id_organizations_fk" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")`,
  `ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_organization_id_organizations_fk" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")`,
  `ALTER TABLE "payment_records" ADD CONSTRAINT "payment_records_organization_id_organizations_fk" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")`,
  `ALTER TABLE "public_upload_links" ALTER COLUMN "organization_id" SET NOT NULL`,
  `ALTER TABLE "public_upload_links" ADD CONSTRAINT "public_upload_links_organization_id_organizations_fk" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")`,
  `ALTER TABLE "publisher_agreement_acceptances" ALTER COLUMN "organization_id" SET NOT NULL`,
  `ALTER TABLE "publisher_agreement_acceptances" ADD CONSTRAINT "publisher_agreement_acceptances_organization_id_organizations_fk" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")`,
  `ALTER TABLE "school_gallery_images" ALTER COLUMN "organization_id" SET NOT NULL`,
  `ALTER TABLE "school_gallery_images" ADD CONSTRAINT "school_gallery_images_organization_id_organizations_fk" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")`,
  `CREATE INDEX IF NOT EXISTS "users_organization_id_idx" ON "users" ("organization_id") WHERE "organization_id" IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS "yearbooks_organization_year_idx" ON "yearbooks" ("organization_id", "year")`,
  `CREATE INDEX IF NOT EXISTS "organization_books_organization_created_idx" ON "organization_books" ("organization_id", "created_at")`,
  `CREATE INDEX IF NOT EXISTS "memories_organization_created_idx" ON "memories" ("organization_id", "created_at")`,
  `CREATE INDEX IF NOT EXISTS "cart_items_organization_idx" ON "cart_items" ("organization_id") WHERE "organization_id" IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS "payment_records_organization_status_created_idx" ON "payment_records" ("organization_id", "status", "created_at") WHERE "organization_id" IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS "public_upload_links_organization_created_idx" ON "public_upload_links" ("organization_id", "created_at")`,
  `CREATE INDEX IF NOT EXISTS "publisher_agreement_acceptances_organization_version_idx" ON "publisher_agreement_acceptances" ("organization_id", "agreement_version_id")`,
  `CREATE INDEX IF NOT EXISTS "school_gallery_images_organization_created_idx" ON "school_gallery_images" ("organization_id", "created_at")`,
] as const;
