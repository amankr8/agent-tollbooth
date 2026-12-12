import { NextRequest, NextResponse } from "next/server";
import {
  normalizeDomain,
  type PolicyAction,
  type SitePolicy,
} from "@agent-tollbooth/edge-sdk";
import { eq } from "drizzle-orm";
import { getDb, sites } from "@/db";
import { getAuthenticatedTenant } from "@/lib/auth/server";
import {
  getOrSeedSitePolicy,
  getPolicyStore,
  syncPolicyWriteThrough,
} from "@/lib/tollbooth";

const VALID_ACTIONS: PolicyAction[] = ["ALLOW", "SHADOW", "BLOCK", "CHARGE"];

async function assertDomainAccess(
  domain: string,
  tenantId: string,
): Promise<{ allowed: boolean; status?: number; error?: string }> {
  const db = getDb();
  if (!db) return { allowed: true };

  const normalized = normalizeDomain(domain);
  const [site] = await db
    .select({ id: sites.id, tenantId: sites.tenantId })
    .from(sites)
    .where(eq(sites.domain, normalized))
    .limit(1);

  if (site && site.tenantId !== tenantId) {
    return {
      allowed: false,
      status: 403,
      error: `Domain ${normalized} belongs to another publisher`,
    };
  }
  return { allowed: true };
}

export async function GET(request: NextRequest) {
  const ctx = await getAuthenticatedTenant();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const hostFallback =
    request.headers.get("x-forwarded-host") ??
    request.headers.get("host") ??
    "localhost";
  const domain = normalizeDomain(
    request.nextUrl.searchParams.get("domain") ?? hostFallback,
  );

  const access = await assertDomainAccess(domain, ctx.tenant.id);
  if (!access.allowed) {
    return NextResponse.json(
      { error: access.error },
      { status: access.status ?? 403 },
    );
  }

  const policy = await getOrSeedSitePolicy(domain);
  const store = getPolicyStore();

  return NextResponse.json({
    policy,
    storeMode: store.mode,
    databaseConnected: Boolean(process.env.DATABASE_URL),
  });
}

export async function PUT(request: NextRequest) {
  const ctx = await getAuthenticatedTenant();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await request.json()) as Partial<SitePolicy>;
    const domain = normalizeDomain(body.domain ?? "localhost");

    const access = await assertDomainAccess(domain, ctx.tenant.id);
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.error },
        { status: access.status ?? 403 },
      );
    }

    const current = await getOrSeedSitePolicy(domain);

    const nextDefaultAction =
      body.defaultAction && VALID_ACTIONS.includes(body.defaultAction)
        ? body.defaultAction
        : current.defaultAction;

    const nextDefaultPriceUsd =
      typeof body.defaultPriceUsd === "number" && body.defaultPriceUsd >= 0
        ? body.defaultPriceUsd
        : current.defaultPriceUsd;

    const nextRules = Array.isArray(body.rules)
      ? body.rules.map((r) => ({
          botPattern: String(r.botPattern ?? "*"),
          pathPattern: String(r.pathPattern ?? "/blog/*"),
          action: VALID_ACTIONS.includes(r.action) ? r.action : "CHARGE",
          priceUsd:
            typeof r.priceUsd === "number" && r.priceUsd >= 0 ? r.priceUsd : 0,
        }))
      : current.rules;

    const updated: SitePolicy = {
      domain,
      defaultAction: nextDefaultAction,
      defaultPriceUsd: nextDefaultPriceUsd,
      rules: nextRules,
      updatedAt: new Date().toISOString(),
    };

    const { persistedToDb } = await syncPolicyWriteThrough(updated, {
      tenantId: ctx.tenant.id,
    });
    return NextResponse.json({
      policy: await getOrSeedSitePolicy(domain),
      persistedToDb,
      storeMode: getPolicyStore().mode,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Invalid policy payload",
      },
      { status: 400 },
    );
  }
}
