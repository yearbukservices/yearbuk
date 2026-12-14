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
        ADD COLUMN IF NOT EXISTS profile_field_templates jsonb NOT NULL DEFAULT '[]'::jsonb,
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
    // Link existing school records to canonical organizations before moving
    // alumni history. Only unlinked schools are considered; legacy rows remain.
    const unlinkedSchools = await client.query(`
      SELECT s.*, u.id AS owner_user_id
      FROM schools s
      LEFT JOIN LATERAL (
        SELECT id FROM users
        WHERE school_id = s.id AND user_type = 'school'
        ORDER BY created_at ASC NULLS FIRST
        LIMIT 1
      ) u ON true
      WHERE s.organization_id IS NULL
    `);
    for (const school of unlinkedSchools.rows) {
      const baseSlug = String(school.username || school.name || "school")
        .toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "school";
      const slug = `${baseSlug}-${String(school.id).replace(/[^a-z0-9]/gi, "").slice(-8).toLowerCase()}`;
      const result = await client.query(`
        INSERT INTO organizations
          (slug, organization_type, name, email, phone_number, country, state, city,
           address, year_founded, registration_number, website, logo, cover_photo,
           approval_status, created_by, created_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
        RETURNING id
      `, [
        slug, school.organization_type || "secondary_school", school.name,
        school.email, school.phone_number, school.country, school.state || null,
        school.city, school.address || null, school.year_founded || null,
        school.registration_number || null, school.website || null, school.logo || null,
        school.cover_photo || null, school.approval_status || "pending",
        school.owner_user_id || null, school.created_at || new Date()
      ]);
      const organizationId = result.rows[0].id;
      await client.query(
        "UPDATE schools SET organization_id = $1 WHERE id = $2 AND organization_id IS NULL",
        [organizationId, school.id]
      );
      if (school.owner_user_id) {
        await client.query(`
          INSERT INTO organization_memberships
            (organization_id, user_id, role, status, verification_status, joined_at)
          SELECT $1, $2, 'owner', 'active', 'verified', now()
          WHERE NOT EXISTS (
            SELECT 1 FROM organization_memberships
            WHERE organization_id = $1 AND user_id = $2
          )
        `, [organizationId, school.owner_user_id]);
      }
    }

    await client.query(`
      CREATE TABLE IF NOT EXISTS organization_affiliation_requests (
        id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id varchar NOT NULL REFERENCES organizations(id),
        user_id varchar NOT NULL REFERENCES users(id),
        relationship_type text NOT NULL,
        initiated_by text NOT NULL DEFAULT 'user',
        education_level text,
        admission_year integer,
        graduation_year integer,
        expected_graduation_year integer,
        did_not_graduate boolean NOT NULL DEFAULT false,
        current_class text,
        custom_details jsonb NOT NULL DEFAULT '{}'::jsonb,
        status text NOT NULL DEFAULT 'pending',
        reviewed_by varchar REFERENCES users(id),
        reviewed_at timestamp,
        review_notes text,
        created_at timestamp DEFAULT now()
      )
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS organization_affiliations (
        id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id varchar NOT NULL REFERENCES organizations(id),
        user_id varchar NOT NULL REFERENCES users(id),
        relationship_type text NOT NULL,
        education_level text,
        admission_year integer,
        graduation_year integer,
        expected_graduation_year integer,
        did_not_graduate boolean NOT NULL DEFAULT false,
        current_class text,
        custom_details jsonb NOT NULL DEFAULT '{}'::jsonb,
        status text NOT NULL DEFAULT 'active',
        verified_by varchar REFERENCES users(id),
        verified_at timestamp,
        source_request_id varchar REFERENCES organization_affiliation_requests(id),
        created_at timestamp DEFAULT now()
      )
    `);

    // Preserve legacy alumni applications and create matching active affiliation
    // records for approved requests. A JSON marker makes this migration repeatable.
    const legacyRequestTable = await client.query(
      "SELECT to_regclass('public.alumni_requests') AS table_name"
    );
    if (legacyRequestTable.rows[0]?.table_name) {
      const legacyRequests = await client.query(`
        SELECT ar.*, s.organization_id
        FROM alumni_requests ar
        INNER JOIN schools s ON s.id = ar.school_id
        WHERE s.organization_id IS NOT NULL
      `);
      for (const legacy of legacyRequests.rows) {
        const marker = String(legacy.id);
        const existing = await client.query(
          "SELECT id FROM organization_affiliation_requests WHERE custom_details->>'legacyAlumniRequestId' = $1 LIMIT 1",
          [marker]
        );
        let requestId = existing.rows[0]?.id as string | undefined;
        if (!requestId) {
          const admissionYear = Number.parseInt(String(legacy.admission_year || ""), 10);
          const graduationYear = Number.parseInt(String(legacy.graduation_year || ""), 10);
          const status = legacy.status === "approved" ? "approved" :
            (legacy.status === "denied" || legacy.status === "rejected" ? "rejected" : "pending");
          const created = await client.query(`
            INSERT INTO organization_affiliation_requests
              (organization_id, user_id, relationship_type, initiated_by, education_level,
               admission_year, graduation_year, did_not_graduate, custom_details, status,
               reviewed_by, reviewed_at, review_notes, created_at)
            VALUES ($1, $2, 'alumni', 'user', $3,
              $4, $5, false, $6::jsonb, $7, $8, $9, $10, $11)
            RETURNING id
          `, [
            legacy.organization_id, legacy.user_id, legacy.education_level || "secondary",
            Number.isInteger(admissionYear) ? admissionYear : null,
            Number.isInteger(graduationYear) ? graduationYear : null,
            JSON.stringify({ legacyAlumniRequestId: marker, legacyPostHeld: legacy.post_held || null,
              legacyStudentName: legacy.student_name || null,
              legacyStudentAdmissionYear: legacy.student_admission_year || null,
              legacyAdditionalInfo: legacy.additional_info || null }),
            status, legacy.reviewed_by || null, legacy.reviewed_at || null,
            legacy.review_notes || null, legacy.created_at || new Date()
          ]);
          requestId = created.rows[0].id;
        }
        if (legacy.status === "approved" && requestId) {
          const existingAffiliation = await client.query(
            "SELECT id FROM organization_affiliations WHERE source_request_id = $1 LIMIT 1",
            [requestId]
          );
          if (!existingAffiliation.rows.length) {
            const admissionYear = Number.parseInt(String(legacy.admission_year || ""), 10);
            const graduationYear = Number.parseInt(String(legacy.graduation_year || ""), 10);
            await client.query(`
              INSERT INTO organization_affiliations
                (organization_id, user_id, relationship_type, education_level, admission_year,
                 graduation_year, custom_details, status, verified_by, verified_at,
                 source_request_id, created_at)
              VALUES ($1, $2, 'alumni', $3, $4, $5, $6::jsonb, 'active',
                $7, $8, $9, $10)
            `, [
              legacy.organization_id, legacy.user_id, legacy.education_level || "secondary",
              Number.isInteger(admissionYear) ? admissionYear : null,
              Number.isInteger(graduationYear) ? graduationYear : null,
              JSON.stringify({ legacyAlumniRequestId: marker }),
              legacy.reviewed_by || null, legacy.reviewed_at || legacy.created_at || new Date(),
              requestId, legacy.created_at || new Date()
            ]);
          }
        }
      }
    }

    // Migrate manually-created verified badges only when school-name matching is
    // unambiguous; ambiguous legacy rows remain untouched for manual reconciliation.
    const legacyBadgeTable = await client.query(
      "SELECT to_regclass('public.alumni_badges') AS table_name"
    );
    if (legacyBadgeTable.rows[0]?.table_name) {
      const badgeRequestLink = await client.query(`
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'alumni_badges'
          AND column_name = 'alumni_request_id'
      `);
      const linkedRequestFilter = badgeRequestLink.rows.length
        ? `AND (b.alumni_request_id IS NULL OR NOT EXISTS (
            SELECT 1 FROM alumni_requests ar WHERE ar.id = b.alumni_request_id
          ))`
        : "";
      const badges = await client.query(`
        SELECT b.*, s.organization_id
        FROM alumni_badges b
        INNER JOIN schools s ON lower(trim(s.name)) = lower(trim(b.school))
        WHERE b.status = 'verified'
          AND s.organization_id IS NOT NULL
          ${linkedRequestFilter}
          AND (SELECT count(*) FROM schools s2
               WHERE lower(trim(s2.name)) = lower(trim(b.school))) = 1
      `);
      for (const badge of badges.rows) {
        const marker = String(badge.id);
        const existing = await client.query(
          "SELECT id FROM organization_affiliations WHERE custom_details->>'legacyAlumniBadgeId' = $1 LIMIT 1",
          [marker]
        );
        if (existing.rows.length) continue;
        const admissionYear = Number.parseInt(String(badge.admission_year || ""), 10);
        const graduationYear = Number.parseInt(String(badge.graduation_year || ""), 10);
        const request = await client.query(`
          INSERT INTO organization_affiliation_requests
            (organization_id, user_id, relationship_type, initiated_by, education_level,
             admission_year, graduation_year, custom_details, status, reviewed_at, created_at)
          VALUES ($1, $2, 'alumni', 'organization', $3, $4, $5, $6::jsonb,
            'approved', $7, $7)
          RETURNING id
        `, [
          badge.organization_id, badge.user_id, badge.education_level || "secondary",
          Number.isInteger(admissionYear) ? admissionYear : null,
          Number.isInteger(graduationYear) ? graduationYear : null,
          JSON.stringify({ legacyAlumniBadgeId: marker }), badge.created_at || new Date()
        ]);
        await client.query(`
          INSERT INTO organization_affiliations
            (organization_id, user_id, relationship_type, education_level, admission_year,
             graduation_year, custom_details, status, verified_at, source_request_id, created_at)
          VALUES ($1, $2, 'alumni', $3, $4, $5, $6::jsonb, 'active', $7, $8, $7)
        `, [
          badge.organization_id, badge.user_id, badge.education_level || "secondary",
          Number.isInteger(admissionYear) ? admissionYear : null,
          Number.isInteger(graduationYear) ? graduationYear : null,
          JSON.stringify({ legacyAlumniBadgeId: marker }), badge.created_at || new Date(),
          request.rows[0].id
        ]);
      }
    }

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
