import {
  bigint,
  boolean,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const policyActionEnum = pgEnum("policy_action", [
  "ALLOW",
  "SHADOW",
  "BLOCK",
  "CHARGE",
]);

export const botClassificationEnum = pgEnum("bot_classification", [
  "HUMAN",
  "SEO_BOT",
  "AI_BOT",
]);

export const paymentMethodEnum = pgEnum("payment_method", [
  "NONE",
  "X402",
  "PREPAID_FIAT",
]);

export const ledgerEntryTypeEnum = pgEnum("ledger_entry_type", [
  "TOPUP",
  "CRAWL_DEBIT",
  "PUBLISHER_CREDIT",
  "PAYOUT",
]);

export const tenants = pgTable("tenants", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  stripeAccountId: text("stripe_account_id"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const sites = pgTable("sites", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id")
    .notNull()
    .references(() => tenants.id, { onDelete: "cascade" }),
  domain: text("domain").notNull().unique(),
  name: text("name").notNull(),
  gateApiKeyPrefix: text("gate_api_key_prefix"),
  gateApiKeyHash: text("gate_api_key_hash").unique(),
  defaultAction: policyActionEnum("default_action").default("CHARGE").notNull(),
  defaultPriceMicroUsd: integer("default_price_micro_usd")
    .default(5000)
    .notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const botPolicies = pgTable("bot_policies", {
  id: uuid("id").defaultRandom().primaryKey(),
  siteId: uuid("site_id")
    .notNull()
    .references(() => sites.id, { onDelete: "cascade" }),
  botPattern: text("bot_pattern").notNull(),
  position: integer("position").default(0).notNull(),
  pathPattern: text("path_pattern").default("/blog/*").notNull(),
  action: policyActionEnum("action").default("CHARGE").notNull(),
  priceMicroUsd: integer("price_micro_usd").default(5000).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const crawlEvents = pgTable(
  "crawl_events",
  {
    // Matches the CrawlEvent.id emitted at the edge, so stream re-delivery is idempotent.
    id: uuid("id").primaryKey(),
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "set null" }),
    domain: text("domain").notNull(),
    path: text("path").notNull(),
    userAgent: text("user_agent").notNull(),
    botName: text("bot_name").notNull(),
    classification: botClassificationEnum("classification").notNull(),
    actionTaken: policyActionEnum("action_taken").notNull(),
    statusCode: integer("status_code").notNull(),
    priceMicroUsd: integer("price_micro_usd").default(0).notNull(),
    revenueMicroUsd: integer("revenue_micro_usd").default(0).notNull(),
    missedRevenueMicroUsd: integer("missed_revenue_micro_usd")
      .default(0)
      .notNull(),
    paymentMethod: paymentMethodEnum("payment_method").default("NONE").notNull(),
    txHash: text("tx_hash"),
    robotsBypass: boolean("robots_bypass").default(false).notNull(),
    spoofedSeo: boolean("spoofed_seo").default(false).notNull(),
    cacheStatus: text("cache_status"),
    latencyMs: integer("latency_ms").default(0).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("crawl_events_domain_created_at_idx").on(t.domain, t.createdAt),
  ],
);

export const agentWallets = pgTable("agent_wallets", {
  id: uuid("id").defaultRandom().primaryKey(),
  label: text("label").notNull(),
  apiKeyPrefix: text("api_key_prefix").notNull(),
  apiKeyHash: text("api_key_hash").notNull().unique(),
  balanceMicroUsd: bigint("balance_micro_usd", { mode: "number" })
    .default(0)
    .notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const ledgerEntries = pgTable("ledger_entries", {
  id: uuid("id").defaultRandom().primaryKey(),
  siteId: uuid("site_id").references(() => sites.id, { onDelete: "set null" }),
  walletId: uuid("wallet_id").references(() => agentWallets.id, {
    onDelete: "set null",
  }),
  crawlEventId: uuid("crawl_event_id").references(() => crawlEvents.id, {
    onDelete: "set null",
  }),
  entryType: ledgerEntryTypeEnum("entry_type").notNull(),
  amountMicroUsd: bigint("amount_micro_usd", { mode: "number" }).notNull(),
  txHash: text("tx_hash"),
  network: text("network"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});
