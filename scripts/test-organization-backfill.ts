import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import {
  organizations,
  organizationMemberships,
  schools,
  users,
  communityGroups,
  communityGroupMemberships,
  interactiveYearbooks,
  interactiveYearbookProfiles,
  interactiveYearbookEvents,
  interactiveYearbookMemories,
} from "../shared/schema";
import { testDatabaseConnection } from "../server/database-connection";
import { backfillLegacySchoolsToOrganizations } from "../server/initialize-database";

const db = await testDatabaseConnection();
const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
const schoolUsername = `ci_org_${suffix}`;
const userUsername = `ci_owner_${suffix}`;
let schoolId: string | undefined;
let userId: string | undefined;
let organizationId: string | undefined;
let groupId: string | undefined;
let interactiveYearbookId: string | undefined;
let eventId: string | undefined;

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

  const [group] = await db.insert(communityGroups).values({
    organizationId,
    name: "CI NYSC Cohort",
    slug: `ci-nysc-${suffix}`,
    groupType: "cohort",
    visibility: "members",
    approvalStatus: "approved",
    isOfficial: true,
    createdBy: userId,
    metadata: { batch: "A", stream: "1", state: "FCT" },
  }).returning({ id: communityGroups.id });
  groupId = group.id;

  const [groupMembership] = await db.insert(communityGroupMemberships).values({
    groupId,
    userId,
    role: "owner",
    status: "active",
    verificationStatus: "verified",
    joinedAt: new Date(),
  }).returning({ id: communityGroupMemberships.id });
  if (!groupMembership?.id) throw new Error("Could not create a group membership");

  const [interactiveYearbook] = await db.insert(interactiveYearbooks).values({
    organizationId,
    groupId,
    title: "CI Interactive Yearbook",
    slug: `ci-yearbook-${suffix}`,
    visibility: "members",
    status: "draft",
    createdBy: userId,
  }).returning({ id: interactiveYearbooks.id });
  interactiveYearbookId = interactiveYearbook.id;

  const [profile] = await db.insert(interactiveYearbookProfiles).values({
    interactiveYearbookId,
    userId,
    headline: "CI Cohort Member",
    bio: "Temporary profile for schema integration validation.",
    achievements: ["Completed CI integration test"],
    customFields: { serviceState: "FCT" },
    status: "approved",
    reviewedBy: userId,
    reviewedAt: new Date(),
  }).returning({ id: interactiveYearbookProfiles.id });
  if (!profile?.id) throw new Error("Could not create an interactive yearbook profile");

  const [event] = await db.insert(interactiveYearbookEvents).values({
    interactiveYearbookId,
    title: "CI Cohort Gathering",
    eventDate: new Date(),
    createdBy: userId,
    status: "approved",
    reviewedBy: userId,
    reviewedAt: new Date(),
    metadata: { eventKind: "integration-test" },
  }).returning({ id: interactiveYearbookEvents.id });
  eventId = event.id;

  const [memory] = await db.insert(interactiveYearbookMemories).values({
    interactiveYearbookId,
    eventId,
    userId,
    title: "CI Shared Memory",
    mediaUrl: "https://example.test/ci-memory.jpg",
    mediaType: "image",
    status: "approved",
    reviewedBy: userId,
    reviewedAt: new Date(),
  }).returning({ id: interactiveYearbookMemories.id });
  if (!memory?.id) throw new Error("Could not create an interactive yearbook memory");

  const duplicateGroupMembership = await db.insert(communityGroupMemberships).values({
    groupId,
    userId,
    role: "member",
    status: "pending",
  }).onConflictDoNothing().returning({ id: communityGroupMemberships.id });
  if (duplicateGroupMembership.length !== 0) {
    throw new Error("Group membership unique constraint did not prevent a duplicate");
  }

  console.log("Organization backfill and interactive yearbook schema checks passed.");

} finally {
  if (interactiveYearbookId) {
    await db.delete(interactiveYearbookMemories).where(eq(interactiveYearbookMemories.interactiveYearbookId, interactiveYearbookId));
    await db.delete(interactiveYearbookEvents).where(eq(interactiveYearbookEvents.interactiveYearbookId, interactiveYearbookId));
    await db.delete(interactiveYearbookProfiles).where(eq(interactiveYearbookProfiles.interactiveYearbookId, interactiveYearbookId));
    await db.delete(interactiveYearbooks).where(eq(interactiveYearbooks.id, interactiveYearbookId));
  }
  if (groupId) {
    await db.delete(communityGroupMemberships).where(eq(communityGroupMemberships.groupId, groupId));
    await db.delete(communityGroups).where(eq(communityGroups.id, groupId));
  }
  if (organizationId) {
    await db.delete(organizationMemberships).where(eq(organizationMemberships.organizationId, organizationId));
    await db.update(schools).set({ organizationId: null }).where(eq(schools.id, schoolId!));
    await db.delete(organizations).where(eq(organizations.id, organizationId));
  }
  if (userId) await db.delete(users).where(eq(users.id, userId));
  if (schoolId) await db.delete(schools).where(eq(schools.id, schoolId));
  await db.$client.end({ timeout: 5 });
}
