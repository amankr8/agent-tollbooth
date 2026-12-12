import { Redis } from "@upstash/redis";
import type { CrawlEvent } from "@agent-tollbooth/edge-sdk";
import { desc, eq, inArray, sql } from "drizzle-orm";
import { agentWallets, crawlEvents, getDb, ledgerEntries, sites } from "@/db";
import { getPolicyStore } from "@/lib/tollbooth";

const STREAM_KEY = "crawl:events";
const CONSUMER_GROUP = "pg-sink";
const CONSUMER_NAME = "web";
const BATCH_SIZE = 200;
const MAX_BATCHES_PER_DRAIN = 10;

export interface EventsSummary {
  totalHits: number;
  aiBotHits: number;
  seoBypasses: number;
  blockedHits: number;
  shadowHits: number;
  robotsBypasses: number;
  spoofedSeoHits: number;
  challengesIssued: number;
  paidConversions: number;
  collectedRevenueUsd: number;
  missedRevenueUsd: number;
}

export interface LedgerEntryView {
  id: string;
  entryType: "TOPUP" | "CRAWL_DEBIT" | "PUBLISHER_CREDIT" | "PAYOUT";
  amountUsd: number;
  txHash: string | null;
  network: string | null;
  createdAt: string;
}

export interface TelemetrySnapshot {
  source: "postgres" | "store";
  storeMode: string;
  summary: EventsSummary;
  events: CrawlEvent[];
  ledger: LedgerEntryView[];
  drained?: number;
}

let redisClient: Redis | null | undefined;
function getRedis(): Redis | null {
  if (redisClient === undefined) {
    const url = process.env.UPSTASH_REDIS_REST_URL;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN;
    redisClient = url && token ? new Redis({ url, token }) : null;
  }
  return redisClient;
}

const micro = (usd: number) => Math.round(usd * 1_000_000);

function parseStreamPayload(fields: unknown): CrawlEvent | null {
  // XREADGROUP returns a flat [field, value, field, value] array.
  if (!Array.isArray(fields)) return null;
  for (let i = 0; i < fields.length - 1; i += 2) {
    if (fields[i] !== "payload") continue;
    const raw = fields[i + 1];
    try {
      return (typeof raw === "string" ? JSON.parse(raw) : raw) as CrawlEvent;
    } catch {
      return null;
    }
  }
  return null;
}

async function ensureConsumerGroup(redis: Redis) {
  try {
    // Start from the beginning so events emitted before the first drain are not lost.
    await redis.xgroup(STREAM_KEY, {
      type: "CREATE",
      group: CONSUMER_GROUP,
      id: "0",
      options: { MKSTREAM: true },
    });
  } catch (err) {
    if (!(err instanceof Error && err.message.includes("BUSYGROUP"))) {
      throw err;
    }
  }
}

/**
 * Drains crawl telemetry from the Redis Stream into Postgres using a consumer group.
 * Entries are only XACKed after a successful insert, and inserts are idempotent on the
 * edge-generated event id, so a crash between insert and ack cannot double-count.
 * Returns the number of stream entries processed.
 */
