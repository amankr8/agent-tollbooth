/**
 * Seeds the default demo policy for `localhost` into Postgres (source of truth)
 * and Upstash Redis (edge cache). Safe to re-run: existing policies are left as-is
 * unless --reset is passed.
 *
 *   pnpm --filter web db:seed           # seed if missing
 *   pnpm --filter web db:seed --reset   # overwrite with defaults
 */
import { existsSync } from "node:fs";

if (existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}

async function main() {
  const { createDefaultSitePolicy } = await import("@agent-tollbooth/edge-sdk");
  const { loadPolicyFromDb, syncPolicyWriteThrough, getPolicyStore } =
    await import("../src/lib/tollbooth");

  const reset = process.argv.includes("--reset");
  const domain = "localhost";

  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not set in apps/web/.env.local");
  }

  const existing = await loadPolicyFromDb(domain);
  if (existing && !reset) {
    await getPolicyStore().setPolicy(domain, existing);
    console.log(
      `Policy for ${domain} already in Postgres (${existing.rules.length} rules); re-synced to edge store.`,
    );
    return;
  }

  const { persistedToDb } = await syncPolicyWriteThrough(
    createDefaultSitePolicy(domain),
  );
  if (!persistedToDb) {
    throw new Error("Failed to persist policy to Postgres (see warning above)");
  }
  console.log(
    `${reset ? "Reset" : "Seeded"} default policy for ${domain} (store: ${getPolicyStore().mode}).`,
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
