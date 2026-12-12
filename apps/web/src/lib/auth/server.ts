import { createNeonAuth } from "@neon/auth/next/server";
import { eq } from "drizzle-orm";
import { getDb, tenants } from "@/db";

export const auth = createNeonAuth({
  baseUrl:
    process.env.NEON_AUTH_BASE_URL ??
    "https://placeholder.neonauth.local/neondb/auth",
  cookies: {
    secret:
      process.env.NEON_AUTH_COOKIE_SECRET ??
      "local-build-placeholder-secret-must-be-32-chars",
  },
});

export interface AuthenticatedContext {
  user: {
    id: string;
    email: string;
    name: string;
  };
  tenant: {
    id: string;
    email: string;
    name: string;
    stripeAccountId: string | null;
  };
}

/**
 * Verifies the current Neon Auth session and ensures a corresponding `tenants` row
 * exists in PostgreSQL. Returns `null` when unauthenticated.
 */
export async function getAuthenticatedTenant(): Promise<AuthenticatedContext | null> {
  if (!process.env.NEON_AUTH_BASE_URL || !process.env.NEON_AUTH_COOKIE_SECRET) {
    return null;
  }

  const { data: session } = await auth.getSession();
  const user = session?.user;
  if (!user?.email) {
    return null;
  }

  const email = user.email.trim().toLowerCase();
  const displayName = user.name?.trim() || email.split("@")[0] || "Publisher";

  const db = getDb();
  if (!db) {
    return {
      user: { id: user.id, email, name: displayName },
      tenant: { id: user.id, email, name: displayName, stripeAccountId: null },
    };
  }

  const [existing] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.email, email))
    .limit(1);

  if (existing) {
    return {
      user: { id: user.id, email, name: displayName },
      tenant: existing,
    };
  }

  const [inserted] = await db
    .insert(tenants)
    .values({ email, name: displayName })
    .returning();

  if (!inserted) {
    return null;
  }

  return {
    user: { id: user.id, email, name: displayName },
    tenant: inserted,
  };
}
