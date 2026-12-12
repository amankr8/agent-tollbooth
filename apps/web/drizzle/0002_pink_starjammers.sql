ALTER TABLE "sites" ADD COLUMN "gate_api_key_prefix" text;--> statement-breakpoint
ALTER TABLE "sites" ADD COLUMN "gate_api_key_hash" text;--> statement-breakpoint
ALTER TABLE "sites" ADD CONSTRAINT "sites_gate_api_key_hash_unique" UNIQUE("gate_api_key_hash");