import { defineConfig } from "drizzle-kit";
import { existsSync } from "node:fs";

// drizzle-kit does not load Next.js env files, so load .env.local explicitly.
if (existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}

// Migrations must use the direct (non-pooled) connection.
const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!url) {
  throw new Error(
    "Set DATABASE_URL_UNPOOLED (or DATABASE_URL) in apps/web/.env.local to run drizzle-kit",
  );
}

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: { url },
});
