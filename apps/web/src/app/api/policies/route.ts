import { NextRequest, NextResponse } from "next/server";
import type { PolicyAction, SitePolicy } from "@agent-tollbooth/edge-sdk";
import {
  getOrSeedSitePolicy,
  getPolicyStore,
  syncPolicyWriteThrough,
} from "@/lib/tollbooth";

const VALID_ACTIONS: PolicyAction[] = ["ALLOW", "SHADOW", "BLOCK", "CHARGE"];

export async function GET(request: NextRequest) {
  const hostFallback =
    request.headers.get("x-forwarded-host") ??
    request.headers.get("host") ??
    "localhost";
  const domain = request.nextUrl.searchParams.get("domain") ?? hostFallback;
  const policy = await getOrSeedSitePolicy(domain);
  const store = getPolicyStore();

  return NextResponse.json({
    policy,
    storeMode: store.mode,
    databaseConnected: Boolean(process.env.DATABASE_URL),
  });
}

export async function PUT(request: NextRequest) {
  try {
    const body = (await request.json()) as Partial<SitePolicy>;
    const domain = body.domain ?? "localhost";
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

    const { persistedToDb } = await syncPolicyWriteThrough(updated);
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
