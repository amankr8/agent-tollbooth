# Project Blueprint: Agent Tollbooth (AI Crawler Paywall & HTTP 402 SaaS)

## 1. Product Vision & Business Context
- **The Problem:** AI chatbots and search agents scrape websites dozens or hundreds of times per human referral, collapsing publisher ad revenue while offering no native micro-payment mechanism for independent websites.
- **The Market Gap:** Enterprise gateways (TollBit) target major media conglomerates, while Cloudflare Pay Per Crawl requires DNS/CDN lock-in. Independent blogs, niche publishers, and documentation sites ("the long tail") lack a drop-in, stack-agnostic way to detect AI bots, block unauthorized scrapers, and monetize agent traffic.
- **Our Solution:** A drop-in "Stripe + AI Firewall" middleware and SaaS dashboard. Publishers install a lightweight connector (Next.js/Node middleware, Cloudflare Worker, or WordPress plugin) in under 5 minutes.
  - **Humans & SEO Bots (`Googlebot`, `Bingbot`):** Pass through untouched (`200 OK`) with `<5ms` latency overhead.
  - **Shadow Mode (Acquisition Hook):** Logs AI bot hits (`GPTBot`, `ClaudeBot`, `PerplexityBot`, `OAI-SearchBot`) and calculates estimated missed revenue before enforcing payments.
  - **Monetization Mode (`HTTP 402` + Clean Markdown):** Unpaid AI bots receive `HTTP 402 Payment Required` with machine-readable pricing headers. Once paid (via **x402 USDC micropayments** or **prepaid Stripe fiat API credits**), the middleware strips HTML boilerplate/ads and returns token-efficient **Clean Markdown** (`Content-Type: text/markdown`).

---

## 2. Monorepo Structure & Tech Stack
This workspace is a `pnpm` monorepo with three core packages:
- `packages/edge-sdk`: Zero-dependency Web Standard (`Request`/`Response`) TypeScript SDK for bot detection, Upstash Redis policy lookup, HTTP `402` x402 v2 handshakes, and HTML-to-Markdown conversion (`@mozilla/readability` + `turndown`).
- `apps/web`: Next.js (App Router) + Tailwind CSS control plane dashboard, publisher rule toggles, Shadow Mode analytics, API routes, PostgreSQL (Neon/Supabase + Drizzle ORM), Upstash Redis sync, and Stripe prepaid wallet/payout endpoints.
- `packages/test-agent`: Node.js/TypeScript CLI simulating an autonomous AI crawler that hits protected URLs, parses `402 PAYMENT-REQUIRED` headers, signs testnet payments, and verifies clean Markdown delivery.

### Core Tech Stack
- **Runtime / Language:** TypeScript (Strict mode), Node.js, Web Standard Fetch APIs
- **Package Manager:** `pnpm` workspaces
- **Edge State & Queue:** Upstash Redis (sub-5ms policy cache + Redis Streams for non-blocking `waitUntil()` crawl telemetry)
- **Primary Database:** PostgreSQL (Neon or Supabase) with Drizzle ORM
- **Crypto Payment Protocol:** x402 v2 (`PAYMENT-REQUIRED`, `PAYMENT-SIGNATURE`, `PAYMENT-RESPONSE` headers) settled via hosted x402 facilitator on Base Sepolia (`eip155:84532`) USDC testnet
- **Fiat Payment Rail:** Stripe Checkout (agent prepaid API credits `Bearer agt_live_...`) + Stripe Connect Express (publisher payouts)
- **Auth:** Clerk or Auth.js

---

## 3. System Architecture & Request Lifecycle
1. **Incoming Request** hits `packages/edge-sdk` middleware.
2. **Bot Classification (3 Layers):**
   - *Layer 1 (SEO Allowlist):* Verified `Googlebot` / `Bingbot` bypasses tollbooth immediately.
   - *Layer 2 (Cryptographic Identity):* Verify HTTP Message Signatures (`Signature` / `Signature-Input` per IETF Web Bot Auth / RFC 9421).
   - *Layer 3 (IP/ASN & User-Agent):* Match known AI crawlers (`GPTBot`, `ClaudeBot`, `PerplexityBot`, `CCBot`) against official CIDR ranges.
