import { sql } from "drizzle-orm";
import { users, schools, organizations, organizationMemberships } from "@shared/schema";
import { eq } from "drizzle-orm";
import { testDatabaseConnection } from "./database-connection";
import { initializeDatabaseFallback } from "./render-fallback";
import { hashPassword } from "./password-utils";

/**
 * Create test accounts if they don't exist and environment allows
 */
async function createTestAccountsIfNeeded(db: any) {
  try {
    // Check if test accounts already exist
    const existingTestSchool = await db.select().from(users).where(eq(users.username, "test_school")).limit(1);
    const existingTestViewer = await db.select().from(users).where(eq(users.username, "test_viewer")).limit(1);
    
    if (existingTestSchool.length > 0 && existingTestViewer.length > 0) {
      console.log("✅ Test accounts already exist, skipping creation");
      return;
    }

    console.log("📝 Creating test accounts...");

    // Create test school first if it doesn't exist
    if (existingTestSchool.length === 0) {
      const testSchoolResult = await db.insert(schools).values({
        username: "test_school",
        name: "Albesta Academy",
        address: "123 Education Street",
        country: "United States",
        state: "California",
        city: "Test City",
        email: "contact@testschool.edu",
        phoneNumber: "+15551234567",
        website: "https://testschool.edu",
        yearFounded: 1985,
        registrationNumber: "REG-12345-TEST",
        approvalStatus: "approved",
        activationCode: "TEST-ACT-123",
        isEmailVerified: true, // Test school is pre-verified
      }).returning();

      const testSchoolId = testSchoolResult[0].id;

      // Create test school user with hashed password
      const plainPassword = process.env.TEST_SCHOOL_PASSWORD || "12345";
      const hashedPassword = await hashPassword(plainPassword);
      
      await db.insert(users).values({
        username: process.env.TEST_SCHOOL_USERNAME || "test_school",
        password: hashedPassword,
        userType: "school",
        firstName: "Test",
        lastName: "Administrator",
        fullName: "Test Administrator",
        dateOfBirth: "1980-01-01",
        email: "admin@testschool.edu",
        phoneNumber: "(1)5551234567",
        schoolId: testSchoolId,
        isEmailVerified: true, // Test accounts are pre-verified
      });
    }

    // Create test viewer user if it doesn't exist
    if (existingTestViewer.length === 0) {
      const plainPassword = process.env.TEST_VIEWER_PASSWORD || "12345";
      const hashedPassword = await hashPassword(plainPassword);
      
      await db.insert(users).values({
        username: process.env.TEST_VIEWER_USERNAME || "test_viewer",
        password: hashedPassword,
        userType: "viewer",
        firstName: "Test",
        lastName: "Viewer",
        fullName: "Test Viewer",
        dateOfBirth: "1995-01-01",
        email: "viewer@testuser.com",
        phoneNumber: "+15559876543",
        isEmailVerified: true, // Test accounts are pre-verified
      });
    }

    console.log("✅ Test accounts created:");
    console.log("   - School: test_school (password: [SECURED])");
    console.log("   - Viewer: test_viewer (password: [SECURED])");
  } catch (error) {
    console.error("❌ Failed to create test accounts:", error);
  }
}

/**
 * Backfill the canonical organization model from legacy school records.
 * This is intentionally idempotent: legacy tables remain the source of truth
 * until the remaining school-keyed routes and screens are migrated.
 */
