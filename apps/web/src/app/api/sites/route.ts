import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedTenant } from "@/lib/auth/server";
import { listTenantSites, registerTenantSite } from "@/lib/tollbooth";

export const dynamic = "force-dynamic";

export async function GET() {
  const ctx = await getAuthenticatedTenant();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sites = await listTenantSites(ctx.tenant.id);
  return NextResponse.json({ sites });
}

export async function POST(request: NextRequest) {
  const ctx = await getAuthenticatedTenant();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await request.json()) as { domain?: string; name?: string };
    if (!body.domain) {
      return NextResponse.json({ error: "Missing domain" }, { status: 400 });
    }

    const result = await registerTenantSite({
      tenantId: ctx.tenant.id,
      domain: body.domain,
      name: body.name,
    });

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status },
      );
    }

    return NextResponse.json(
      { site: result.site, gateApiKey: result.gateApiKey },
      { status: 201 },
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to register site" },
      { status: 400 },
    );
  }
}
