import { sql } from "drizzle-orm";
import { users } from "@shared/schema";
import { hashPassword } from "./password-utils";

/**
 * Fallback initialization using basic PostgreSQL connection
 * This is a simpler approach that might work better on Render
 */
export async function initializeDatabaseFallback() {
  try {
    console.log("🔄 Attempting fallback database initialization...");
    
    if (!process.env.DATABASE_URL) {
      throw new Error("DATABASE_URL environment variable is not set");
    }
    
    // Try using node-postgres directly for better Render compatibility
    const { Pool } = await import('pg');
    
    const pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
    });
    
    // Add error handler to prevent crashes
    pool.on('error', (err) => {
      console.error('Unexpected database pool error:', err);
    });
    
    console.log("📡 Testing basic PostgreSQL connection...");
    const client = await pool.connect();
    
    // Test connection
    await client.query('SELECT 1');
    console.log("✅ Basic PostgreSQL connection successful");
    
    // Check if users table exists
    const tableCheck = await client.query(`
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_schema = 'public' 
        AND table_name = 'users'
      );
    `);
    
    if (!tableCheck.rows[0].exists) {
      console.log("❌ Users table does not exist");
      console.log("💡 Run 'npm run db:push' to create tables first");
      client.release();
      pool.end();
      return false;
    }
    
    // Check if any users exist
    const userCount = await client.query('SELECT COUNT(*) FROM users');
    const count = parseInt(userCount.rows[0].count);
    
    if (count === 0) {
      console.log("📝 No users found, creating super-admin with basic SQL...");
      
      const plainPassword = process.env.SUPER_ADMIN_PASSWORD;
      if (!plainPassword) {
        throw new Error("SUPER_ADMIN_PASSWORD environment variable is required for secure initialization");
      }
      const hashedPassword = await hashPassword(plainPassword);
      
      await client.query(`
        INSERT INTO users (username, password, user_type, role, first_name, last_name, full_name, date_of_birth, email)
        VALUES ('admin', $1, 'super_admin', 'super_admin', 'Super', 'Admin', 'Super Admin', '1990-01-01', 'netonwabuisi83@gmail.com')
      `, [hashedPassword]);
      
      console.log("✅ Super-admin created successfully with bcrypt-hashed password");
      console.log("   Username: admin");
      console.log("   Password: [SECURED - bcrypt hashed]");
    } else {
      console.log(`✅ Found ${count} existing users, skipping super-admin creation`);
    }
    
    // Keep fallback behavior aligned with the primary initializer.
    // The backfill is idempotent and preserves legacy school data.
    await client.query(`
      UPDATE users SET role = 'user' WHERE role IN ('viewer', 'school')
    `);

    const legacySchools = await client.query(`
      SELECT id, organization_id, organization_type, username, name, address, country,
             state, city, email, phone_number, website, year_founded, registration_number,
             accreditation_cloudinary_id, logo, approval_status, is_email_verified,
             approved_by, approved_at, cover_photo, about_description
      FROM schools
    `);

    for (const school of legacySchools.rows) {
      let organizationId = school.organization_id as string | null;
      if (organizationId) {
        const existing = await client.query(
          "SELECT id FROM organizations WHERE id = $1 LIMIT 1",
          [organizationId]
        );
        if (existing.rows.length === 0) organizationId = null;
      }

      if (!organizationId) {
        const adminResult = await client.query(
          "SELECT id FROM users WHERE school_id = $1 ORDER BY created_at ASC LIMIT 1",
          [school.id]
        );
        const slug = `${school.username}-${String(school.id).slice(0, 8)}`
          .toLowerCase()
          .replace(/[^a-z0-9-]/g, "-");
        const created = await client.query(`
          INSERT INTO organizations (
            slug, organization_type, name, description, website, email, phone_number,
            country, state, city, address, year_founded, registration_number,
            verification_document_id, logo, cover_photo, approval_status,
            email_verified_at, approved_by, approved_at, created_by
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
            $14, $15, $16, $17, $18, $19, $20, $21
          )
          ON CONFLICT (slug) DO UPDATE SET slug = EXCLUDED.slug
          RETURNING id
        `, [
          slug, school.organization_type || "secondary_school", school.name,
          school.about_description, school.website, school.email, school.phone_number,
          school.country, school.state, school.city, school.address, school.year_founded,
          school.registration_number, school.accreditation_cloudinary_id, school.logo,
          school.cover_photo, school.approval_status || "pending",
          school.is_email_verified ? new Date() : null, school.approved_by,
          school.approved_at, adminResult.rows[0]?.id || null
        ]);
        organizationId = created.rows[0]?.id;
        if (!organizationId) {
          throw new Error(`Could not create canonical Organization for school ${school.id}`);
        }
        await client.query(
          "UPDATE schools SET organization_id = $1 WHERE id = $2",
          [organizationId, school.id]
        );
      }

      const schoolAdmins = await client.query(
        "SELECT id FROM users WHERE school_id = $1",
        [school.id]
      );
      const approved = school.approval_status === "approved";
      for (const admin of schoolAdmins.rows) {
        await client.query(`
          INSERT INTO organization_memberships (
            organization_id, user_id, role, status, verification_status, joined_at
          ) VALUES ($1, $2, 'owner', $3, $4, $5)
          ON CONFLICT (organization_id, user_id) DO NOTHING
        `, [
          organizationId, admin.id, approved ? "active" : "pending",
          school.is_email_verified ? "verified" : "unverified",
          approved ? new Date() : null
        ]);
      }
    }

    console.log(`✅ Organization fallback backfill complete for ${legacySchools.rows.length} legacy schools`);

    client.release();
    await pool.end();
    
    console.log("✅ Fallback database initialization complete");
    return true;
    
  } catch (error) {
    console.error("❌ Fallback database initialization failed:", error);
    return false;
  }
}