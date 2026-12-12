import { DashboardClient } from "@/components/DashboardClient";
import { getOrSeedSitePolicy, getPolicyStore } from "@/lib/tollbooth";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const policy = await getOrSeedSitePolicy("localhost");
  const store = getPolicyStore();
  const events = await store.listCrawlEvents(50);

  const summary = events.reduce(
    (acc, evt) => {
      acc.totalHits += 1;
      if (evt.classification === "AI_BOT") acc.aiBotHits += 1;
      if (evt.classification === "SEO_BOT") acc.seoBypasses += 1;
      if (evt.actionTaken === "BLOCK") acc.blockedHits += 1;
      if (evt.actionTaken === "SHADOW") acc.shadowHits += 1;
      if (evt.statusCode === 200 && evt.actionTaken === "CHARGE") {
        acc.paidConversions += 1;
      }
      if (evt.statusCode === 402) acc.challengesIssued += 1;
      acc.collectedRevenueUsd += evt.revenueUsd;
      acc.missedRevenueUsd += evt.missedRevenueUsd;
      return acc;
    },
    {
      totalHits: 0,
      aiBotHits: 0,
      seoBypasses: 0,
      blockedHits: 0,
      shadowHits: 0,
      challengesIssued: 0,
      paidConversions: 0,
      collectedRevenueUsd: 0,
      missedRevenueUsd: 0,
    },
  );

  return (
    <DashboardClient
      initialPolicy={policy}
      initialStoreMode={store.mode}
      databaseConnected={Boolean(process.env.DATABASE_URL)}
      initialEvents={events}
      initialSummary={summary}
    />
  );
}
