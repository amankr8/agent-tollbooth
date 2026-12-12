import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedTenant } from "@/lib/auth/server";
import { getTelemetrySnapshot } from "@/lib/telemetry";
import { listTenantSites } from "@/lib/tollbooth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const ctx = await getAuthenticatedTenant();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const limitParam = Number(request.nextUrl.searchParams.get("limit") ?? "50");
  const limit = Number.isFinite(limitParam)
    ? Math.min(Math.max(1, limitParam), 200)
    : 50;

  const domainFilter = request.nextUrl.searchParams.get("domain")?.trim() || undefined;
  const tenantSites = await listTenantSites(ctx.tenant.id);
  const allowedDomains = tenantSites.map((s) => s.domain);
  const allowedSiteIds = tenantSites.map((s) => s.id);

  if (domainFilter && !allowedDomains.includes(domainFilter)) {
    return NextResponse.json(
      { error: "Forbidden: domain not owned by your account" },
      { status: 403 },
    );
  }

  return NextResponse.json(
    await getTelemetrySnapshot(limit, {
      domains: domainFilter ? [domainFilter] : allowedDomains,
      siteIds: domainFilter
        ? tenantSites.filter((s) => s.domain === domainFilter).map((s) => s.id)
        : allowedSiteIds,
    }),
  );
}
