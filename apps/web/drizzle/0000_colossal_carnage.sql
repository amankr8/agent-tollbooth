CREATE TYPE "public"."bot_classification" AS ENUM('HUMAN', 'SEO_BOT', 'AI_BOT');--> statement-breakpoint
CREATE TYPE "public"."ledger_entry_type" AS ENUM('TOPUP', 'CRAWL_DEBIT', 'PUBLISHER_CREDIT', 'PAYOUT');--> statement-breakpoint
CREATE TYPE "public"."payment_method" AS ENUM('NONE', 'X402', 'PREPAID_FIAT');--> statement-breakpoint
CREATE TYPE "public"."policy_action" AS ENUM('ALLOW', 'SHADOW', 'BLOCK', 'CHARGE');--> statement-breakpoint
CREATE TABLE "agent_wallets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"label" text NOT NULL,
	"api_key_prefix" text NOT NULL,
	"api_key_hash" text NOT NULL,
	"balance_micro_usd" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_wallets_api_key_hash_unique" UNIQUE("api_key_hash")
);
--> statement-breakpoint
CREATE TABLE "bot_policies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"bot_pattern" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"path_pattern" text DEFAULT '/blog/*' NOT NULL,
	"action" "policy_action" DEFAULT 'CHARGE' NOT NULL,
	"price_micro_usd" integer DEFAULT 5000 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "crawl_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"site_id" uuid,
	"domain" text NOT NULL,
	"path" text NOT NULL,
	"user_agent" text NOT NULL,
	"bot_name" text NOT NULL,
	"classification" "bot_classification" NOT NULL,
	"action_taken" "policy_action" NOT NULL,
	"status_code" integer NOT NULL,
	"price_micro_usd" integer DEFAULT 0 NOT NULL,
	"revenue_micro_usd" integer DEFAULT 0 NOT NULL,
	"missed_revenue_micro_usd" integer DEFAULT 0 NOT NULL,
	"payment_method" "payment_method" DEFAULT 'NONE' NOT NULL,
	"tx_hash" text,
	"cache_status" text,
	"latency_ms" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ledger_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid,
	"wallet_id" uuid,
	"crawl_event_id" uuid,
	"entry_type" "ledger_entry_type" NOT NULL,
	"amount_micro_usd" bigint NOT NULL,
	"tx_hash" text,
	"network" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"domain" text NOT NULL,
	"name" text NOT NULL,
	"default_action" "policy_action" DEFAULT 'CHARGE' NOT NULL,
	"default_price_micro_usd" integer DEFAULT 5000 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sites_domain_unique" UNIQUE("domain")
);
--> statement-breakpoint
CREATE TABLE "tenants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"stripe_account_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tenants_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "bot_policies" ADD CONSTRAINT "bot_policies_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crawl_events" ADD CONSTRAINT "crawl_events_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_wallet_id_agent_wallets_id_fk" FOREIGN KEY ("wallet_id") REFERENCES "public"."agent_wallets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_crawl_event_id_crawl_events_id_fk" FOREIGN KEY ("crawl_event_id") REFERENCES "public"."crawl_events"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sites" ADD CONSTRAINT "sites_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "crawl_events_domain_created_at_idx" ON "crawl_events" USING btree ("domain","created_at");