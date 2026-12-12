ALTER TABLE "crawl_events" ADD COLUMN "robots_bypass" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "crawl_events" ADD COLUMN "spoofed_seo" boolean DEFAULT false NOT NULL;