/**
 * Add missing indexes for the application's high-frequency lookup paths and
 * restore unique guarantees already declared by the Drizzle schema.
 */
export const id = "0007_core_query_indexes_and_unique_keys";

export const statements = [
  `DO $migration$
   BEGIN
     IF EXISTS (SELECT 1 FROM payment_records GROUP BY reference HAVING count(*) > 1) THEN
       RAISE EXCEPTION 'Cannot add unique payment reference index: duplicate payment references exist';
     END IF;
     IF EXISTS (SELECT 1 FROM public_upload_links GROUP BY link_code HAVING count(*) > 1) THEN
       RAISE EXCEPTION 'Cannot add unique upload link index: duplicate link codes exist';
     END IF;
     IF EXISTS (SELECT 1 FROM yearbook_codes GROUP BY code HAVING count(*) > 1) THEN
       RAISE EXCEPTION 'Cannot add unique yearbook code index: duplicate codes exist';
     END IF;
   END
   $migration$`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "payment_records_reference_unique"
   ON "payment_records" ("reference")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "public_upload_links_link_code_unique"
   ON "public_upload_links" ("link_code")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "yearbook_codes_code_unique"
   ON "yearbook_codes" ("code")`,
  `DROP INDEX IF EXISTS "yearbooks_school_year_level_idx"`,
  `CREATE INDEX IF NOT EXISTS "yearbooks_school_year_idx"
   ON "yearbooks" ("school_id", "year")`,
  `CREATE INDEX IF NOT EXISTS "cart_items_user_added_idx"
   ON "cart_items" ("user_id", "added_at" DESC)`,
  `CREATE INDEX IF NOT EXISTS "cart_items_school_idx"
   ON "cart_items" ("school_id")`,
  `CREATE INDEX IF NOT EXISTS "cart_items_user_publication_idx"
   ON "cart_items" ("user_id", "organization_book_id")
   WHERE "organization_book_id" IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS "memories_school_created_idx"
   ON "memories" ("school_id", "created_at" DESC)`,
  `CREATE INDEX IF NOT EXISTS "memories_user_created_idx"
   ON "memories" ("user_id", "created_at" DESC)
   WHERE "user_id" IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS "notifications_user_read_created_idx"
   ON "notifications" ("user_id", "is_read", "created_at" DESC)`,
  `CREATE INDEX IF NOT EXISTS "payment_records_user_created_idx"
   ON "payment_records" ("user_id", "created_at" DESC)`,
  `CREATE INDEX IF NOT EXISTS "payment_records_school_status_created_idx"
   ON "payment_records" ("school_id", "status", "created_at" DESC)
   WHERE "school_id" IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS "school_gallery_images_school_created_idx"
   ON "school_gallery_images" ("school_id", "created_at" DESC)`,
  `CREATE INDEX IF NOT EXISTS "public_upload_links_school_created_idx"
   ON "public_upload_links" ("school_id", "created_at" DESC)`,
  `CREATE INDEX IF NOT EXISTS "photo_tags_memory_idx"
   ON "photo_tags" ("memory_id")`,
  `CREATE INDEX IF NOT EXISTS "photo_tags_tagged_user_idx"
   ON "photo_tags" ("tagged_user_id")`,
  `CREATE INDEX IF NOT EXISTS "login_activity_user_created_idx"
   ON "login_activity" ("user_id", "created_at" DESC)`,
  `CREATE INDEX IF NOT EXISTS "recent_searches_user_created_idx"
   ON "recent_searches" ("user_id", "created_at" DESC)`,
  `CREATE INDEX IF NOT EXISTS "yearbook_price_history_yearbook_changed_idx"
   ON "yearbook_price_history" ("yearbook_id", "changed_at" DESC)`,
] as const;
