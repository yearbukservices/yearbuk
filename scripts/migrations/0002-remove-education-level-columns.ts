/**
 * Remove the retired education-level dimension from all current and legacy
 * tables. Organization type and affiliation status are the supported concepts;
 * education level is not part of the Yearbuk data model.
 */
export const id = "0002_remove_education_level_columns";

export const statements = [
  `ALTER TABLE IF EXISTS "organization_affiliation_requests" DROP COLUMN IF EXISTS "education_level"`,
  `ALTER TABLE IF EXISTS "organization_affiliations" DROP COLUMN IF EXISTS "education_level"`,
  `ALTER TABLE IF EXISTS "organization_books" DROP COLUMN IF EXISTS "education_level"`,
  `ALTER TABLE IF EXISTS "yearbooks" DROP COLUMN IF EXISTS "education_level"`,
  `ALTER TABLE IF EXISTS "schools" DROP COLUMN IF EXISTS "education_levels"`,
  `ALTER TABLE IF EXISTS "cart_items" DROP COLUMN IF EXISTS "education_level"`,
  `ALTER TABLE IF EXISTS "memories" DROP COLUMN IF EXISTS "education_level"`,
  `ALTER TABLE IF EXISTS "yearbook_codes" DROP COLUMN IF EXISTS "education_level"`,
  `ALTER TABLE IF EXISTS "year_purchases" DROP COLUMN IF EXISTS "education_level"`,
  `ALTER TABLE IF EXISTS "alumni_requests" DROP COLUMN IF EXISTS "education_level"`,
  `ALTER TABLE IF EXISTS "alumni_badges" DROP COLUMN IF EXISTS "education_level"`,
  `ALTER TABLE IF EXISTS "viewer_year_purchases" DROP COLUMN IF EXISTS "education_level"`,
] as const;
