/**
 * Retire the obsolete alumni-verification tables after verifying every
 * migratable request/badge has a corresponding affiliation record.
 * Ambiguous or unsupported legacy rows stop the migration rather than vanish.
 */
export const id = "0010_retire_legacy_alumni_verification_tables";

export const statements = [
  `DO $migration$
   DECLARE
     unmigrated boolean;
   BEGIN
     IF to_regclass('public.alumni_requests') IS NOT NULL THEN
       EXECUTE $sql$
         SELECT EXISTS (
           SELECT 1 FROM alumni_requests legacy
           WHERE NOT EXISTS (
             SELECT 1 FROM organization_affiliation_requests migrated
             WHERE migrated.custom_details->>'legacyAlumniRequestId' = legacy.id
           )
           AND NOT EXISTS (
             SELECT 1 FROM organization_affiliations migrated
             WHERE migrated.custom_details->>'legacyAlumniRequestId' = legacy.id
           )
         )
       $sql$ INTO unmigrated;
       IF unmigrated THEN
         RAISE EXCEPTION 'Legacy alumni_requests contain rows not migrated to the affiliation system';
       END IF;
     END IF;

     IF to_regclass('public.alumni_badges') IS NOT NULL THEN
       EXECUTE $sql$
         SELECT EXISTS (
           SELECT 1 FROM alumni_badges legacy
           WHERE NOT EXISTS (
             SELECT 1 FROM organization_affiliation_requests migrated
             WHERE migrated.custom_details->>'legacyAlumniBadgeId' = legacy.id
           )
           AND NOT EXISTS (
             SELECT 1 FROM organization_affiliations migrated
             WHERE migrated.custom_details->>'legacyAlumniBadgeId' = legacy.id
           )
         )
       $sql$ INTO unmigrated;
       IF unmigrated THEN
         RAISE EXCEPTION 'Legacy alumni_badges contain unverified or ambiguous rows not migrated to affiliations';
       END IF;
     END IF;

     IF to_regclass('public.alumni_request_blocks') IS NOT NULL THEN
       EXECUTE 'SELECT EXISTS (SELECT 1 FROM alumni_request_blocks)' INTO unmigrated;
       IF unmigrated THEN
         RAISE EXCEPTION 'Legacy alumni_request_blocks contain rows; reconcile them before retiring the table';
       END IF;
     END IF;
   END
   $migration$`,
  `DROP TABLE IF EXISTS "alumni_request_blocks"`,
  `DROP TABLE IF EXISTS "alumni_badges"`,
  `DROP TABLE IF EXISTS "alumni_requests"`,
] as const;
