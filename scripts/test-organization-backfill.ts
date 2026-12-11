import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { organizations, organizationMemberships, schools, users } from "../shared/schema";
import { testDatabaseConnection } from "../server/database-connection";
import { initializeDatabaseFallback } from "../server/render-fallback";
import { backfillLegacySchoolsToOrganizations } from "../server/initialize-database";

const db = await testDatabaseConnection();
const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
const schoolUsername = `ci_org_${suffix}`;
const userUsername = `ci_owner_${suffix}`;
let schoolId: string | undefined;
let userId: string | undefined;
let organizationId: string | undefined;

try {
  const [school] = await db.insert(schools).values({
    username: schoolUsername,
    organizationType: "nysc",
    name: "CI NYSC Organization",
    country: "Nigeria",
    city: "Abuja",
    email: `org_${suffix}@example.test`,
    phoneNumber: "+2348000000000",
    yearFounded: 2020,
    registrationNumber: `CI-${suffix}`,
    approvalStatus: "approved",
    isEmailVerified: true,
  }).returning({ id: schools.id });
  schoolId = school.id;

  const [user] = await db.insert(users).values({
    username: userUsername,
    password: "ci-test-password-hash",
    userType: "school",
    role: "user",
    firstName: "CI",
    lastName: "Owner",
    fullName: "CI Organization Owner",
    dateOfBirth: "1980-01-01",
    email: `owner_${suffix}@example.test`,
    schoolId,
    isEmailVerified: true,
  }).returning({ id: users.id });
  userId = user.id;

  await backfillLegacySchoolsToOrganizations(db);
  await backfillLegacySchoolsToOrganizations(db);

  const [linkedSchool] = await db.select({
    organizationId: schools.organizationId,
    organizationType: schools.organizationType,
  }).from(schools).where(eq(schools.id, schoolId)).limit(1);
  if (!linkedSchool?.organizationId) throw new Error("Backfill did not link the legacy school to an organization");
  organizationId = linkedSchool.organizationId;
  if (linkedSchool.organizationType !== "nysc") throw new Error("Backfill did not preserve organization type");

  const [organization] = await db.select().from(organizations)
    .where(eq(organizations.id, organizationId)).limit(1);
  if (!organization || organization.organizationType !== "nysc") {
    throw new Error("Canonical organization record was not created with the expected type");
  }

  const memberships = await db.select().from(organizationMemberships).where(and(
    eq(organizationMemberships.organizationId, organizationId),
    eq(organizationMemberships.userId, userId),
  ));
  if (memberships.length !== 1 || memberships[0].role !== "owner" || memberships[0].status !== "active") {
    throw new Error("Backfill did not create exactly one active owner membership");
  }

  // Exercise the pg Pool fallback path against the same fixture after removing
  // the primary initializer's records. This proves both startup paths preserve
  // the organization category and create a single active owner membership.
  await db.delete(organizationMemberships).where(eq(organizationMemberships.organizationId, organizationId));
  await db.update(schools).set({ organizationId: null }).where(eq(schools.id, schoolId));
  await db.delete(organizations).where(eq(organizations.id, organizationId));
  organizationId = undefined;

  const fallbackSucceeded = await initializeDatabaseFallback();
  if (!fallbackSucceeded) throw new Error("PostgreSQL fallback initializer failed");

  const [fallbackSchool] = await db.select({
    organizationId: schools.organizationId,
    organizationType: schools.organizationType,
  }).from(schools).where(eq(schools.id, schoolId)).limit(1);
  if (!fallbackSchool?.organizationId || fallbackSchool.organizationType !== "nysc") {
    throw new Error("Fallback did not link the legacy school or preserve its organization type");
  }
  organizationId = fallbackSchool.organizationId;

  const fallbackMemberships = await db.select().from(organizationMemberships).where(and(
    eq(organizationMemberships.organizationId, organizationId),
    eq(organizationMemberships.userId, userId),
  ));
  if (fallbackMemberships.length !== 1 || fallbackMemberships[0].role !== "owner" || fallbackMemberships[0].status !== "active") {
    throw new Error("Fallback did not create exactly one active owner membership");
  }

  console.log("Organization backfill integration check passed for primary and fallback initializers.");
} finally {
  if (organizationId) {
    await db.delete(organizationMemberships).where(eq(organizationMemberships.organizationId, organizationId));
    await db.update(schools).set({ organizationId: null }).where(eq(schools.id, schoolId!));
    await db.delete(organizations).where(eq(organizations.id, organizationId));
  }
  if (userId) await db.delete(users).where(eq(users.id, userId));
  if (schoolId) await db.delete(schools).where(eq(schools.id, schoolId));
  await db.$client.end({ timeout: 5 });
}
