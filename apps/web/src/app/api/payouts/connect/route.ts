import { NextRequest, NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
import { getDb, ledgerEntries, tenants } from "@/db";
import { getStripe } from "@/lib/stripe";

export const dynamic = "force-dynamic";

const DEMO_TENANT_EMAIL = "demo@agent-tollbooth.local";

export async function GET() {
  const db = getDb();
  if (!db) {
    return NextResponse.json({
      connected: false,
      stripeAccountId: null,
      stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
      earnedUsd: 0,
    });
  }

  const [tenant] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.email, DEMO_TENANT_EMAIL))
    .limit(1);

  const [earned] = await db
    .select({
      totalMicro: sql<string>`coalesce(sum(${ledgerEntries.amountMicroUsd}), 0)::text`,
    })
    .from(ledgerEntries)
    .where(eq(ledgerEntries.entryType, "PUBLISHER_CREDIT"));

  return NextResponse.json({
    connected: Boolean(tenant?.stripeAccountId),
    stripeAccountId: tenant?.stripeAccountId ?? null,
    stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
    earnedUsd: Number(earned?.totalMicro ?? "0") / 1_000_000,
  });
}

export async function POST(request: NextRequest) {
  const db = getDb();
  const stripe = getStripe();

  let tenantId: string | undefined;
  let existingAccountId: string | null = null;

  if (db) {
    const [existing] = await db
      .select()
      .from(tenants)
      .where(eq(tenants.email, DEMO_TENANT_EMAIL))
      .limit(1);

    if (existing) {
      tenantId = existing.id;
      existingAccountId = existing.stripeAccountId;
    } else {
      const [inserted] = await db
        .insert(tenants)
        .values({ email: DEMO_TENANT_EMAIL, name: "Demo Publisher" })
        .returning({ id: tenants.id });
      tenantId = inserted?.id;
    }
  }

  if (stripe) {
    const accountId =
      existingAccountId ??
      (
        await stripe.accounts.create({
          type: "express",
          email: DEMO_TENANT_EMAIL,
          capabilities: { transfers: { requested: true } },
        })
      ).id;

    if (db && tenantId && accountId !== existingAccountId) {
      await db
        .update(tenants)
        .set({ stripeAccountId: accountId })
        .where(eq(tenants.id, tenantId));
    }

    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? request.nextUrl.origin;
    const link = await stripe.accountLinks.create({
      account: accountId,
      refresh_url: `${appUrl}/?connect=refresh`,
      return_url: `${appUrl}/?connect=complete`,
      type: "account_onboarding",
    });

    return NextResponse.json({
      mode: "stripe",
      connected: true,
      stripeAccountId: accountId,
      onboardingUrl: link.url,
    });
  }

  // Local dev fallback: simulate Connect Express onboarding
  const devAccountId =
    existingAccountId ?? `acct_dev_${Date.now().toString(36)}`;
  if (db && tenantId && devAccountId !== existingAccountId) {
    await db
      .update(tenants)
      .set({ stripeAccountId: devAccountId })
      .where(eq(tenants.id, tenantId));
  }

  return NextResponse.json({
    mode: "local_dev",
    connected: true,
    stripeAccountId: devAccountId,
  });
}
