import { NextRequest, NextResponse } from "next/server";
import { getPolicyStore } from "@/lib/tollbooth";

export async function GET(request: NextRequest) {
  const limitParam = Number(request.nextUrl.searchParams.get("limit") ?? "50");
  const limit = Number.isFinite(limitParam)
    ? Math.min(Math.max(1, limitParam), 200)
    : 50;

  const store = getPolicyStore();
  const events = await store.listCrawlEvents(limit);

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

  return NextResponse.json({
    storeMode: store.mode,
    summary: {
      ...summary,
      collectedRevenueUsd: Number(summary.collectedRevenueUsd.toFixed(6)),
      missedRevenueUsd: Number(summary.missedRevenueUsd.toFixed(6)),
    },
    events,
  });
}