export async function backfillLegacySchoolsToOrganizations(db: any) {
  const legacySchools = await db.select().from(schools);
  let organizationsLinked = 0;
  let membershipsCreated = 0;

  for (const school of legacySchools) {
    const slug = `${school.username}-${school.id.slice(0, 8)}`
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "-");

    let organization = school.organizationId
      ? (await db.select().from(organizations).where(eq(organizations.id, school.organizationId)).limit(1))[0]
      : undefined;

    if (!organization) {
      const admins = await db.select().from(users).where(eq(users.schoolId, school.id));
      const [created] = await db.insert(organizations).values({
        slug,
        organizationType: school.organizationType || "secondary_school",
        name: school.name,
        description: school.aboutDescription,
        website: school.website,
        email: school.email,
        phoneNumber: school.phoneNumber,
        country: school.country,
        state: school.state,
        city: school.city,
        address: school.address,
        yearFounded: school.yearFounded,
        registrationNumber: school.registrationNumber,
        verificationDocumentId: school.accreditationCloudinaryId,
        logo: school.logo,
        coverPhoto: school.coverPhoto,
        approvalStatus: school.approvalStatus || "pending",
        emailVerifiedAt: school.isEmailVerified ? new Date() : null,
        approvedBy: school.approvedBy,
        approvedAt: school.approvedAt,
        createdBy: admins[0]?.id || null,
      }).onConflictDoNothing().returning();

      organization = created || (await db.select().from(organizations)
        .where(eq(organizations.slug, slug)).limit(1))[0];

      if (organization) {
        await db.update(schools).set({ organizationId: organization.id })
          .where(eq(schools.id, school.id));
        organizationsLinked++;
      }
    }

    if (!organization) continue;

    const schoolAdmins = await db.select().from(users).where(eq(users.schoolId, school.id));
    for (const admin of schoolAdmins) {
      const existingMemberships = await db.select().from(organizationMemberships)
        .where(eq(organizationMemberships.userId, admin.id));
      const alreadyLinked = existingMemberships.some((membership: any) =>
        membership.organizationId === organization.id
      );
      if (alreadyLinked) continue;

      const isApproved = school.approvalStatus === "approved";
      const [createdMembership] = await db.insert(organizationMemberships).values({
        organizationId: organization.id,
        userId: admin.id,
        role: "owner",
        status: isApproved ? "active" : "pending",
        verificationStatus: school.isEmailVerified ? "verified" : "unverified",
        joinedAt: isApproved ? new Date() : null,
      }).onConflictDoNothing().returning();

      if (createdMembership) membershipsCreated++;
    }
  }

  console.log(`✅ Organization backfill complete: ${organizationsLinked} schools linked, ${membershipsCreated} admin memberships created`);
}

/**
 * Initialize database tables and default data for production deployment
 * This ensures tables exist and creates a default super-admin account
 */
