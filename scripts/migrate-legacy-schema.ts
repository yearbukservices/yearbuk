import { Pool } from "pg";

/**
 * Safe, additive compatibility migration for databases created before the
 * User/Organization foundation. It deliberately never changes or drops
 * existing primary keys, columns, rows, or constraints.
 */
async function migrate() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required to run the database compatibility migration");
  }

  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.NODE_ENV === "production" ? { rejectUnauthorized: false } : false,
    max: 1,
  });

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    await client.query(`
      ALTER TABLE IF EXISTS users
        ADD COLUMN IF NOT EXISTS verification_reminder_7_sent_at timestamp,
        ADD COLUMN IF NOT EXISTS verification_reminder_14_sent_at timestamp,
        ADD COLUMN IF NOT EXISTS two_factor_enabled boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS auth_version integer NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS two_factor_code text,
        ADD COLUMN IF NOT EXISTS two_factor_code_expires_at timestamp,
        ADD COLUMN IF NOT EXISTS two_factor_code_sent_at timestamp,
        ADD COLUMN IF NOT EXISTS two_factor_code_purpose text,
        ADD COLUMN IF NOT EXISTS last_username_change timestamp
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS organizations (
        id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        slug text NOT NULL UNIQUE,
        organization_type text NOT NULL DEFAULT 'other',
        name text NOT NULL,
        description text,
        website text,
        email text NOT NULL,
        phone_number text,
        country text NOT NULL,
        state text,
        city text NOT NULL,
        address text,
        year_founded integer,
        registration_number text,
        verification_document_id text,
        logo text,
        cover_photo text,
        approval_status text NOT NULL DEFAULT 'pending',
        email_verified_at timestamp,
        approved_by varchar REFERENCES users(id),
        approved_at timestamp,
        created_by varchar REFERENCES users(id),
        created_at timestamp DEFAULT now()
      )
    `);

    // Complete partially-created organization tables without rewriting data.
    await client.query(`
      ALTER TABLE organizations
        ADD COLUMN IF NOT EXISTS slug text,
        ADD COLUMN IF NOT EXISTS organization_type text NOT NULL DEFAULT 'other',
        ADD COLUMN IF NOT EXISTS name text,
        ADD COLUMN IF NOT EXISTS description text,
        ADD COLUMN IF NOT EXISTS website text,
        ADD COLUMN IF NOT EXISTS email text,
        ADD COLUMN IF NOT EXISTS phone_number text,
        ADD COLUMN IF NOT EXISTS country text,
        ADD COLUMN IF NOT EXISTS state text,
        ADD COLUMN IF NOT EXISTS city text,
        ADD COLUMN IF NOT EXISTS address text,
        ADD COLUMN IF NOT EXISTS year_founded integer,
        ADD COLUMN IF NOT EXISTS registration_number text,
        ADD COLUMN IF NOT EXISTS verification_document_id text,
        ADD COLUMN IF NOT EXISTS logo text,
        ADD COLUMN IF NOT EXISTS cover_photo text,
        ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'pending',
        ADD COLUMN IF NOT EXISTS email_verified_at timestamp,
        ADD COLUMN IF NOT EXISTS approved_by varchar,
        ADD COLUMN IF NOT EXISTS approved_at timestamp,
        ADD COLUMN IF NOT EXISTS created_by varchar,
        ADD COLUMN IF NOT EXISTS created_at timestamp DEFAULT now()
    `);

    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS organizations_slug_unique
      ON organizations (slug) WHERE slug IS NOT NULL
    `);

    await client.query(`
      ALTER TABLE IF EXISTS yearbooks
        ADD COLUMN IF NOT EXISTS education_level text NOT NULL DEFAULT 'secondary'
    `);

    await client.query(`
      ALTER TABLE IF EXISTS viewer_year_purchases
        ADD COLUMN IF NOT EXISTS education_level text NOT NULL DEFAULT 'secondary'
    `);
    await client.query(`
      ALTER TABLE IF EXISTS cart_items
        ADD COLUMN IF NOT EXISTS education_level text NOT NULL DEFAULT 'secondary'
    `);

    await client.query(`
      ALTER TABLE IF EXISTS memories
        ADD COLUMN IF NOT EXISTS education_level text NOT NULL DEFAULT 'secondary'
    `);
    await client.query(`
      ALTER TABLE IF EXISTS yearbook_codes
        ADD COLUMN IF NOT EXISTS education_level text NOT NULL DEFAULT 'secondary'
    `);
    await client.query(`
      ALTER TABLE IF EXISTS year_purchases
        ADD COLUMN IF NOT EXISTS education_level text NOT NULL DEFAULT 'secondary'
    `);
    await client.query(`
      ALTER TABLE IF EXISTS alumni_requests
        ADD COLUMN IF NOT EXISTS education_level text NOT NULL DEFAULT 'secondary'
    `);
    await client.query(`
      ALTER TABLE IF EXISTS alumni_badges
        ADD COLUMN IF NOT EXISTS education_level text NOT NULL DEFAULT 'secondary'
    `);

    await client.query(`
      ALTER TABLE IF EXISTS schools
        ADD COLUMN IF NOT EXISTS organization_type text NOT NULL DEFAULT 'secondary_school',
        ADD COLUMN IF NOT EXISTS education_levels jsonb NOT NULL DEFAULT '["secondary"]'::jsonb,
        ADD COLUMN IF NOT EXISTS verification_reminder_7_sent_at timestamp,
        ADD COLUMN IF NOT EXISTS verification_reminder_14_sent_at timestamp
    `);
    await client.query(`
      ALTER TABLE schools
        ADD COLUMN IF NOT EXISTS organization_id varchar
    `);

    await client.query(`
      DO $migration$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'schools_organization_id_organizations_id_fk'
        ) THEN
          ALTER TABLE schools
            ADD CONSTRAINT schools_organization_id_organizations_id_fk
            FOREIGN KEY (organization_id) REFERENCES organizations(id);
        END IF;
      END
      $migration$
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS organization_memberships (
        id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id varchar NOT NULL REFERENCES organizations(id),
        user_id varchar NOT NULL REFERENCES users(id),
        role text NOT NULL DEFAULT 'member',
        status text NOT NULL DEFAULT 'pending',
        verification_status text NOT NULL DEFAULT 'unverified',
        joined_at timestamp,
        created_at timestamp DEFAULT now()
      )
    `);
    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS organization_memberships_user_org_unique
      ON organization_memberships (organization_id, user_id)
    `);

    await client.query("COMMIT");
    console.log("Database compatibility migration completed (additive changes only).");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

migrate().catch((error) => {
  console.error("Database compatibility migration failed:", error);
  process.exitCode = 1;
});
