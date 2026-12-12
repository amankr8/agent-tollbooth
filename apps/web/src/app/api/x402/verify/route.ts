import { NextRequest, NextResponse } from "next/server";
import type {
  X402PaymentOption,
  X402PaymentSignaturePayload,
} from "@agent-tollbooth/edge-sdk";

interface VerifyRequestBody {
  x402Version?: number;
  paymentPayload?: X402PaymentSignaturePayload;
  paymentRequirements?: X402PaymentOption;
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as VerifyRequestBody;
    const payload = body.paymentPayload;
    const requirements = body.paymentRequirements;

    if (!payload || !requirements) {
      return NextResponse.json(
        { isValid: false, invalidReason: "Missing paymentPayload or paymentRequirements" },
        { status: 400 },
      );
    }

    const auth = payload.payload?.authorization;
    if (!auth || !payload.payload?.signature) {
      return NextResponse.json(
        { isValid: false, invalidReason: "Missing authorization or signature" },
        { status: 200 },
      );
    }

    const validBefore = Number(auth.validBefore);
    const now = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(validBefore) || validBefore <= now) {
      return NextResponse.json(
        { isValid: false, invalidReason: "Authorization expired" },
        { status: 200 },
      );
    }

    if (
      auth.to.toLowerCase() !== requirements.payTo.toLowerCase() ||
      BigInt(auth.value) < BigInt(requirements.amount)
    ) {
      return NextResponse.json(
        { isValid: false, invalidReason: "Recipient or amount mismatch" },
        { status: 200 },
      );
    }

    return NextResponse.json({
      isValid: true,
      payer: auth.from,
    });
  } catch (err) {
    return NextResponse.json(
      {
        isValid: false,
        invalidReason: err instanceof Error ? err.message : "Invalid request",
      },
      { status: 400 },
    );
  }
}
