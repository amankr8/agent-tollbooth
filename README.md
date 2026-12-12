# Agent Tollbooth

Drop-in AI crawler paywall: detect AI bots, block or log them (Shadow Mode), and charge them via **HTTP 402 + x402 v2** micropayments, returning token-efficient **Clean Markdown** once paid. Humans and SEO bots pass through untouched.

See [PROJECT_PLAN.md](./PROJECT_PLAN.md) for the full product blueprint and roadmap.

> **Status: full-stack prototype (Weeks 1–4 implemented).** Neon Postgres + Upstash Redis persistence, EIP-712 / EIP-3009 `TransferWithAuthorization` signing & verification (`viem`), atomic Redis nonce replay protection, Googlebot/Bingbot IP CIDR anti-spoofing + RFC 9421 Ed25519 verification, Stripe prepaid fiat credits (`Bearer agt_live_...`) with atomic Redis Lua debit, Stripe Connect Express payouts, and a WordPress PHP connector plugin are all implemented. Supply `X402_FACILITATOR_URL` + funded `AGENT_PRIVATE_KEY` for live Base Sepolia settlement and `STRIPE_SECRET_KEY` + `STRIPE_WEBHOOK_SECRET` for live Stripe checkout/payouts.

## Monorepo layout

| Package | Description |
|---|---|
| `packages/edge-sdk` | Web-standard (`Request`/`Response`) SDK: bot classification, policy store (Upstash Redis with in-memory fallback), x402 v2 challenge/verification, HTML → Markdown (Readability + Turndown) |
| `apps/web` | Next.js (App Router) + Tailwind control plane, Drizzle ORM Postgres schema, protected demo post at `/blog/sourdough-guide` |
| `packages/test-agent` | CLI that simulates an AI crawler and verifies the full `402 → 200` x402, prepaid fiat, anti-spoofing, and WordPress gate flows |
| `packages/wordpress-plugin` | Drop-in WordPress PHP plugin (`template_redirect` hook) calling `POST /api/v1/gate` |

## Quick start

```bash
pnpm install
pnpm --filter @agent-tollbooth/edge-sdk build
pnpm --filter web dev

# in another terminal
pnpm --filter @agent-tollbooth/test-agent verify -- --url http://localhost:3000/blog/sourdough-guide
```

No external services are required locally. Optionally copy `.env.example` to `apps/web/.env.local` and set `DATABASE_URL`, `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`, or `X402_FACILITATOR_URL`.

## Request flow

- **Human / Googlebot / Bingbot** → `200` HTML
- **AI bot, policy `SHADOW`** → `200` HTML, logged as missed revenue
- **AI bot, policy `BLOCK`** → `403`
- **AI bot, policy `CHARGE`, unpaid** → `402` with `PAYMENT-REQUIRED` (Base64 x402 v2, `eip155:84532` USDC) and `X-Prepaid-Realm`
- **AI bot, policy `CHARGE`, with `PAYMENT-SIGNATURE`** → `200 text/markdown` with `PAYMENT-RESPONSE` receipt (cached for 1 hour)
