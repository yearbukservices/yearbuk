/**
 * Move payout credentials out of the public Organization profile table into a
 * dedicated one-to-one settings table. Legacy School columns remain in place
 * until application reads and writes have been migrated and verified.
 */
export const id = "0014_isolate_organization_payment_settings";

export const statements = [
  `CREATE TABLE IF NOT EXISTS "organization_payment_settings" (
     "organization_id" varchar PRIMARY KEY REFERENCES "organizations"("id"),
     "paystack_subaccount_code" text,
     "bank_account_number" text,
     "bank_code" text,
     "subaccount_status" text NOT NULL DEFAULT 'pending',
     "revenue_share_percentage" integer NOT NULL DEFAULT 95,
     "last_bank_account_change" timestamptz
   )`,
  `INSERT INTO "organization_payment_settings" (
     "organization_id", "paystack_subaccount_code", "bank_account_number",
     "bank_code", "subaccount_status", "revenue_share_percentage",
     "last_bank_account_change"
   )
   SELECT
     organization."id", organization."paystack_subaccount_code",
     organization."bank_account_number", organization."bank_code",
     COALESCE(organization."subaccount_status", 'pending'),
     COALESCE(organization."revenue_share_percentage", 95),
     organization."last_bank_account_change"
   FROM "organizations" AS organization
   ON CONFLICT ("organization_id") DO UPDATE SET
     "paystack_subaccount_code" = COALESCE(organization_payment_settings."paystack_subaccount_code", EXCLUDED."paystack_subaccount_code"),
     "bank_account_number" = COALESCE(organization_payment_settings."bank_account_number", EXCLUDED."bank_account_number"),
     "bank_code" = COALESCE(organization_payment_settings."bank_code", EXCLUDED."bank_code"),
     "subaccount_status" = EXCLUDED."subaccount_status",
     "revenue_share_percentage" = EXCLUDED."revenue_share_percentage",
     "last_bank_account_change" = COALESCE(organization_payment_settings."last_bank_account_change", EXCLUDED."last_bank_account_change")`,
  `DO $migration$
   BEGIN
     IF EXISTS (
       SELECT 1
       FROM "publisher_agreement_acceptances"
       GROUP BY organization_id, agreement_version_id
       HAVING count(*) > 1
     ) THEN
       RAISE EXCEPTION 'Cannot migrate publisher agreement uniqueness: duplicate Organization/version acceptances exist';
     END IF;
   END
   $migration$`,
  `ALTER INDEX IF EXISTS "publisher_agreement_acceptance_org_version_unique" RENAME TO "publisher_agreement_acceptance_school_version_legacy_unique"`,
  `DROP INDEX IF EXISTS "publisher_agreement_acceptances_organization_version_idx"`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "publisher_agreement_acceptance_org_version_unique" ON "publisher_agreement_acceptances" ("organization_id", "agreement_version_id")`,
  `ALTER TABLE "organizations"
     DROP COLUMN IF EXISTS "paystack_subaccount_code",
     DROP COLUMN IF EXISTS "bank_account_number",
     DROP COLUMN IF EXISTS "bank_code",
     DROP COLUMN IF EXISTS "subaccount_status",
     DROP COLUMN IF EXISTS "revenue_share_percentage",
     DROP COLUMN IF EXISTS "last_bank_account_change"`,
] as const;