export async function drainCrawlEventsToPostgres(): Promise<number> {
  const db = getDb();
  const redis = getRedis();
  if (!db || !redis) return 0;

  await ensureConsumerGroup(redis);

  const siteIdCache = new Map<string, string | null>();
  async function siteIdFor(domain: string): Promise<string | null> {
    if (!siteIdCache.has(domain)) {
      const rows = await db!
        .select({ id: sites.id })
        .from(sites)
        .where(eq(sites.domain, domain))
        .limit(1);
      siteIdCache.set(domain, rows[0]?.id ?? null);
    }
    return siteIdCache.get(domain) ?? null;
  }

  let processed = 0;
  // First retry anything delivered but never acked (id "0"), then read new entries (">").
  for (const startId of ["0", ">"] as const) {
    for (let batch = 0; batch < MAX_BATCHES_PER_DRAIN; batch++) {
      const result = (await redis.xreadgroup(
        CONSUMER_GROUP,
        CONSUMER_NAME,
        STREAM_KEY,
        startId,
        { count: BATCH_SIZE },
      )) as Array<[string, Array<[string, unknown]>]> | null;

      const entries = result?.[0]?.[1] ?? [];
      if (entries.length === 0) break;

      const ids: string[] = [];
      const rows: (typeof crawlEvents.$inferInsert)[] = [];
      const networkByEventId = new Map<string, string>();
      const walletHashByEventId = new Map<string, string>();
      for (const [streamId, fields] of entries) {
        ids.push(streamId);
        const evt = parseStreamPayload(fields);
        if (!evt?.id) continue; // malformed entry: ack it so it doesn't block the group
        if (evt.network) {
          networkByEventId.set(evt.id, evt.network);
        }
        if (evt.walletKeyHash) {
          walletHashByEventId.set(evt.id, evt.walletKeyHash);
        }
        rows.push({
          id: evt.id,
          siteId: await siteIdFor(evt.domain),
          domain: evt.domain,
          path: evt.path,
          userAgent: evt.userAgent,
          botName: evt.botName,
          classification: evt.classification,
          actionTaken: evt.actionTaken,
          statusCode: evt.statusCode,
          priceMicroUsd: micro(evt.priceUsd),
          revenueMicroUsd: micro(evt.revenueUsd),
          missedRevenueMicroUsd: micro(evt.missedRevenueUsd),
          paymentMethod: evt.paymentMethod,
          txHash: evt.txHash ?? null,
          robotsBypass: Boolean(evt.robotsBypass),
          spoofedSeo: Boolean(evt.spoofedSeo),
          cacheStatus: evt.cacheStatus ?? null,
          latencyMs: evt.latencyMs,
          createdAt: new Date(evt.timestamp),
        });
      }

      if (rows.length > 0) {
        const inserted = await db
          .insert(crawlEvents)
          .values(rows)
          .onConflictDoNothing()
          .returning({ id: crawlEvents.id });

        const insertedIds = new Set(inserted.map((r) => r.id));
        const ledgerRows: (typeof ledgerEntries.$inferInsert)[] = [];

        for (const r of rows) {
          if (!insertedIds.has(r.id) || (r.revenueMicroUsd ?? 0) <= 0) continue;

          if (r.paymentMethod === "X402") {
            ledgerRows.push({
              siteId: r.siteId ?? null,
              crawlEventId: r.id,
              entryType: "PUBLISHER_CREDIT",
              amountMicroUsd: r.revenueMicroUsd ?? 0,
              txHash: r.txHash ?? null,
              network: networkByEventId.get(r.id) ?? "eip155:84532",
              createdAt: r.createdAt,
            });
          } else if (r.paymentMethod === "PREPAID_FIAT") {
            const keyHash = walletHashByEventId.get(r.id);
            let walletId: string | null = null;
            if (keyHash) {
              const [updatedWallet] = await db
                .update(agentWallets)
                .set({
                  balanceMicroUsd: sql`greatest(0, ${agentWallets.balanceMicroUsd} - ${r.revenueMicroUsd ?? 0})`,
                  updatedAt: new Date(),
                })
                .where(eq(agentWallets.apiKeyHash, keyHash))
                .returning({ id: agentWallets.id });
              walletId = updatedWallet?.id ?? null;
            }
            ledgerRows.push(
              {
                siteId: r.siteId ?? null,
                walletId,
                crawlEventId: r.id,
                entryType: "CRAWL_DEBIT",
                amountMicroUsd: -(r.revenueMicroUsd ?? 0),
                network: "stripe:prepaid",
                createdAt: r.createdAt,
              },
              {
                siteId: r.siteId ?? null,
                walletId,
                crawlEventId: r.id,
                entryType: "PUBLISHER_CREDIT",
                amountMicroUsd: r.revenueMicroUsd ?? 0,
                network: "stripe:prepaid",
                createdAt: r.createdAt,
              },
            );
          }
        }

        if (ledgerRows.length > 0) {
          await db.insert(ledgerEntries).values(ledgerRows);
        }
      }
      await redis.xack(STREAM_KEY, CONSUMER_GROUP, ids);
      processed += entries.length;

      if (entries.length < BATCH_SIZE) break;
    }
  }

  return processed;
}

const emptySummary = (): EventsSummary => ({
  totalHits: 0,
  aiBotHits: 0,
  seoBypasses: 0,
  blockedHits: 0,
  shadowHits: 0,
  robotsBypasses: 0,
  spoofedSeoHits: 0,
  challengesIssued: 0,
  paidConversions: 0,
  collectedRevenueUsd: 0,
  missedRevenueUsd: 0,
});

function summarizeInMemory(events: CrawlEvent[]): EventsSummary {
  const acc = emptySummary();
  for (const evt of events) {
    acc.totalHits += 1;
    if (evt.classification === "AI_BOT") acc.aiBotHits += 1;
    if (evt.classification === "SEO_BOT") acc.seoBypasses += 1;
    if (evt.actionTaken === "BLOCK") acc.blockedHits += 1;
    if (evt.actionTaken === "SHADOW") acc.shadowHits += 1;
    if (evt.robotsBypass) acc.robotsBypasses += 1;
    if (evt.spoofedSeo) acc.spoofedSeoHits += 1;
    if (evt.statusCode === 200 && evt.actionTaken === "CHARGE") acc.paidConversions += 1;
    if (evt.statusCode === 402) acc.challengesIssued += 1;
    acc.collectedRevenueUsd += evt.revenueUsd;
    acc.missedRevenueUsd += evt.missedRevenueUsd;
  }
  acc.collectedRevenueUsd = Number(acc.collectedRevenueUsd.toFixed(6));
  acc.missedRevenueUsd = Number(acc.missedRevenueUsd.toFixed(6));
  return acc;
}

export interface TelemetryScope {
  domains?: string[];
  siteIds?: string[];
}

/**
 * Returns dashboard telemetry. With Postgres configured, drains the Redis stream first
 * and reports all-time aggregates from Postgres scoped to the tenant's sites;
 * otherwise summarizes recent events held in the edge store.
 */
