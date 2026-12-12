import { NextRequest, NextResponse } from "next/server";
import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb, ledgerEntries, sites, tenants } from "@/db";
import { getAuthenticatedTenant } from "@/lib/auth/server";
import { getStripe } from "@/lib/stripe";

export const dynamic = "force-dynamic";

export async function GET() {
  const ctx = await getAuthenticatedTenant();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = getDb();
  if (!db) {
    return NextResponse.json({
      connected: Boolean(ctx.tenant.stripeAccountId),
      stripeAccountId: ctx.tenant.stripeAccountId,
      stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
      earnedUsd: 0,
    });
  }

  const tenantSites = await db
    .select({ id: sites.id })
    .from(sites)
    .where(eq(sites.tenantId, ctx.tenant.id));
  const siteIds = tenantSites.map((s) => s.id);

  let earnedUsd = 0;
  if (siteIds.length > 0) {
    const [earned] = await db
      .select({
        totalMicro: sql<string>`coalesce(sum(${ledgerEntries.amountMicroUsd}), 0)::text`,
      })
      .from(ledgerEntries)
      .where(
        and(
          eq(ledgerEntries.entryType, "PUBLISHER_CREDIT"),
          inArray(ledgerEntries.siteId, siteIds),
        ),
      );
    earnedUsd = Number(earned?.totalMicro ?? "0") / 1_000_000;
  }

  return NextResponse.json({
    connected: Boolean(ctx.tenant.stripeAccountId),
    stripeAccountId: ctx.tenant.stripeAccountId,
    stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
    earnedUsd,
  });
}

export async function POST(request: NextRequest) {
  const ctx = await getAuthenticatedTenant();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = getDb();
  const stripe = getStripe();
  const existingAccountId = ctx.tenant.stripeAccountId;

  if (stripe) {
    const accountId =
      existingAccountId ??
      (
        await stripe.accounts.create({
          type: "express",
          email: ctx.tenant.email,
          capabilities: { transfers: { requested: true } },
        })
      ).id;

    if (db && accountId !== existingAccountId) {
      await db
        .update(tenants)
        .set({ stripeAccountId: accountId })
        .where(eq(tenants.id, ctx.tenant.id));
    }

    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? request.nextUrl.origin;
    const link = await stripe.accountLinks.create({
      account: accountId,
      refresh_url: `${appUrl}/dashboard?connect=refresh`,
      return_url: `${appUrl}/dashboard?connect=complete`,
      type: "account_onboarding",
    });

    return NextResponse.json({
      mode: "stripe",
      connected: true,
      stripeAccountId: accountId,
      onboardingUrl: link.url,
    });
  }

  const devAccountId =
    existingAccountId ?? `acct_dev_${Date.now().toString(36)}`;
  if (db && devAccountId !== existingAccountId) {
    await db
      .update(tenants)
      .set({ stripeAccountId: devAccountId })
      .where(eq(tenants.id, ctx.tenant.id));
  }

  return NextResponse.json({
    mode: "local_dev",
    connected: true,
    stripeAccountId: devAccountId,
  });
}
