import postgres from "postgres";

/**
 * Destructive cleanup for the retired page-based Interactive Yearbook system.
 *
 * This permanently deletes all legacy interactive-yearbook content and removes
 * the old foreign-key column from organization_books. It is intentionally
 * isolated from the traditional yearbooks, organizations, and community groups.
 */
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is required to remove legacy interactive-yearbook tables");
}

const sql = postgres(databaseUrl, {
  max: 1,
  connect_timeout: 15,
  prepare: false,
  onnotice: () => {},
});

try {
  await sql.begin(async (tx) => {
    // Remove the legacy publication-slot reference first. Its foreign key
    // depends on interactive_yearbooks, so the column must be removed before
    // dropping that parent table (Postgres error 2BP01 otherwise).
    await tx.unsafe(`
      ALTER TABLE IF EXISTS "organization_books"
      DROP COLUMN IF EXISTS "interactive_yearbook_id"
    `);

    // Drop dependent records before their parent tables.
    await tx.unsafe(`DROP TABLE IF EXISTS "interactive_yearbook_memories"`);
    await tx.unsafe(`DROP TABLE IF EXISTS "interactive_yearbook_events"`);
    await tx.unsafe(`DROP TABLE IF EXISTS "interactive_yearbook_profiles"`);
    await tx.unsafe(`DROP TABLE IF EXISTS "interactive_yearbook_pages"`);
    await tx.unsafe(`DROP TABLE IF EXISTS "interactive_yearbooks"`);
  });

  console.log("Legacy interactive-yearbook database cleanup completed.");
} catch (error) {
  console.error("Failed to remove legacy interactive-yearbook database objects:", error);
  process.exitCode = 1;
} finally {
  await sql.end();
}
