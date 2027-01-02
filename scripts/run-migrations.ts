import { createHash } from "node:crypto";
import postgres from "postgres";
import * as retireLegacyInteractiveYearbook from "./migrations/0001-retire-legacy-interactive-yearbook";
import * as removeEducationLevelColumns from "./migrations/0002-remove-education-level-columns";
import * as affiliationIntegrityAndIndexes from "./migrations/0003-affiliation-integrity-and-indexes";
import * as backfillCanonicalOrganizationProfile from "./migrations/0004-backfill-canonical-organization-profile";
import * as initializeDatabaseSchemaRepairs from "./migrations/0005-version-initialize-database-schema-repairs";
import * as publicationEntitlementAndCommunitySchema from "./migrations/0006-publication-entitlement-and-community-schema";
import * as coreQueryIndexesAndUniqueKeys from "./migrations/0007-core-query-indexes-and-unique-keys";
import * as convertTimestampsToUtcAware from "./migrations/0008-convert-timestamps-to-utc-aware";
import * as normalizeNgnPriceColumns from "./migrations/0009-normalize-ngn-price-columns";
import * as retireLegacyAlumniVerificationTables from "./migrations/0010-retire-legacy-alumni-verification-tables";
import * as retireLegacyYearPurchaseLedgers from "./migrations/0011-retire-legacy-year-purchase-ledgers";
import * as retireUnusedYearbookVersionColumns from "./migrations/0012-retire-unused-yearbook-version-columns";
import * as addCanonicalOrganizationOwnership from "./migrations/0013-add-canonical-organization-ownership";
import * as isolateOrganizationPaymentSettings from "./migrations/0014-isolate-organization-payment-settings";

/**
 * Ordered, transactional schema migration runner.
 *
 * The ledger begins tracking migrations from this release forward. Existing
 * databases are adopted at their current schema state; no historical baseline
 * is fabricated. Every migration is applied once, under an advisory lock, and
 * its checksum is retained so an already-applied migration cannot be edited
 * silently.
 */
const migrations = [retireLegacyInteractiveYearbook, removeEducationLevelColumns, affiliationIntegrityAndIndexes, backfillCanonicalOrganizationProfile, initializeDatabaseSchemaRepairs, publicationEntitlementAndCommunitySchema, coreQueryIndexesAndUniqueKeys, convertTimestampsToUtcAware, normalizeNgnPriceColumns, retireLegacyAlumniVerificationTables, retireLegacyYearPurchaseLedgers, retireUnusedYearbookVersionColumns, addCanonicalOrganizationOwnership, isolateOrganizationPaymentSettings];

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is required to run schema migrations");
}

const sql = postgres(databaseUrl, {
  max: 1,
  connect_timeout: 15,
  prepare: false,
  onnotice: () => {},
});

try {
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS "yearbuk_schema_migrations" (
      "id" text PRIMARY KEY,
      "checksum" text NOT NULL,
      "applied_at" timestamptz NOT NULL DEFAULT now()
    )
  `);

  // Migration 0001 retires legacy interactive-yearbook tables and a link column.
  // Existing databases may be adopted without a migration ledger, so refuse to
  // drop any populated legacy data until it has been explicitly reconciled.
  const [legacyRetirementApplied] = await sql`
    SELECT 1
    FROM "yearbuk_schema_migrations"
    WHERE "id" = '0001_retire_legacy_interactive_yearbook'
    LIMIT 1
  `;

  if (!legacyRetirementApplied) {
    await sql.unsafe(`
      DO $legacy_preflight$
      DECLARE
        legacy_table text;
        legacy_row_count bigint;
      BEGIN
        FOREACH legacy_table IN ARRAY ARRAY[
          'interactive_yearbook_memories',
          'interactive_yearbook_events',
          'interactive_yearbook_profiles',
          'interactive_yearbook_pages',
          'interactive_yearbooks'
        ]
        LOOP
          IF to_regclass(format('public.%I', legacy_table)) IS NOT NULL THEN
            EXECUTE format('SELECT count(*) FROM public.%I', legacy_table)
              INTO legacy_row_count;
            IF legacy_row_count > 0 THEN
              RAISE EXCEPTION
                'Migration 0001 blocked: public.% contains % rows. Reconcile legacy interactive-yearbook data before retiring this table.',
                legacy_table,
                legacy_row_count;
            END IF;
          END IF;
        END LOOP;

        IF EXISTS (
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'organization_books'
            AND column_name = 'interactive_yearbook_id'
        ) THEN
          EXECUTE
            'SELECT count(*) FROM public.organization_books WHERE interactive_yearbook_id IS NOT NULL'
            INTO legacy_row_count;
          IF legacy_row_count > 0 THEN
            RAISE EXCEPTION
              'Migration 0001 blocked: organization_books.interactive_yearbook_id contains % links. Reconcile them before dropping the column.',
              legacy_row_count;
          END IF;
        END IF;
      END
      $legacy_preflight$;
    `);
  }

  for (const migration of migrations) {
    const checksum = createHash("sha256")
      .update(migration.statements.join("\\n-- migration statement --\\n"))
      .digest("hex");

    await sql.begin(async (tx) => {
      // Serialize startup migration attempts across multiple app instances.
      await tx.unsafe("SELECT pg_advisory_xact_lock(73190420270102)");

      const [applied] = await tx`
        SELECT "checksum"
        FROM "yearbuk_schema_migrations"
        WHERE "id" = ${migration.id}
        FOR UPDATE
      `;

      if (applied) {
        if (applied.checksum !== checksum) {
          throw new Error(
            `Applied migration ${migration.id} has changed. Create a new migration instead of editing history.`
          );
        }
        console.log(`Schema migration already applied: ${migration.id}`);
        return;
      }

      for (const statement of migration.statements) {
        await tx.unsafe(statement);
      }

      await tx`
        INSERT INTO "yearbuk_schema_migrations" ("id", "checksum")
        VALUES (${migration.id}, ${checksum})
      `;
      console.log(`Applied schema migration: ${migration.id}`);
    });
  }
} catch (error) {
  console.error("Database migrations failed:", error);
  process.exitCode = 1;
} finally {
  await sql.end();
}
