import { Pool } from "pg";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

async function run() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  const admin = new Pool({ connectionString: process.env.DATABASE_URL });
  const databaseName = `yearbuk_legacy_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const quotedName = `"${databaseName}"`;
  const legacyUrl = new URL(process.env.DATABASE_URL);
  legacyUrl.pathname = `/${databaseName}`;

  try {
    await admin.query(`CREATE DATABASE ${quotedName}`);
    const legacy = new Pool({ connectionString: legacyUrl.toString() });
    try {
      await legacy.query(`
        CREATE TABLE users (
          id varchar PRIMARY KEY,
          username text,
          password text,
          user_type text,
          role text,
          first_name text,
          last_name text,
          full_name text,
          date_of_birth date,
          school_id varchar,
          created_at timestamp
        )
      `);
      await legacy.query(`
        CREATE TABLE schools (
          id varchar PRIMARY KEY,
          username text NOT NULL,
          name text NOT NULL,
          address text,
          country text NOT NULL,
          state text,
          city text NOT NULL,
          email text NOT NULL,
          phone_number text NOT NULL,
          website text,
          year_founded integer,
          registration_number text,
          accreditation_cloudinary_id text,
          logo text,
          approval_status text,
          revenue_share_percentage numeric DEFAULT 95,
          is_email_verified boolean,
          approved_by varchar,
          approved_at timestamp,
          cover_photo text,
          about_description text
        )
      `);
      await legacy.query(`
        CREATE TABLE alumni_requests (
          id varchar PRIMARY KEY, user_id varchar NOT NULL, school_id varchar NOT NULL,
          full_name text NOT NULL, admission_year text NOT NULL, graduation_year text NOT NULL,
          status text NOT NULL DEFAULT 'pending'
        )
      `);
      await legacy.query(`
        CREATE TABLE alumni_badges (
          id varchar PRIMARY KEY, user_id varchar NOT NULL, school text NOT NULL,
          full_name text NOT NULL, graduation_year text NOT NULL, admission_year text NOT NULL,
          status text NOT NULL DEFAULT 'pending'
        )
      `);
      await legacy.query(`
        CREATE TABLE year_purchases (
          id varchar PRIMARY KEY, school_id varchar NOT NULL, year integer NOT NULL,
          purchased boolean DEFAULT false, purchase_date timestamp, price text,
          payment_reference text, unlocked_by_admin boolean DEFAULT false,
          created_at timestamp DEFAULT now()
        )
      `);
      await legacy.query(`
        CREATE TABLE yearbook_codes (
          id varchar PRIMARY KEY, school_id varchar NOT NULL, year integer NOT NULL,
          code varchar(14) NOT NULL, is_used boolean DEFAULT false,
          created_at timestamp DEFAULT now()
        )
      `);
      await legacy.query(`
        CREATE TABLE viewer_year_purchases (
          id varchar PRIMARY KEY, user_id varchar NOT NULL, school_id varchar NOT NULL,
          year integer NOT NULL, purchased boolean DEFAULT false, purchase_date timestamp,
          price text, payment_reference text, created_at timestamp DEFAULT now()
        )
      `);
      await legacy.query(`
        CREATE TABLE cart_items (
          id varchar PRIMARY KEY, user_id varchar NOT NULL, item_type text NOT NULL,
          school_id varchar, organization_book_id varchar, year integer, price text,
          added_at timestamp DEFAULT now()
        )
      `);
      await legacy.query(`
        CREATE TABLE yearbooks (
          id varchar PRIMARY KEY, school_id varchar NOT NULL, year integer NOT NULL,
          title text NOT NULL, is_published boolean NOT NULL DEFAULT false, price text
        )
      `);
      await legacy.query(`
        CREATE TABLE table_of_contents (
          id varchar PRIMARY KEY, yearbook_id varchar, page_number integer, description text,
          is_draft boolean DEFAULT true, published_toc_id varchar
        )
      `);
      await legacy.query(`
        CREATE TABLE yearbook_pages (
          id varchar PRIMARY KEY, yearbook_id varchar NOT NULL, page_number integer NOT NULL,
          status text DEFAULT 'draft', is_draft boolean DEFAULT false,
          published_page_id varchar, original_page_id varchar, pdf_upload_batch_id varchar
        )
      `);
      await legacy.query(`
        CREATE TABLE payment_records (
          id varchar PRIMARY KEY, reference text NOT NULL, user_id varchar,
          school_id varchar, status text, created_at timestamp DEFAULT now()
        )
      `);
      await legacy.query(`
        CREATE TABLE public_upload_links (
          id varchar PRIMARY KEY, school_id varchar, link_code varchar(19), created_at timestamp DEFAULT now()
        )
      `);
      await legacy.query(`
        CREATE TABLE notifications (
          id varchar PRIMARY KEY, user_id varchar, is_read boolean, created_at timestamp DEFAULT now()
        )
      `);
      await legacy.query(`
        CREATE TABLE school_gallery_images (
          id varchar PRIMARY KEY, school_id varchar, created_at timestamp DEFAULT now()
        )
      `);
      await legacy.query(`
        CREATE TABLE photo_tags (
          id varchar PRIMARY KEY, memory_id varchar, tagged_user_id varchar, created_at timestamp DEFAULT now()
        )
      `);
      await legacy.query(`
        CREATE TABLE login_activity (
          id varchar PRIMARY KEY, user_id varchar, created_at timestamp DEFAULT now()
        )
      `);
      await legacy.query(`
        CREATE TABLE recent_searches (
          id varchar PRIMARY KEY, user_id varchar, created_at timestamp DEFAULT now()
        )
      `);
      await legacy.query(`
        CREATE TABLE yearbook_price_history (
          id varchar PRIMARY KEY, yearbook_id varchar, old_price text NOT NULL, new_price text NOT NULL,
          changed_by varchar, changed_at timestamp DEFAULT now()
        )
      `);
      await legacy.query(`
        CREATE TABLE memories (
          id varchar PRIMARY KEY, school_id varchar NOT NULL, title text NOT NULL,
          image_url text NOT NULL, event_date text NOT NULL, year integer NOT NULL,
          created_at timestamp DEFAULT now()
        )
      `);
      await legacy.query("INSERT INTO memories (id, school_id, title, image_url, event_date, year) VALUES ('legacy-memory-1', 'legacy-school-1', 'Legacy memory', '/legacy.jpg', '2006', 2006)");
      await legacy.query("INSERT INTO alumni_requests (id, user_id, school_id, full_name, admission_year, graduation_year) VALUES ('legacy-request-1', 'legacy-user-1', 'legacy-school-1', 'Legacy User', '2000', '2006')");
      await legacy.query("INSERT INTO alumni_badges (id, user_id, school, full_name, graduation_year, admission_year, status) VALUES ('legacy-badge-1', 'legacy-user-1', 'Legacy School', 'Legacy User', '2006', '2000', 'verified')");
      await legacy.query("INSERT INTO year_purchases (id, school_id, year) VALUES ('legacy-school-purchase-1', 'legacy-school-1', 2006)");
      await legacy.query("INSERT INTO yearbook_codes (id, school_id, year, code) VALUES ('legacy-code-1', 'legacy-school-1', 2006, '0000-0000-0001')");
      await legacy.query("INSERT INTO viewer_year_purchases (id, user_id, school_id, year) VALUES ('legacy-viewer-purchase-1', 'legacy-user-1', 'legacy-school-1', 2006)");
      await legacy.query("INSERT INTO cart_items (id, user_id, item_type, school_id, year, price) VALUES ('legacy-cart-1', 'legacy-user-1', 'yearbook', 'legacy-school-1', 2006, '2500.00')");
      await legacy.query("INSERT INTO yearbooks (id, school_id, year, title, price) VALUES ('legacy-yearbook-1', 'legacy-school-1', 2006, 'Legacy Yearbook', '2500.00')");
      await legacy.query("INSERT INTO yearbook_pages (id, yearbook_id, page_number, status, pdf_upload_batch_id) VALUES ('legacy-page-1', 'legacy-yearbook-1', 1, 'draft', 'legacy-batch-1')");
      await legacy.query("INSERT INTO table_of_contents (id, yearbook_id, page_number, description, is_draft) VALUES ('legacy-toc-1', 'legacy-yearbook-1', 1, 'Legacy TOC entry', true)");
      await legacy.query("INSERT INTO yearbook_price_history (id, yearbook_id, old_price, new_price, changed_by) VALUES ('legacy-price-history-1', 'legacy-yearbook-1', '2000.00', '2500.00', 'legacy-user-1')");
      await legacy.query("INSERT INTO users (id, username, role) VALUES ('legacy-user-1', 'legacy', 'user')");
      await legacy.query(`
        INSERT INTO schools (id, username, name, country, city, email, phone_number)
        VALUES ('legacy-school-1', 'legacy-school', 'Legacy School', 'Nigeria', 'Lagos', 'school@example.test', '+234000000000')
      `);
    } finally {
      await legacy.end();
    }

    // Run twice to prove both the old-schema upgrade and repeatability.
    for (let attempt = 0; attempt < 2; attempt++) {
      execFileSync("npx", ["tsx", "scripts/migrate-legacy-schema.ts"], {
        stdio: "inherit",
        env: { ...process.env, DATABASE_URL: legacyUrl.toString(), NODE_ENV: "test" },
      });
    }

    // Simulate a legacy School record whose profile media was not copied
    // into its already-created canonical Organization row.
    const prepareBackfill = new Pool({ connectionString: legacyUrl.toString() });
    try {
      await prepareBackfill.query(
        `UPDATE schools
         SET logo = 'legacy-logo.png', cover_photo = 'legacy-cover.png',
             about_description = 'Legacy organization description'
         WHERE id = 'legacy-school-1'`
      );
      await prepareBackfill.query(
        `UPDATE memories SET created_at = '2026-12-31 12:34:56'
         WHERE id = 'legacy-memory-1'`
      );
      await prepareBackfill.query(`
        UPDATE organizations AS organization
        SET logo = NULL, cover_photo = NULL, description = NULL
        FROM schools AS school
        WHERE school.organization_id = organization.id
          AND school.id = 'legacy-school-1'
      `);
    } finally {
      await prepareBackfill.end();
    }

    // Apply the versioned schema migrations twice against this isolated legacy
    // database to verify both upgrade behavior and idempotency.
    for (let attempt = 0; attempt < 2; attempt++) {
      execFileSync("npx", ["tsx", "scripts/run-migrations.ts"], {
        stdio: "inherit",
        env: { ...process.env, DATABASE_URL: legacyUrl.toString(), NODE_ENV: "test" },
      });
    }

    const verify = new Pool({ connectionString: legacyUrl.toString() });
    try {
      const required = await verify.query(`
        SELECT table_name, column_name
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND ((table_name = 'users' AND column_name IN ('verification_reminder_7_sent_at', 'verification_reminder_14_sent_at'))
            OR (table_name = 'schools' AND column_name IN ('organization_id', 'organization_type', 'verification_reminder_7_sent_at', 'verification_reminder_14_sent_at'))
            OR (table_name = 'memories' AND column_name = 'user_id')
            OR (table_name = 'users' AND column_name IN ('two_factor_enabled', 'auth_version', 'two_factor_code', 'two_factor_code_expires_at', 'two_factor_code_sent_at', 'two_factor_code_purpose', 'last_username_change'))
            OR (table_name = 'organization_books' AND column_name IN ('builder_content', 'published_content', 'profile_responses', 'is_available_for_sale', 'is_active'))
            OR (table_name = 'cloudinary_cleanup_queue' AND column_name IN ('public_id', 'resource_type', 'attempts', 'next_attempt_at', 'locked_at', 'last_error'))
            OR (table_name = 'schools' AND column_name = 'deleted_at')
            OR (table_name = 'payment_records' AND column_name = 'subaccount_code')
            OR (table_name = 'yearbooks' AND column_name = 'free_preview_pages')
            OR (table_name = 'yearbook_codes' AND column_name IN ('organization_book_id', 'created_by', 'disabled_at'))
            OR (table_name = 'publication_transaction_items' AND column_name = 'amount_kobo')
            OR (table_name = 'publication_entitlements' AND column_name = 'revoked_at')
            OR (table_name = 'publisher_agreement_versions' AND column_name = 'version')
            OR (table_name = 'publisher_agreement_acceptances' AND column_name = 'agreement_version_id')
            OR (table_name = 'community_groups' AND column_name = 'slug')
            OR (table_name = 'community_group_memberships' AND column_name = 'group_id'))
      `);
      const found = new Set(required.rows.map((row) => `${row.table_name}.${row.column_name}`));
      for (const key of [
        "users.verification_reminder_7_sent_at",
        "users.verification_reminder_14_sent_at",
        "schools.organization_id",
        "schools.organization_type",
        "schools.verification_reminder_7_sent_at",
        "schools.verification_reminder_14_sent_at",
        "memories.user_id",
        "users.two_factor_enabled",
        "users.auth_version",
        "users.two_factor_code",
        "users.two_factor_code_expires_at",
        "users.two_factor_code_sent_at",
        "users.two_factor_code_purpose",
        "users.last_username_change",
        "organization_books.builder_content",
        "organization_books.published_content",
        "organization_books.profile_responses",
        "organization_books.is_available_for_sale",
        "organization_books.is_active",
        "cloudinary_cleanup_queue.public_id",
        "cloudinary_cleanup_queue.resource_type",
        "cloudinary_cleanup_queue.attempts",
        "cloudinary_cleanup_queue.next_attempt_at",
        "cloudinary_cleanup_queue.locked_at",
        "cloudinary_cleanup_queue.last_error",
        "schools.deleted_at",
        "payment_records.subaccount_code",
        "yearbooks.free_preview_pages",
        "yearbook_codes.organization_book_id",
        "yearbook_codes.created_by",
        "yearbook_codes.disabled_at",
        "publication_transaction_items.amount_kobo",
        "publication_entitlements.revoked_at",
        "publisher_agreement_versions.version",
        "publisher_agreement_acceptances.agreement_version_id",
        "community_groups.slug",
        "community_group_memberships.group_id",
      ]) {
        if (!found.has(key)) throw new Error(`Migration did not create ${key}`);
      }

      const retiredEducationColumns = await verify.query(`
        SELECT table_name, column_name
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND (
            column_name IN ('education_level', 'education_levels')
            OR (table_name = 'table_of_contents' AND column_name = 'description')
            OR (table_name = 'organization_books' AND column_name = 'description')
            OR (table_name = 'yearbook_codes' AND column_name IN ('school_id', 'year'))
          )
      `);
      if (retiredEducationColumns.rows.length > 0) {
        throw new Error(`Retired education-level columns remain: ${JSON.stringify(retiredEducationColumns.rows)}`);
      }

      const expectUniqueViolation = async (label: string, statement: string, values: unknown[]) => {
        try {
          await verify.query(statement, values);
        } catch (error: any) {
          if (error?.code === "23505") return;
          throw error;
        }
        throw new Error(`Affiliation integrity check failed: database allowed ${label}`);
      };

      const schoolOrganization = await verify.query(
        "SELECT organization_id FROM schools WHERE id = 'legacy-school-1'"
      );
      const organizationId = schoolOrganization.rows[0]?.organization_id;
      if (!organizationId) throw new Error("Legacy school was not linked to its canonical Organization");

      await expectUniqueViolation(
        "a duplicate active Organization/User/relationship affiliation",
        `INSERT INTO organization_affiliations (organization_id, user_id, relationship_type, status)
         VALUES ($1, $2, 'alumni', 'active')`,
        [organizationId, "legacy-user-1"]
      );
      await expectUniqueViolation(
        "a duplicate open request/invitation for the same relationship",
        `INSERT INTO organization_affiliation_requests
           (organization_id, user_id, relationship_type, initiated_by, status)
         VALUES ($1, $2, 'alumni', 'organization', 'pending')`,
        [organizationId, "legacy-user-1"]
      );

      const studentOrganizations = await verify.query(`
        INSERT INTO organizations (slug, name, email, country, city, approval_status)
        VALUES
          ('integrity-test-a', 'Integrity Test A', 'integrity-a@example.test', 'Nigeria', 'Lagos', 'approved'),
          ('integrity-test-b', 'Integrity Test B', 'integrity-b@example.test', 'Nigeria', 'Lagos', 'approved')
        RETURNING id
      `);
      await verify.query(
        `INSERT INTO organization_affiliations (organization_id, user_id, relationship_type, status)
         VALUES ($1, $2, 'student', 'active')`,
        [studentOrganizations.rows[0].id, "legacy-user-1"]
      );
      await expectUniqueViolation(
        "a second active Student affiliation for the same User",
        `INSERT INTO organization_affiliations (organization_id, user_id, relationship_type, status)
         VALUES ($1, $2, 'student', 'active')`,
        [studentOrganizations.rows[1].id, "legacy-user-1"]
      );

      const preserved = await verify.query(`
        SELECT
          (SELECT count(*)::int FROM users WHERE id = 'legacy-user-1') AS users,
          (SELECT count(*)::int FROM schools WHERE id = 'legacy-school-1') AS schools,
          (SELECT count(*)::int FROM memories WHERE id = 'legacy-memory-1') AS memories,
          (SELECT count(*)::int FROM yearbook_codes WHERE id = 'legacy-code-1') AS legacy_code,
          (SELECT count(*)::int FROM cart_items WHERE id = 'legacy-cart-1') AS legacy_cart_item,
          (SELECT count(*)::int FROM yearbooks WHERE id = 'legacy-yearbook-1') AS legacy_yearbook,
          to_regclass('public.organizations') IS NOT NULL AS organizations,
          to_regclass('public.organization_memberships') IS NOT NULL AS memberships,
          to_regclass('public.organization_affiliation_requests') IS NOT NULL AS affiliation_requests,
          to_regclass('public.organization_affiliations') IS NOT NULL AS affiliations,
          to_regclass('public.yearbuk_schema_migrations') IS NOT NULL AS migration_ledger,
          to_regclass('public.organization_books') IS NOT NULL AS organization_books,
          to_regclass('public.cloudinary_cleanup_queue') IS NOT NULL AS cloudinary_queue,
          to_regclass('public.publication_transaction_items') IS NOT NULL AS transaction_items,
          to_regclass('public.publication_entitlements') IS NOT NULL AS entitlements,
          to_regclass('public.publisher_agreement_versions') IS NOT NULL AS agreement_versions,
          to_regclass('public.publisher_agreement_acceptances') IS NOT NULL AS agreement_acceptances,
          to_regclass('public.community_groups') IS NOT NULL AS community_groups,
          to_regclass('public.community_group_memberships') IS NOT NULL AS community_memberships,
          to_regclass('public.alumni_requests') IS NULL AS alumni_requests_retired,
          to_regclass('public.alumni_badges') IS NULL AS alumni_badges_retired,
          to_regclass('public.alumni_request_blocks') IS NULL AS alumni_request_blocks_retired,
          to_regclass('public.year_purchases') IS NULL AS year_purchases_retired,
          to_regclass('public.viewer_year_purchases') IS NULL AS viewer_year_purchases_retired,
          (SELECT count(*)::int FROM yearbook_codes WHERE id = 'legacy-code-1') AS preserved_legacy_code,
          (SELECT count(*)::int FROM memories
            WHERE id = 'legacy-memory-1'
              AND created_at = TIMESTAMPTZ '2026-12-31 12:34:56+00') AS utc_timestamp_preserved,
          (SELECT count(*)::int FROM yearbooks
            WHERE id = 'legacy-yearbook-1' AND price = 2500.00::numeric) AS yearbook_price_preserved,
          (SELECT count(*)::int FROM cart_items
            WHERE id = 'legacy-cart-1' AND price = 2500.00::numeric) AS cart_price_preserved,
          (SELECT count(*)::int FROM yearbook_price_history
            WHERE id = 'legacy-price-history-1'
              AND old_price = 2000.00::numeric AND new_price = 2500.00::numeric) AS price_history_preserved,
          (SELECT count(*)::int FROM information_schema.columns
            WHERE table_schema = 'public' AND data_type = 'numeric'
              AND ((table_name = 'yearbooks' AND column_name = 'price')
                OR (table_name = 'cart_items' AND column_name = 'price')
                OR (table_name = 'yearbook_price_history' AND column_name IN ('old_price', 'new_price')))) AS numeric_price_columns,
          (SELECT count(*)::int FROM information_schema.columns
            WHERE table_schema = 'public'
              AND ((table_name = 'yearbook_pages' AND column_name IN ('is_draft', 'published_page_id', 'original_page_id'))
                OR (table_name = 'table_of_contents' AND column_name = 'published_toc_id'))) AS retired_version_columns,
          (SELECT count(*)::int FROM information_schema.columns
            WHERE table_schema = 'public'
              AND ((table_name = 'yearbook_pages' AND column_name = 'pdf_upload_batch_id')
                OR (table_name = 'table_of_contents' AND column_name = 'is_draft'))) AS retained_workflow_columns,
          (SELECT count(*)::int FROM yearbook_pages
            WHERE id = 'legacy-page-1' AND status = 'draft' AND pdf_upload_batch_id = 'legacy-batch-1') AS page_batch_preserved,
          (SELECT count(*)::int FROM table_of_contents
            WHERE id = 'legacy-toc-1' AND is_draft = true) AS toc_draft_preserved,
          (SELECT count(*)::int FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'table_of_contents'
              AND column_name = 'description') AS retired_toc_description,
          (SELECT count(*)::int FROM information_schema.columns
            WHERE table_schema = 'public' AND data_type = 'timestamp without time zone') AS naive_timestamp_columns,
          (SELECT count(*)::int FROM pg_indexes
            WHERE schemaname = 'public' AND indexname IN ('payment_records_reference_unique', 'public_upload_links_link_code_unique', 'yearbook_codes_code_unique', 'yearbooks_school_year_idx', 'cart_items_user_added_idx', 'cart_items_school_idx', 'cart_items_user_publication_idx', 'memories_school_created_idx', 'memories_user_created_idx', 'notifications_user_read_created_idx', 'payment_records_user_created_idx', 'payment_records_school_status_created_idx', 'school_gallery_images_school_created_idx', 'public_upload_links_school_created_idx', 'photo_tags_memory_idx', 'photo_tags_tagged_user_idx', 'login_activity_user_created_idx', 'recent_searches_user_created_idx', 'yearbook_price_history_yearbook_changed_idx')) AS core_index_count,
          (SELECT count(*)::int FROM yearbuk_schema_migrations) AS applied_migrations,
          (SELECT count(*)::int FROM organization_affiliation_requests
            WHERE custom_details->>'legacyAlumniRequestId' = 'legacy-request-1') AS migrated_affiliation_request,
          (SELECT count(*)::int FROM organization_affiliations
            WHERE custom_details->>'legacyAlumniBadgeId' = 'legacy-badge-1' AND status = 'active') AS migrated_badge_affiliation,
          (SELECT count(*)::int FROM organizations o
            INNER JOIN schools s ON s.organization_id = o.id
            WHERE s.id = 'legacy-school-1'
              AND o.logo = s.logo
              AND o.cover_photo = s.cover_photo
              AND o.description = s.about_description) AS canonical_profile_backfill
      `);
      const row = preserved.rows[0];
      if (row.users !== 1 || row.schools !== 1 || row.legacy_code !== 1 || row.legacy_cart_item !== 1 || row.legacy_yearbook !== 1 || !row.organizations || !row.memberships ||
          !row.affiliation_requests || !row.affiliations || !row.migration_ledger || !row.organization_books || !row.cloudinary_queue || !row.transaction_items ||
          !row.entitlements || !row.agreement_versions || !row.agreement_acceptances ||
          !row.community_groups || !row.community_memberships ||
          !row.alumni_requests_retired || !row.alumni_badges_retired || !row.alumni_request_blocks_retired ||
          !row.year_purchases_retired || !row.viewer_year_purchases_retired ||
          row.preserved_legacy_code !== 1 || row.core_index_count !== 19 || row.applied_migrations !== 12 ||
          row.utc_timestamp_preserved !== 1 || row.naive_timestamp_columns !== 0 ||
          row.yearbook_price_preserved !== 1 || row.cart_price_preserved !== 1 ||
          row.price_history_preserved !== 1 || row.numeric_price_columns !== 4 ||
          row.retired_version_columns !== 0 || row.retained_workflow_columns !== 2 ||
          row.page_batch_preserved !== 1 || row.toc_draft_preserved !== 1 || row.retired_toc_description !== 0 ||
          row.migrated_affiliation_request !== 1 ||
          row.migrated_badge_affiliation !== 1 || row.canonical_profile_backfill !== 1) {
        throw new Error(`Legacy migration verification failed: ${JSON.stringify(row)}`);
      }
      console.log("Legacy-schema migration passed; existing user and school rows were preserved.");
    } finally {
      await verify.end();
    }
  } finally {
    await admin.query(`DROP DATABASE IF EXISTS ${quotedName} WITH (FORCE)`);
    await admin.end();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
