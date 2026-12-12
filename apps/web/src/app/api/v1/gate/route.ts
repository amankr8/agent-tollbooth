import { NextRequest, NextResponse } from "next/server";
import { createTollboothHandler } from "@agent-tollbooth/edge-sdk";
import { getPolicyStore, getX402Config } from "@/lib/tollbooth";

interface GateRequestBody {
  url: string;
  domain?: string;
  userAgent?: string;
  clientIp?: string;
  paymentSignature?: string;
  authorization?: string;
  html?: string;
}

/**
 * External connector gateway API (used by the WordPress PHP plugin and non-Next.js hosts).
 * Runs the exact @agent-tollbooth/edge-sdk classification, Redis policy check, payment
 * verification (x402 or prepaid Bearer agt_live_...), and Readability HTML-to-Markdown engine.
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as GateRequestBody;
    if (!body.url) {
      return NextResponse.json({ error: "Missing url" }, { status: 400 });
    }

    const parsedUrl = new URL(body.url);
    const headers = new Headers({
      host: body.domain ?? parsedUrl.host,
      "user-agent": body.userAgent ?? "",
    });
    if (body.clientIp) headers.set("x-forwarded-for", body.clientIp);
    if (body.paymentSignature) {
      headers.set("payment-signature", body.paymentSignature);
    }
    if (body.authorization) {
      headers.set("authorization", body.authorization);
    }

    const syntheticReq = new Request(body.url, { method: "GET", headers });

    const handler = createTollboothHandler({
      policyStore: getPolicyStore(),
      x402: getX402Config(),
      protectedPrefixes: ["/"],
      fallbackToDefaultPolicy: true,
      fetchOrigin: async () =>
        new Response(body.html ?? "", {
          status: 200,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        }),
    });

    const response = await handler(syntheticReq);
    if (!response) {
      return NextResponse.json({
        decision: "PASSTHROUGH",
        statusCode: 200,
        headers: {},
      });
    }

    const responseHeaders: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      responseHeaders[key] = value;
    });
    const text = await response.text();

    return NextResponse.json({
      decision:
        response.status === 402
          ? "PAYMENT_REQUIRED"
          : response.status === 403
            ? "BLOCK"
            : "MARKDOWN_DELIVERED",
      statusCode: response.status,
      headers: responseHeaders,
      body: text,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gate evaluation failed" },
      { status: 400 },
    );
  }
}