export async function getTelemetrySnapshot(
  limit = 50,
  scope?: TelemetryScope,
): Promise<TelemetrySnapshot> {
  const store = getPolicyStore();
  const db = getDb();

  if (!db) {
    const events = await store.listCrawlEvents(limit);
    return {
      source: "store",
      storeMode: store.mode,
      summary: summarizeInMemory(events),
      events,
      ledger: [],
    };
  }

  let drained = 0;
  try {
    drained = await drainCrawlEventsToPostgres();
  } catch (err) {
    console.warn("[tollbooth] telemetry drain failed:", err);
  }

  // If tenant scope is provided and empty, return empty telemetry immediately
  if (scope?.domains && scope.domains.length === 0) {
    return {
      source: "postgres",
      storeMode: store.mode,
      summary: emptySummary(),
      events: [],
      ledger: [],
      drained,
    };
  }

  const domainWhere =
    scope?.domains && scope.domains.length > 0
      ? inArray(crawlEvents.domain, scope.domains)
      : undefined;

  const [agg] = await db
    .select({
      totalHits: sql<number>`count(*)::int`,
      aiBotHits: sql<number>`count(*) filter (where ${crawlEvents.classification} = 'AI_BOT')::int`,
      seoBypasses: sql<number>`count(*) filter (where ${crawlEvents.classification} = 'SEO_BOT')::int`,
      blockedHits: sql<number>`count(*) filter (where ${crawlEvents.actionTaken} = 'BLOCK')::int`,
      shadowHits: sql<number>`count(*) filter (where ${crawlEvents.actionTaken} = 'SHADOW')::int`,
      robotsBypasses: sql<number>`count(*) filter (where ${crawlEvents.robotsBypass} = true)::int`,
      spoofedSeoHits: sql<number>`count(*) filter (where ${crawlEvents.spoofedSeo} = true)::int`,
      challengesIssued: sql<number>`count(*) filter (where ${crawlEvents.statusCode} = 402)::int`,
      paidConversions: sql<number>`count(*) filter (where ${crawlEvents.statusCode} = 200 and ${crawlEvents.actionTaken} = 'CHARGE')::int`,
      revenueMicro: sql<string>`coalesce(sum(${crawlEvents.revenueMicroUsd}), 0)::text`,
      missedMicro: sql<string>`coalesce(sum(${crawlEvents.missedRevenueMicroUsd}), 0)::text`,
    })
    .from(crawlEvents)
    .where(domainWhere);

  const recent = await db
    .select()
    .from(crawlEvents)
    .where(domainWhere)
    .orderBy(desc(crawlEvents.createdAt))
    .limit(limit);

  const ledgerWhere =
    scope?.siteIds && scope.siteIds.length > 0
      ? inArray(ledgerEntries.siteId, scope.siteIds)
      : undefined;

  const recentLedger =
    scope?.siteIds && scope.siteIds.length === 0
      ? []
      : await db
          .select()
          .from(ledgerEntries)
          .where(ledgerWhere)
          .orderBy(desc(ledgerEntries.createdAt))
          .limit(25);

  const events: CrawlEvent[] = recent.map((r) => ({
    id: r.id,
    timestamp: r.createdAt.toISOString(),
    domain: r.domain,
    path: r.path,
    userAgent: r.userAgent,
    botName: r.botName,
    classification: r.classification,
    actionTaken: r.actionTaken,
    statusCode: r.statusCode,
    priceUsd: r.priceMicroUsd / 1_000_000,
    revenueUsd: r.revenueMicroUsd / 1_000_000,
    missedRevenueUsd: r.missedRevenueMicroUsd / 1_000_000,
    paymentMethod: r.paymentMethod,
    txHash: r.txHash ?? undefined,
    robotsBypass: r.robotsBypass,
    spoofedSeo: r.spoofedSeo,
    cacheStatus: (r.cacheStatus as CrawlEvent["cacheStatus"]) ?? undefined,
    latencyMs: r.latencyMs,
  }));

  const ledger: LedgerEntryView[] = recentLedger.map((row) => ({
    id: row.id,
    entryType: row.entryType,
    amountUsd: row.amountMicroUsd / 1_000_000,
    txHash: row.txHash,
    network: row.network,
    createdAt: row.createdAt.toISOString(),
  }));

  const summary: EventsSummary = agg
    ? {
        totalHits: agg.totalHits,
        aiBotHits: agg.aiBotHits,
        seoBypasses: agg.seoBypasses,
        blockedHits: agg.blockedHits,
        shadowHits: agg.shadowHits,
        robotsBypasses: agg.robotsBypasses,
        spoofedSeoHits: agg.spoofedSeoHits,
        challengesIssued: agg.challengesIssued,
        paidConversions: agg.paidConversions,
        collectedRevenueUsd: Number(agg.revenueMicro) / 1_000_000,
        missedRevenueUsd: Number(agg.missedMicro) / 1_000_000,
      }
    : emptySummary();

  return {
    source: "postgres",
    storeMode: store.mode,
    summary,
    events,
    ledger,
    drained,
  };
}
