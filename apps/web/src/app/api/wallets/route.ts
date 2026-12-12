import { NextResponse } from "next/server";
import { desc } from "drizzle-orm";
import { agentWallets, getDb } from "@/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const db = getDb();
  if (!db) {
    return NextResponse.json({
      stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
      wallets: [],
    });
  }

  const rows = await db
    .select({
      id: agentWallets.id,
      label: agentWallets.label,
      apiKeyPrefix: agentWallets.apiKeyPrefix,
      balanceMicroUsd: agentWallets.balanceMicroUsd,
      createdAt: agentWallets.createdAt,
      updatedAt: agentWallets.updatedAt,
    })
    .from(agentWallets)
    .orderBy(desc(agentWallets.createdAt))
    .limit(50);

  return NextResponse.json({
    stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
    wallets: rows.map((w) => ({
      id: w.id,
      label: w.label,
      apiKeyPrefix: w.apiKeyPrefix,
      balanceUsd: Number((w.balanceMicroUsd / 1_000_000).toFixed(6)),
      createdAt: w.createdAt.toISOString(),
      updatedAt: w.updatedAt.toISOString(),
    })),
  });
}