export async function initializeDatabase() {
  try {
    console.log("🔄 Initializing database...");
    
    // Try the standard Neon HTTP approach first
    try {
      const db = await testDatabaseConnection();
      
      // Repair older databases that predate the logged-in memory uploader column.
      // This is idempotent and preserves all existing memory records.
      await db.execute(sql`
        ALTER TABLE IF EXISTS "memories"
        ADD COLUMN IF NOT EXISTS "user_id" varchar REFERENCES "users"("id")
      `);
      console.log("✅ Verified memories.user_id column");

      // Education level is no longer part of affiliation or publication records.
      // Drop legacy columns only after the application schema has stopped referencing them.
      await db.execute(sql`ALTER TABLE IF EXISTS "organization_affiliation_requests" DROP COLUMN IF EXISTS "education_level"`);
      await db.execute(sql`ALTER TABLE IF EXISTS "organization_affiliations" DROP COLUMN IF EXISTS "education_level"`);
      await db.execute(sql`ALTER TABLE IF EXISTS "organization_books" DROP COLUMN IF EXISTS "education_level"`);
      console.log("✅ Removed legacy education-level columns from organization records");

      // Table of contents entries use only a title and content-page number.
      await db.execute(sql`ALTER TABLE IF EXISTS "table_of_contents" DROP COLUMN IF EXISTS "description"`);

      // Repair older databases that predate the account security columns.
      // This is idempotent and preserves all existing user records.
      await db.execute(sql`
        ALTER TABLE IF EXISTS "users"
          ADD COLUMN IF NOT EXISTS "two_factor_enabled" boolean NOT NULL DEFAULT false,
          ADD COLUMN IF NOT EXISTS "auth_version" integer NOT NULL DEFAULT 0,
          ADD COLUMN IF NOT EXISTS "two_factor_code" text,
          ADD COLUMN IF NOT EXISTS "two_factor_code_expires_at" timestamp,
          ADD COLUMN IF NOT EXISTS "two_factor_code_sent_at" timestamp,
          ADD COLUMN IF NOT EXISTS "two_factor_code_purpose" text,
          ADD COLUMN IF NOT EXISTS "last_username_change" timestamp
      `);
      console.log("✅ Verified users security columns");

      // Organization Books: independently managed publication slots.
      // Traditional Yearbook records link to their publication slots.
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "organization_books" (
          "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
          "school_id" varchar NOT NULL REFERENCES "schools"("id"),
          "book_type" text NOT NULL,
          "category" text,
          "custom_category" text,
          "title" text NOT NULL,
          "publication_year" integer,
          "yearbook_id" varchar REFERENCES "yearbooks"("id"),
          "file_url" text,
          "file_public_id" text,
          "file_name" text,
          "mime_type" text,
          "status" text NOT NULL DEFAULT 'draft',
          "created_by" varchar NOT NULL REFERENCES "users"("id"),
          "created_at" timestamp DEFAULT now(),
          "updated_at" timestamp DEFAULT now()
        )
      `);
      await db.execute(sql`ALTER TABLE "organization_books" DROP COLUMN IF EXISTS "description"`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "organization_books_school_created_idx" ON "organization_books" ("school_id", "created_at")`);
      await db.execute(sql`
        INSERT INTO "organization_books"
          ("school_id", "book_type", "title", "publication_year", "yearbook_id", "status", "created_by")
        SELECT y."school_id", 'yearbook', y."title", y."year", y."id",
          CASE WHEN y."is_published" THEN 'published' ELSE 'draft' END,
          COALESCE(
            (SELECT u."id" FROM "users" u WHERE u."username" = s."username" LIMIT 1),
            (SELECT u."id" FROM "users" u WHERE u."user_type" = 'super_admin' LIMIT 1)
          )
        FROM "yearbooks" y
        INNER JOIN "schools" s ON s."id" = y."school_id"
        WHERE EXISTS (SELECT 1 FROM "users")
          AND COALESCE(
            (SELECT u."id" FROM "users" u WHERE u."username" = s."username" LIMIT 1),
            (SELECT u."id" FROM "users" u WHERE u."user_type" = 'super_admin' LIMIT 1)
          ) IS NOT NULL
          AND NOT EXISTS (
          SELECT 1 FROM "organization_books" b WHERE b."yearbook_id" = y."id"
        )
      `);
      console.log("✅ Verified organization Books catalog and migrated existing Yearbooks");

      // Durable Cloudinary cleanup jobs must exist before the background worker starts.
      // This is additive and safe for both existing and newly initialized databases.
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "cloudinary_cleanup_queue" (
          "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
          "public_id" text NOT NULL,
          "resource_type" text NOT NULL DEFAULT 'image',
          "attempts" integer NOT NULL DEFAULT 0,
          "next_attempt_at" timestamp NOT NULL DEFAULT now(),
          "locked_at" timestamp,
          "last_error" text,
          "created_at" timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS "cloudinary_cleanup_asset_unique" ON "cloudinary_cleanup_queue" ("public_id", "resource_type")`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "cloudinary_cleanup_due_idx" ON "cloudinary_cleanup_queue" ("next_attempt_at", "locked_at")`);
      console.log("✅ Verified persistent Cloudinary cleanup queue");

      // Viewer/School remain legacy userType values; global roles belong to Users.
      await db.execute(sql.raw("UPDATE users SET role = 'user' WHERE role IN ('viewer', 'school')"));
      console.log("✅ Normalized legacy account roles to User");


      // Check if users table exists and has data
      const existingUsers = await db.select().from(users).limit(1);
      
      // If no users exist, create default super-admin
      if (existingUsers.length === 0) {
        console.log("📝 Creating default super-admin account...");
        
        const plainPassword = process.env.SUPER_ADMIN_PASSWORD;
        if (!plainPassword) {
          throw new Error('SUPER_ADMIN_PASSWORD environment variable is required for security. Please set it in your environment.');
        }
        const hashedPassword = await hashPassword(plainPassword);
        
        await db.insert(users).values({
          username: "admin",
          password: hashedPassword,
          userType: "super_admin",
          role: "super_admin",
          firstName: "Super",
          lastName: "Admin",
          fullName: "Super Admin", // Required field
          dateOfBirth: "1990-01-01",
          email: "netonwabuisi83@gmail.com",
        });
        
        console.log("✅ Default super-admin created:");
        console.log("   Username: admin");
        console.log("   Password: [SECURED - bcrypt hashed]");
        console.log("   ✅ Using secure password from environment variables");
      } else {
        console.log("✅ Users table already has data, skipping super-admin creation");
      }

      // The seeded admin account is the moderator account. Repair older
      // databases where it may have been created with the default user role.
      const seededAdmin = await db
        .select()
        .from(users)
        .where(eq(users.username, "admin"))
        .limit(1);

      if (
        seededAdmin.length > 0 &&
        (seededAdmin[0].userType !== "super_admin" ||
          seededAdmin[0].role !== "super_admin")
      ) {
        await db
          .update(users)
          .set({ userType: "super_admin", role: "super_admin" })
          .where(eq(users.username, "admin"));
        console.log("✅ Repaired admin account with super-admin moderator access");
      }

      // Create test accounts if environment variables are set
      if (process.env.NODE_ENV === "development" || process.env.CREATE_TEST_ACCOUNTS === "true") {
        await createTestAccountsIfNeeded(db);
      }

      await backfillLegacySchoolsToOrganizations(db);
      
      console.log("✅ Database initialization complete");
      return;
      
    } catch (neonError) {
      console.warn("⚠️  Standard Neon connection failed, trying fallback approach...");
      console.warn("Neon error:", neonError instanceof Error ? neonError.message : neonError);
      
      // Try the fallback approach using basic PostgreSQL
      const fallbackSuccess = await initializeDatabaseFallback();
      
      if (fallbackSuccess) {
        console.log("✅ Database initialization completed using fallback method");
        return;
      } else {
        throw new Error("Both standard and fallback database initialization methods failed");
      }
    }
    
  } catch (error) {
    console.error("❌ Database initialization failed:", error);
    
    // If tables don't exist, they should be created via drizzle push
    if (error instanceof Error && error.message.includes('relation') && error.message.includes('does not exist')) {
      console.log("💡 Tables don't exist. Run 'npm run db:push' to create them");
      console.log("💡 For Render deployment, ensure your build command includes 'npm run db:push'");
    }
    
    throw error;
  }
}

/**
 * Check if super-admin exists and create one if needed
 */
export async function ensureSuperAdminExists() {
  try {
    // Test database connection
    const db = await testDatabaseConnection();
    
    const superAdmin = await db.select().from(users).where(eq(users.userType, "super_admin")).limit(1);
    
    if (superAdmin.length === 0) {
      console.log("📝 No super-admin found, creating default account...");
      
      const plainPassword = process.env.SUPER_ADMIN_PASSWORD;
      if (!plainPassword) {
        throw new Error('SUPER_ADMIN_PASSWORD environment variable is required for security. Please set it in your environment.');
      }
      const hashedPassword = await hashPassword(plainPassword);
      
      await db.insert(users).values({
        username: "admin",
        password: hashedPassword,
        userType: "super_admin", 
        role: "super_admin",
        firstName: "Super",
        lastName: "Admin",
        fullName: "Super Admin", // Required field
        dateOfBirth: "1990-01-01",
        email: "netonwabuisi83@gmail.com",
      });
      
      console.log("✅ Default super-admin created (username: admin, password: [SECURED - bcrypt hashed])");
      return true;
    }
    
    return false;
  } catch (error) {
    console.error("❌ Failed to check/create super-admin:", error);
    return false;
  }
}