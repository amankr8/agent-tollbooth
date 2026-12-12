import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { hashApiKey } from "@agent-tollbooth/edge-sdk";
import { agentWallets, getDb, ledgerEntries } from "@/db";
import { getStripe } from "@/lib/stripe";
import { getPolicyStore } from "@/lib/tollbooth";

interface CheckoutBody {
  label?: string;
  amountUsd?: number;
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as CheckoutBody;
    const label = (body.label ?? "AI Agent Wallet").trim().slice(0, 80);
    const amountUsd = Number(body.amountUsd ?? 5);

    if (!Number.isFinite(amountUsd) || amountUsd < 0.01 || amountUsd > 1000) {
      return NextResponse.json(
        { error: "amountUsd must be between 0.01 and 1000" },
        { status: 400 },
      );
    }

    const amountMicroUsd = Math.round(amountUsd * 1_000_000);
    const apiKey = `agt_live_${randomBytes(24).toString("hex")}`;
    const apiKeyPrefix = apiKey.slice(0, 17);
    const apiKeyHash = await hashApiKey(apiKey);

    const stripe = getStripe();
    const db = getDb();
    const store = getPolicyStore();

    // Live Stripe Checkout flow
    if (stripe) {
      let walletId: string | null = null;
      if (db) {
        const [inserted] = await db
          .insert(agentWallets)
          .values({
            label,
            apiKeyPrefix,
            apiKeyHash,
            balanceMicroUsd: 0,
          })
          .returning({ id: agentWallets.id });
        walletId = inserted?.id ?? null;
      }

      const appUrl =
        process.env.NEXT_PUBLIC_APP_URL ?? request.nextUrl.origin;
      const unitAmountCents = Math.max(50, Math.round(amountUsd * 100));

      const session = await stripe.checkout.sessions.create({
        mode: "payment",
        line_items: [
          {
            price_data: {
              currency: "usd",
              product_data: {
                name: `Agent Tollbooth Prepaid Credits (${label})`,
                description: `Prepaid crawl balance for API key ${apiKeyPrefix}…`,
              },
              unit_amount: unitAmountCents,
            },
            quantity: 1,
          },
        ],
        metadata: {
          walletId: walletId ?? "",
          apiKeyHash,
          amountMicroUsd: String(amountMicroUsd),
        },
        success_url: `${appUrl}/dashboard?topup=success`,
        cancel_url: `${appUrl}/dashboard?topup=cancelled`,
      });

      return NextResponse.json({
        mode: "stripe",
        walletId,
        label,
        apiKey,
        apiKeyPrefix,
        balanceUsd: 0,
        checkoutUrl: session.url,
      });
    }

    // Local dev fallback: immediately credit Postgres + Upstash Redis
    let walletId: string | null = null;
    if (db) {
      const [inserted] = await db
        .insert(agentWallets)
        .values({
          label,
          apiKeyPrefix,
          apiKeyHash,
          balanceMicroUsd: amountMicroUsd,
        })
        .returning({ id: agentWallets.id });
      walletId = inserted?.id ?? null;

      if (walletId) {
        await db.insert(ledgerEntries).values({
          walletId,
          entryType: "TOPUP",
          amountMicroUsd,
          network: "stripe:local_dev",
        });
      }
    }

    await store.setWalletBalance(apiKeyHash, amountMicroUsd);

    return NextResponse.json({
      mode: "local_dev",
      walletId,
      label,
      apiKey,
      apiKeyPrefix,
      balanceUsd: Number((amountMicroUsd / 1_000_000).toFixed(6)),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create wallet" },
      { status: 500 },
    );
  }
}
