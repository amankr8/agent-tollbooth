import { NextRequest, NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
import { agentWallets, getDb, ledgerEntries } from "@/db";
import { getStripe } from "@/lib/stripe";
import { getPolicyStore } from "@/lib/tollbooth";

export async function POST(request: NextRequest) {
  const stripe = getStripe();
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!stripe || !webhookSecret) {
    return NextResponse.json(
      { error: "Stripe webhook is not configured" },
      { status: 503 },
    );
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json(
      { error: "Missing stripe-signature header" },
      { status: 400 },
    );
  }

  const rawBody = await request.text();
  let event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch (err) {
    return NextResponse.json(
      {
        error: `Webhook signature verification failed: ${err instanceof Error ? err.message : "invalid"}`,
      },
      { status: 400 },
    );
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object;
    const apiKeyHash = session.metadata?.apiKeyHash;
    const walletId = session.metadata?.walletId || null;
    const amountMicroUsd = Number(session.metadata?.amountMicroUsd ?? "0");

    if (apiKeyHash && amountMicroUsd > 0) {
      const store = getPolicyStore();
      await store.creditPrepaidWallet(apiKeyHash, amountMicroUsd);

      const db = getDb();
      if (db) {
        await db
          .update(agentWallets)
          .set({
            balanceMicroUsd: sql`${agentWallets.balanceMicroUsd} + ${amountMicroUsd}`,
            updatedAt: new Date(),
          })
          .where(eq(agentWallets.apiKeyHash, apiKeyHash));

        await db.insert(ledgerEntries).values({
          walletId,
          entryType: "TOPUP",
          amountMicroUsd,
          txHash: session.id,
          network: "stripe:checkout",
        });
      }
    }
  }

  return NextResponse.json({ received: true });
}
