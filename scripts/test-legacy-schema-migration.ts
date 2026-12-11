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
          is_email_verified boolean,
          approved_by varchar,
          approved_at timestamp,
          cover_photo text,
          about_description text
        )
      `);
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

    const verify = new Pool({ connectionString: legacyUrl.toString() });
    try {
      const required = await verify.query(`
        SELECT table_name, column_name
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND ((table_name = 'users' AND column_name IN ('verification_reminder_7_sent_at', 'verification_reminder_14_sent_at'))
            OR (table_name = 'schools' AND column_name IN ('organization_id', 'organization_type', 'verification_reminder_7_sent_at', 'verification_reminder_14_sent_at')))
      `);
      const found = new Set(required.rows.map((row) => `${row.table_name}.${row.column_name}`));
      for (const key of [
        "users.verification_reminder_7_sent_at",
        "users.verification_reminder_14_sent_at",
        "schools.organization_id",
        "schools.organization_type",
        "schools.verification_reminder_7_sent_at",
        "schools.verification_reminder_14_sent_at",
      ]) {
        if (!found.has(key)) throw new Error(`Migration did not create ${key}`);
      }
      const preserved = await verify.query(`
        SELECT
          (SELECT count(*)::int FROM users WHERE id = 'legacy-user-1') AS users,
          (SELECT count(*)::int FROM schools WHERE id = 'legacy-school-1') AS schools,
          to_regclass('public.organizations') IS NOT NULL AS organizations,
          to_regclass('public.organization_memberships') IS NOT NULL AS memberships
      `);
      const row = preserved.rows[0];
      if (row.users !== 1 || row.schools !== 1 || !row.organizations || !row.memberships) {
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
