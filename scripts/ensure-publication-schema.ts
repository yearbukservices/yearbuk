import postgres from "postgres";
import crypto from "crypto";

/**
 * Synchronize the configured Publisher Agreement version.
 * All schema creation and alteration is handled by scripts/run-migrations.ts.
 */
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required to synchronize the Publisher Agreement");

const sql = postgres(databaseUrl, {
  max: 1,
  connect_timeout: 15,
  prepare: false,
  onnotice: () => {},
});

try {
  const agreementVersion = process.env.PUBLISHER_AGREEMENT_VERSION?.trim();
  const agreementTerms = process.env.PUBLISHER_AGREEMENT_TERMS?.trim();

  if (agreementVersion && agreementTerms) {
    const contentHash = crypto.createHash("sha256").update(agreementTerms).digest("hex");
    await sql.begin(async (tx) => {
      const [existing] = await tx`
        SELECT id, content_hash
        FROM publisher_agreement_versions
        WHERE version = ${agreementVersion}
        LIMIT 1
      `;

      if (existing && existing.content_hash !== contentHash) {
        throw new Error("Publisher Agreement versions are immutable. Use a new PUBLISHER_AGREEMENT_VERSION for changed terms.");
      }

      if (!existing) {
        await tx`UPDATE publisher_agreement_versions SET is_active = false WHERE is_active = true`;
        await tx`
          INSERT INTO publisher_agreement_versions (version, terms, content_hash, is_active)
          VALUES (${agreementVersion}, ${agreementTerms}, ${contentHash}, true)
        `;
      } else {
        await tx`
          UPDATE publisher_agreement_versions
          SET is_active = false
          WHERE is_active = true AND id <> ${existing.id}
        `;
        await tx`
          UPDATE publisher_agreement_versions
          SET is_active = true
          WHERE id = ${existing.id}
        `;
      }
    });
    console.log(`Publisher Agreement ${agreementVersion} is active.`);
  } else {
    console.warn("No Publisher Agreement configured. Paid Yearbook/Other publishing remains gated until PUBLISHER_AGREEMENT_VERSION and PUBLISHER_AGREEMENT_TERMS are set.");
  }

  console.log("Publisher Agreement synchronization complete; schema migrations are managed separately.");
} catch (error) {
  console.error("Failed to synchronize Publisher Agreement:", error);
  process.exitCode = 1;
} finally {
  await sql.end();
}
