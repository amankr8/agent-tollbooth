import { NextRequest, NextResponse } from "next/server";
import {
  verifyEip3009Authorization,
  type X402PaymentOption,
  type X402PaymentSignaturePayload,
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
        {
          isValid: false,
          invalidReason: "Missing paymentPayload or paymentRequirements",
        },
        { status: 400 },
      );
    }

    const result = await verifyEip3009Authorization(payload, requirements);
    if (!result.valid) {
      return NextResponse.json(
        { isValid: false, invalidReason: result.reason },
        { status: 200 },
      );
    }

    return NextResponse.json({
      isValid: true,
      payer: result.payer,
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
