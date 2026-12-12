import { redirect } from "next/navigation";
import { DashboardClient } from "@/components/DashboardClient";
import { getAuthenticatedTenant } from "@/lib/auth/server";
import { getTelemetrySnapshot } from "@/lib/telemetry";
import { getOrSeedSitePolicy, listTenantSites } from "@/lib/tollbooth";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const ctx = await getAuthenticatedTenant();
  if (!ctx) {
    redirect("/auth/sign-in");
  }

  const tenantSites = await listTenantSites(ctx.tenant.id);
  const initialSite = tenantSites[0] ?? null;
  const initialPolicy = initialSite
    ? await getOrSeedSitePolicy(initialSite.domain)
    : null;

  const telemetry = await getTelemetrySnapshot(50, {
    domains: tenantSites.map((s) => s.domain),
    siteIds: tenantSites.map((s) => s.id),
  });

  return (
    <DashboardClient
      publisherEmail={ctx.user.email}
      publisherName={ctx.user.name}
      initialSites={tenantSites}
      initialPolicy={initialPolicy}
      initialStoreMode={telemetry.storeMode}
      databaseConnected={Boolean(process.env.DATABASE_URL)}
      initialEvents={telemetry.events}
      initialSummary={telemetry.summary}
      initialLedger={telemetry.ledger}
    />
  );
}
