import { DashboardClient } from "@/components/DashboardClient";
import { getTelemetrySnapshot } from "@/lib/telemetry";
import { getOrSeedSitePolicy } from "@/lib/tollbooth";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const policy = await getOrSeedSitePolicy("localhost");
  const telemetry = await getTelemetrySnapshot(50);

  return (
    <DashboardClient
      initialPolicy={policy}
      initialStoreMode={telemetry.storeMode}
      databaseConnected={Boolean(process.env.DATABASE_URL)}
      initialEvents={telemetry.events}
      initialSummary={telemetry.summary}
      initialLedger={telemetry.ledger}
    />
  );
}
