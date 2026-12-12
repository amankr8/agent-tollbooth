import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "./schema";

type DbInstance = ReturnType<typeof drizzle<typeof schema>>;

let cachedDb: DbInstance | null = null;

/**
 * Returns a Drizzle PostgreSQL client backed by Neon Serverless HTTP when DATABASE_URL is configured,
 * or `null` when running in zero-config local prototype mode.
 */
export function getDb(): DbInstance | null {
  const url = process.env.DATABASE_URL;
  if (!url) {
    return null;
  }
  if (!cachedDb) {
    const sql = neon(url);
    cachedDb = drizzle(sql, { schema });
  }
  return cachedDb;
}

export * from "./schema";
