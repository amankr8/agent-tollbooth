# Agent Tollbooth WordPress Plugin

Lightweight WordPress connector that protects posts and pages using your Agent Tollbooth gateway (`POST /api/v1/gate`).

## Installation
1. Copy `agent-tollbooth.php` into `wp-content/plugins/agent-tollbooth/agent-tollbooth.php`.
2. Activate **Agent Tollbooth** in **WordPress Admin → Plugins**.
3. Open **Settings → Agent Tollbooth** and configure:
   - **Gateway Base URL** (e.g. `https://tollbooth.yourdomain.com` or `http://localhost:3000`)
   - **Protected Path Prefix** (e.g. `/blog` or `/` for the whole site)

## How It Works
- Human browsers bypass the plugin immediately (`0ms` overhead).
- Unpaid AI crawlers (`ClaudeBot`, `GPTBot`, `PerplexityBot`, `CCBot`, spoofed `Googlebot`) are short-circuited on `template_redirect` with `HTTP 402 Payment Required` or `403 Forbidden`.
- Paid crawlers presenting `PAYMENT-SIGNATURE` (x402 v2) or `Authorization: Bearer agt_live_...` (Stripe prepaid credits) have the rendered post HTML transformed into Clean Markdown (`Content-Type: text/markdown`) by the gateway.
