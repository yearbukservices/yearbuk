import postgres from "postgres";
import { spawnSync } from "node:child_process";

/**
 * Initialize the Drizzle schema only when the public schema is completely
 * empty. Existing databases are never force-pushed or altered by this step;
 * additive compatibility changes remain in migrate-legacy-schema.ts.
 */
async function bootstrap() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required to initialize the database");
  }

  const sql = postgres(databaseUrl, {
    max: 1,
    connect_timeout: 15,
    prepare: false,
    onnotice: () => {},
  });

  let tableCount = 0;
  let usersTableExists = false;

  try {
    const [state] = await sql`
      SELECT
        count(*)::integer AS table_count,
        to_regclass('public.users') IS NOT NULL AS users_table_exists
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    `;
    tableCount = Number(state.table_count);
    usersTableExists = state.users_table_exists === true;
  } finally {
    await sql.end();
  }

  if (usersTableExists) {
    console.log("Found existing Yearbuk schema; skipping fresh-database bootstrap.");
    return;
  }

  if (tableCount > 0) {
    throw new Error(
      "The connected database is not empty but the required public.users table is missing. " +
      "Refusing to push the full schema into a partially initialized database. " +
      "Check DATABASE_URL or restore the database's foundational schema first."
    );
  }

  console.log("Empty PostgreSQL database detected. Creating the foundational Yearbuk schema...");
  const result = spawnSync("pnpm", ["exec", "drizzle-kit", "push"], {
    stdio: "inherit",
    env: process.env,
  });

  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`Drizzle schema bootstrap failed (exit code ${result.status ?? "unknown"}).`);
  }

  console.log("Foundational Yearbuk schema created successfully.");
}

bootstrap().catch((error) => {
  console.error("Database bootstrap failed:", error);
  process.exitCode = 1;
});