3. **Policy Lookup:** Read domain policy (`ALLOW`, `BLOCK`, `SHADOW`, `CHARGE`) and per-path USD price from Upstash Redis (`site:policy:<domain>`).
4. **Enforcement:**
   - `SHADOW`: Allow request, emit async telemetry event to Redis Stream (`crawl:events`).
   - `BLOCK`: Return `403 Forbidden`.
   - `CHARGE` (Unpaid): Short-circuit before origin and return `HTTP 402 Payment Required` with Base64-encoded `PAYMENT-REQUIRED` header (x402 v2) + `X-Prepaid-Realm` header.
   - `CHARGE` (Paid via `PAYMENT-SIGNATURE` or `Authorization: Bearer agt_live_...`): Verify via x402 facilitator `/verify` & `/settle` (or atomic Redis `DECRBY` for fiat credits), fetch/transform origin HTML into clean cached Markdown, attach `PAYMENT-RESPONSE` receipt, and log async billing ledger event.

---

## 4. 4-Week Execution Roadmap

### Week 1: Control Plane, Database & Edge Policy Sync
- Scaffold `pnpm` monorepo (`apps/web`, `packages/edge-sdk`, `packages/test-agent`).
- Set up Drizzle ORM PostgreSQL schema: `tenants`, `sites`, `bot_policies`, `crawl_events`, `agent_wallets`, `ledger_entries`.
- Build Upstash Redis write-through policy sync (`domain -> JSON rules`).
- Build basic Next.js dashboard for domain registration and per-bot rule toggles (`ALLOW`, `SHADOW`, `BLOCK`, `CHARGE`).

### Week 2: Edge Middleware & Shadow Mode
- Implement `packages/edge-sdk` middleware with bot classification and non-blocking async telemetry ingestion.
- Create demo blog routes (`/blog/test-post`) in `apps/web` protected by the middleware.
- Build Shadow Mode analytics dashboard showing AI bot hit counts, `robots.txt` bypasses, and estimated missed revenue.

### Week 3: HTTP 402 Tollbooth & Markdown Engine
- Implement x402 v2 `402 Payment Required` challenge response and `/verify` + `/settle` facilitator integration.
- Build HTML-to-Markdown transformer (`@mozilla/readability` + `turndown`) with 1-hour Redis Markdown caching (`md:cache:<url_hash>`).
- Complete `packages/test-agent` CLI to verify end-to-end `402 -> 200` payment and Markdown retrieval.

### Week 4: Prepaid Fiat Credits, WordPress Connector & Payouts
- Add Stripe Checkout flow for AI developers to buy prepaid credits (`Bearer agt_live_...`) with atomic Redis balance deduction.
- Create a lightweight WordPress PHP plugin wrapper (`template_redirect` hook) calling our edge verification/Markdown API.
- Add publisher earnings ledger and Stripe Connect Express payout onboarding.

---

## 5. Agent Working Rules & Verification Guardrails
- **Always Plan First:** Generate an Implementation Plan artifact before scaffolding or modifying multiple files.
- **Latency Discipline:** Never perform synchronous PostgreSQL queries inside `packages/edge-sdk`; use Upstash Redis for reads and async streams/queues for telemetry writes.
- **End-to-End Verification:** Every milestone must be verified by running `apps/web` locally and executing `packages/test-agent` against protected endpoints to confirm:
  1. Standard browser User-Agents receive `200 OK` HTML.
  2. `Googlebot` receives `200 OK` HTML.
  3. Unpaid `ClaudeBot` / `GPTBot` receives `402 Payment Required` with valid x402 v2 headers.
  4. Paid `test-agent` retry receives `200 OK` with `Content-Type: text/markdown` and `PAYMENT-RESPONSE` receipt.