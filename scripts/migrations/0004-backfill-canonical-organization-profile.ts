/**
 * Backfill the canonical Organization profile from its linked legacy School
 * record without overwriting any non-null canonical value.
 *
 * This keeps existing public profiles intact while the remaining School-keyed
 * application paths are migrated to organizations.
 */
export const id = "0004_backfill_canonical_organization_profile";

export const statements = [
  `UPDATE "organizations" AS organization
   SET
     "description" = COALESCE(organization."description", school."about_description"),
     "website" = COALESCE(organization."website", school."website"),
     "state" = COALESCE(organization."state", school."state"),
     "address" = COALESCE(organization."address", school."address"),
     "year_founded" = COALESCE(organization."year_founded", school."year_founded"),
     "registration_number" = COALESCE(organization."registration_number", school."registration_number"),
     "logo" = COALESCE(organization."logo", school."logo"),
     "cover_photo" = COALESCE(organization."cover_photo", school."cover_photo")
   FROM "schools" AS school
   WHERE school."organization_id" = organization."id"
     AND (
       (organization."description" IS NULL AND school."about_description" IS NOT NULL)
       OR (organization."website" IS NULL AND school."website" IS NOT NULL)
       OR (organization."state" IS NULL AND school."state" IS NOT NULL)
       OR (organization."address" IS NULL AND school."address" IS NOT NULL)
       OR (organization."year_founded" IS NULL AND school."year_founded" IS NOT NULL)
       OR (organization."registration_number" IS NULL AND school."registration_number" IS NOT NULL)
       OR (organization."logo" IS NULL AND school."logo" IS NOT NULL)
       OR (organization."cover_photo" IS NULL AND school."cover_photo" IS NOT NULL)
     )`,
] as const;
