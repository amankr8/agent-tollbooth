import { NextRequest, NextResponse } from "next/server";
import type {
  X402PaymentOption,
  X402PaymentSignaturePayload,
} from "@agent-tollbooth/edge-sdk";

interface SettleRequestBody {
  x402Version?: number;
  paymentPayload?: X402PaymentSignaturePayload;
  paymentRequirements?: X402PaymentOption;
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as SettleRequestBody;
    const payload = body.paymentPayload;
    const requirements = body.paymentRequirements;

    if (!payload || !requirements) {
      return NextResponse.json(
        { success: false, errorReason: "Missing paymentPayload or paymentRequirements" },
        { status: 400 },
      );
    }

    const auth = payload.payload.authorization;
    const seed = `${auth.from}:${auth.to}:${auth.value}:${auth.nonce}`;
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(seed),
    );
    const txHash =
      "0x" +
      Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");

    return NextResponse.json({
      success: true,
      transaction: txHash,
      network: requirements.network,
      payer: auth.from,
    });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        errorReason: err instanceof Error ? err.message : "Settlement failed",
      },
      { status: 400 },
    );
  }
}
