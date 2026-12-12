import {
  createDefaultSitePolicy,
  createPolicyStore,
  createTollboothHandler,
  DEFAULT_PAY_TO_ADDRESS,
  DEFAULT_USDC_BASE_SEPOLIA,
  DEFAULT_X402_NETWORK,
  normalizeDomain,
  type PolicyStore,
  type SitePolicy,
  type X402Config,
} from "@agent-tollbooth/edge-sdk";
import { asc, eq } from "drizzle-orm";
import { botPolicies, getDb, sites, tenants } from "@/db";

declare global {
  // eslint-disable-next-line no-var
  var __agentTollboothSharedStore: PolicyStore | undefined;
}

export function getPolicyStore(): PolicyStore {
  if (!globalThis.__agentTollboothSharedStore) {
    globalThis.__agentTollboothSharedStore = createPolicyStore({
      redisUrl: process.env.UPSTASH_REDIS_REST_URL,
      redisToken: process.env.UPSTASH_REDIS_REST_TOKEN,
    });
  }
  return globalThis.__agentTollboothSharedStore;
}

export function getX402Config(): X402Config {
  return {
    network: process.env.X402_NETWORK ?? DEFAULT_X402_NETWORK,
    payToAddress: process.env.X402_PAY_TO_ADDRESS ?? DEFAULT_PAY_TO_ADDRESS,
    usdcAssetAddress:
      process.env.X402_USDC_ASSET ?? DEFAULT_USDC_BASE_SEPOLIA,
    facilitatorUrl: process.env.X402_FACILITATOR_URL || undefined,
    defaultPriceUsd: 0.005,
  };
}

export function getTollboothMiddleware() {
  return createTollboothHandler({
    policyStore: getPolicyStore(),
    x402: getX402Config(),
    protectedPrefixes: ["/blog"],
    fallbackToDefaultPolicy: true,
  });
}

export async function getOrSeedSitePolicy(
  domainInput = "localhost",
): Promise<SitePolicy> {
  const domain = normalizeDomain(domainInput);
  const store = getPolicyStore();
  const existing = await store.getPolicy(domain);
  if (existing) {
    return existing;
  }

  // Cache miss: Postgres is the source of truth, so rehydrate Redis from it.
  const fromDb = await loadPolicyFromDb(domain);
  if (fromDb) {
    await store.setPolicy(domain, fromDb);
    return fromDb;
  }

  const seeded = createDefaultSitePolicy(domain);
  await syncPolicyWriteThrough(seeded);
  return seeded;
}

/**
 * Reads a site's policy from PostgreSQL, or null if Postgres is not configured
 * or the site is not registered.
 */
export async function loadPolicyFromDb(
  domainInput: string,
): Promise<SitePolicy | null> {
  const db = getDb();
  if (!db) return null;

  const domain = normalizeDomain(domainInput);
  const siteRows = await db
    .select()
    .from(sites)
    .where(eq(sites.domain, domain))
    .limit(1);
  const site = siteRows[0];
  if (!site) return null;

  const ruleRows = await db
    .select()
    .from(botPolicies)
    .where(eq(botPolicies.siteId, site.id))
    .orderBy(asc(botPolicies.position));

  return {
    domain,
    defaultAction: site.defaultAction,
    defaultPriceUsd: site.defaultPriceMicroUsd / 1_000_000,
    rules: ruleRows.map((r) => ({
      botPattern: r.botPattern,
      pathPattern: r.pathPattern,
      action: r.action,
      priceUsd: r.priceMicroUsd / 1_000_000,
    })),
    updatedAt: site.updatedAt.toISOString(),
  };
}

/**
 * Write-through policy sync: persists to PostgreSQL (source of truth) first when
 * DATABASE_URL is configured, then updates the edge PolicyStore (Redis / In-Memory)
 * that the middleware reads from.
 */
export async function syncPolicyWriteThrough(
  policy: SitePolicy,
): Promise<{ persistedToDb: boolean }> {
  const domain = normalizeDomain(policy.domain);
  const store = getPolicyStore();
  const normalizedPolicy: SitePolicy = {
    ...policy,
    domain,
    updatedAt: new Date().toISOString(),
  };

  const persistedToDb = await persistPolicyToDb(normalizedPolicy);
  await store.setPolicy(domain, normalizedPolicy);
  return { persistedToDb };
}

async function persistPolicyToDb(
  normalizedPolicy: SitePolicy,
): Promise<boolean> {
  const domain = normalizedPolicy.domain;
  const db = getDb();
  if (!db) {
    return false;
  }

  try {
    const existingTenant = await db
      .select()
      .from(tenants)
      .where(eq(tenants.email, "demo@agent-tollbooth.local"))
      .limit(1);

    let tenantId = existingTenant[0]?.id;
    if (!tenantId) {
      const inserted = await db
        .insert(tenants)
        .values({
          email: "demo@agent-tollbooth.local",
          name: "Demo Publisher",
        })
        .returning({ id: tenants.id });
      tenantId = inserted[0]?.id;
    }

    if (!tenantId) {
      return false;
    }

    const existingSite = await db
      .select()
      .from(sites)
      .where(eq(sites.domain, domain))
      .limit(1);

    let siteId = existingSite[0]?.id;
    if (!siteId) {
      const insertedSite = await db
        .insert(sites)
        .values({
          tenantId,
          domain,
          name: domain,
          defaultAction: normalizedPolicy.defaultAction,
          defaultPriceMicroUsd: Math.round(
            normalizedPolicy.defaultPriceUsd * 1_000_000,
          ),
        })
        .returning({ id: sites.id });
      siteId = insertedSite[0]?.id;
    } else {
      await db
        .update(sites)
        .set({
          defaultAction: normalizedPolicy.defaultAction,
          defaultPriceMicroUsd: Math.round(
            normalizedPolicy.defaultPriceUsd * 1_000_000,
          ),
          updatedAt: new Date(),
        })
        .where(eq(sites.id, siteId));
    }

    if (siteId) {
      // Replace the rule set atomically (neon-http batches run in one transaction).
      const deleteRules = db
        .delete(botPolicies)
        .where(eq(botPolicies.siteId, siteId));
      if (normalizedPolicy.rules.length > 0) {
        await db.batch([
          deleteRules,
          db.insert(botPolicies).values(
            normalizedPolicy.rules.map((rule, position) => ({
              siteId,
              position,
              botPattern: rule.botPattern,
              pathPattern: rule.pathPattern,
              action: rule.action,
              priceMicroUsd: Math.round(rule.priceUsd * 1_000_000),
            })),
          ),
        ]);
      } else {
        await deleteRules;
      }
    }

    return true;
  } catch (err) {
    console.warn("[tollbooth] Postgres sync skipped:", err);
    return false;
  }
}
