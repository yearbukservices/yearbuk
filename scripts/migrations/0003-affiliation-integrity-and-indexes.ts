/**
 * Enforce the affiliation rules in PostgreSQL and index the query paths used
 * by User affiliation screens and Organization management screens.
 *
 * The preflight refuses to silently delete or merge records. If legacy
 * duplicates exist, resolve them explicitly before retrying this migration.
 */
export const id = "0003_affiliation_integrity_and_indexes";

export const statements = [
  `DO $migration$
   BEGIN
     IF EXISTS (
       SELECT 1
       FROM organization_affiliations
       WHERE status = 'active'
       GROUP BY organization_id, user_id, relationship_type
       HAVING count(*) > 1
     ) THEN
       RAISE EXCEPTION 'Cannot enforce active affiliation uniqueness: duplicate active Organization/User/relationship records exist';
     END IF;

     IF EXISTS (
       SELECT 1
       FROM organization_affiliations
       WHERE status = 'active' AND relationship_type = 'student'
       GROUP BY user_id
       HAVING count(*) > 1
     ) THEN
       RAISE EXCEPTION 'Cannot enforce one active Member Organization per User: duplicate active Student affiliations exist';
     END IF;

     IF EXISTS (
       SELECT 1
       FROM organization_affiliation_requests
       WHERE status IN ('pending', 'awaiting_school_approval')
       GROUP BY organization_id, user_id, relationship_type
       HAVING count(*) > 1
     ) THEN
       RAISE EXCEPTION 'Cannot enforce open affiliation request uniqueness: duplicate pending requests or invitations exist';
     END IF;
   END
   $migration$`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "organization_affiliations_active_org_user_type_unique"
   ON "organization_affiliations" ("organization_id", "user_id", "relationship_type")
   WHERE "status" = 'active'`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "organization_affiliations_one_active_student_per_user_unique"
   ON "organization_affiliations" ("user_id")
   WHERE "status" = 'active' AND "relationship_type" = 'student'`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "organization_affiliation_requests_one_open_pair_type_unique"
   ON "organization_affiliation_requests" ("organization_id", "user_id", "relationship_type")
   WHERE "status" IN ('pending', 'awaiting_school_approval')`,
  `CREATE INDEX IF NOT EXISTS "organization_affiliations_user_status_type_idx"
   ON "organization_affiliations" ("user_id", "status", "relationship_type")`,
  `CREATE INDEX IF NOT EXISTS "organization_affiliations_org_status_type_idx"
   ON "organization_affiliations" ("organization_id", "status", "relationship_type")`,
  `CREATE INDEX IF NOT EXISTS "organization_affiliations_source_request_idx"
   ON "organization_affiliations" ("source_request_id")
   WHERE "source_request_id" IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS "organization_affiliation_requests_user_status_initiated_idx"
   ON "organization_affiliation_requests" ("user_id", "status", "initiated_by", "created_at" DESC)`,
  `CREATE INDEX IF NOT EXISTS "organization_affiliation_requests_org_status_type_idx"
   ON "organization_affiliation_requests" ("organization_id", "status", "relationship_type", "created_at" DESC)`,
  `CREATE INDEX IF NOT EXISTS "organization_memberships_user_status_role_idx"
   ON "organization_memberships" ("user_id", "status", "role")`,
  `CREATE INDEX IF NOT EXISTS "organization_memberships_org_status_role_idx"
   ON "organization_memberships" ("organization_id", "status", "role")`,
] as const;
