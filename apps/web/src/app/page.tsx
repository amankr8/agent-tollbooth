import Link from "next/link";
import { getAuthenticatedTenant } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

export default async function LandingPage() {
  const ctx = await getAuthenticatedTenant();

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Navigation */}
      <header className="border-b border-slate-800/80 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="text-lg font-bold tracking-tight text-white">
              Agent Tollbooth
            </span>
            <span className="rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-medium text-indigo-300">
              HTTP 402 + x402 v2
            </span>
          </div>
          <nav className="hidden items-center gap-6 text-sm text-slate-400 md:flex">
            <a href="#how-it-works" className="hover:text-white">
              How It Works
            </a>
            <a href="#connectors" className="hover:text-white">
              Connectors
            </a>
            <Link href="/blog/sourdough-guide" className="hover:text-white">
              Live Demo Post
            </Link>
          </nav>
          <div className="flex items-center gap-3">
            {ctx ? (
              <Link
                href="/dashboard"
                className="rounded-lg bg-indigo-500 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-400"
              >
                Open Dashboard →
              </Link>
            ) : (
              <>
                <Link
                  href="/auth/sign-in"
                  className="rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-900"
                >
                  Sign In
                </Link>
                <Link
                  href="/auth/sign-up"
                  className="rounded-lg bg-indigo-500 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-400"
                >
                  Start Free →
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="mx-auto max-w-6xl px-6 pb-16 pt-20">
        <div className="grid items-center gap-12 lg:grid-cols-2">
          <div className="space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
              Stack-agnostic AI crawler paywall · No Cloudflare lock-in
            </div>
            <h1 className="text-4xl font-extrabold tracking-tight text-white sm:text-5xl">
              Turn AI Scrapers Into Revenue with{" "}
              <span className="text-indigo-400">HTTP 402</span> &amp; Clean
              Markdown.
            </h1>
            <p className="text-base leading-7 text-slate-400">
              Drop in a 5-minute connector for Next.js, WordPress, or Cloudflare
              Workers. Humans and verified{" "}
              <code className="text-slate-200">Googlebot</code> pass through
              untouched. AI crawlers (<code className="text-slate-200">ClaudeBot</code>,{" "}
              <code className="text-slate-200">GPTBot</code>,{" "}
              <code className="text-slate-200">PerplexityBot</code>) either log
              missed revenue in Shadow Mode or pay per crawl via{" "}
              <strong className="text-slate-200">x402 USDC</strong> or{" "}
              <strong className="text-slate-200">Stripe prepaid credits</strong>{" "}
              for token-efficient Markdown.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link
                href={ctx ? "/dashboard" : "/auth/sign-up"}
                className="rounded-xl bg-indigo-500 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:bg-indigo-400"
              >
                {ctx ? "Go to Publisher Dashboard →" : "Start Free in Shadow Mode →"}
              </Link>
              <Link
                href="/blog/sourdough-guide"
                className="rounded-xl border border-slate-700 bg-slate-900 px-5 py-3 text-sm font-medium text-slate-200 transition hover:bg-slate-800"
              >
                View Protected Demo Post
              </Link>
            </div>

            <div className="grid grid-cols-3 gap-4 border-t border-slate-800 pt-6 text-xs">
              <div>
                <p className="font-mono text-lg font-bold text-white">60–80%</p>
                <p className="text-slate-400">LLM tokens saved vs raw HTML</p>
              </div>
              <div>
                <p className="font-mono text-lg font-bold text-emerald-400">
                  CIDR + RFC 9421
                </p>
                <p className="text-slate-400">Anti-spoofing bot verification</p>
              </div>
              <div>
                <p className="font-mono text-lg font-bold text-indigo-300">
                  x402 + Stripe
                </p>
                <p className="text-slate-400">Dual crypto &amp; fiat rails</p>
              </div>
            </div>
          </div>

          {/* Live Protocol Card */}
          <div className="min-w-0 overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3 text-xs">
              <span className="font-mono text-slate-400">
                GET /blog/sourdough-guide
              </span>
              <span className="rounded bg-amber-500/15 px-2 py-0.5 font-mono text-amber-300">
                User-Agent: ClaudeBot/1.0
              </span>
            </div>

            <div className="mt-4 space-y-4 font-mono text-xs">
              <div className="overflow-hidden rounded-lg border border-amber-500/30 bg-slate-950 p-3.5">
                <p className="font-semibold text-amber-300">
                  ← HTTP/1.1 402 Payment Required
                </p>
                <p className="mt-1 break-all text-slate-400">
                  PAYMENT-REQUIRED: eyJ4NDAyVmVyc2lvbiI6MiwiYWNjZXB0cyI6W3sibmV0d29yayI6ImVpcDE1NTo4NDUzMiIsImFtb3VudCI6IjUwMDAifV19
                </p>
                <p className="mt-1 break-words text-slate-400">
                  X-Prepaid-Realm: Bearer realm=&quot;agent-tollbooth&quot;
                </p>
              </div>

              <div className="overflow-hidden rounded-lg border border-indigo-500/30 bg-slate-950 p-3.5">
                <p className="font-semibold text-indigo-300">
                  → Retry with EIP-712 Signature or Prepaid Key
                </p>
                <p className="mt-1 break-all text-slate-400">
                  PAYMENT-SIGNATURE: eyJ4NDAyVmVyc2lvbiI6MiwicGF5bG9hZCI6eyJzaWduYXR1cmUiOiIweC4uLiJ9fQ==
                </p>
                <p className="mt-1 break-words text-slate-500">
                  // or Authorization: Bearer agt_live_...
                </p>
              </div>

              <div className="overflow-hidden rounded-lg border border-emerald-500/30 bg-slate-950 p-3.5">
                <p className="font-semibold text-emerald-400">
                  ← HTTP/1.1 200 OK · Content-Type: text/markdown
                </p>
                <p className="mt-1 break-words text-slate-400">
                  X-Tollbooth-Cache: HIT · PAYMENT-RESPONSE: settled
                </p>
                <pre className="mt-2 whitespace-pre-wrap break-words text-slate-200">
                  {`# The Science of High-Hydration Sourdough
> By Elena Vance

Achieving a custard-like, translucent crumb in 82% hydration sourdough depends on enzymatic hydration...`}
                </pre>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section
        id="how-it-works"
        className="border-t border-slate-800/80 bg-slate-900/30 py-16"
      >
        <div className="mx-auto max-w-6xl px-6">
          <h2 className="text-2xl font-bold text-white">
            From Zero to Monetized in 5 Minutes
          </h2>
          <div className="mt-8 grid gap-6 md:grid-cols-3">
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-6">
              <p className="font-mono text-xs font-semibold text-indigo-400">
                STEP 01
              </p>
              <h3 className="mt-2 text-lg font-semibold text-white">
                Install in Shadow Mode
              </h3>
              <p className="mt-2 text-sm text-slate-400">
                Register your domain, grab your scoped{" "}
                <code className="text-slate-200">tb_site_...</code> key, and
                drop in our Next.js middleware, WordPress plugin, or Cloudflare
                Worker.
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-6">
              <p className="font-mono text-xs font-semibold text-amber-400">
                STEP 02
              </p>
              <h3 className="mt-2 text-lg font-semibold text-white">
                Quantify Missed Revenue
              </h3>
              <p className="mt-2 text-sm text-slate-400">
                Watch live AI crawler hits, <code className="text-slate-200">robots.txt</code>{" "}
                bypasses, and spoofed Googlebot scrapers without breaking a
                single human visit.
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-6">
              <p className="font-mono text-xs font-semibold text-emerald-400">
                STEP 03
              </p>
              <h3 className="mt-2 text-lg font-semibold text-white">
                Flip to HTTP 402 &amp; Get Paid
              </h3>
              <p className="mt-2 text-sm text-slate-400">
                Toggle bots to <code className="text-slate-200">CHARGE</code>.
                We verify EIP-712 x402 payments or atomic Stripe prepaid
                balances, strip HTML boilerplate into cached Markdown, and
                credit your ledger.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Connectors */}
      <section id="connectors" className="border-t border-slate-800/80 py-16">
        <div className="mx-auto max-w-6xl px-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <h2 className="text-2xl font-bold text-white">
                Drop-In Connectors for Any Stack
              </h2>
              <p className="mt-1 text-sm text-slate-400">
                Zero DNS migration required. Keep your existing CDN and host.
              </p>
            </div>
            <a
              href="/api/connectors/wordpress-zip"
              className="inline-flex items-center rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-emerald-300 transition hover:bg-slate-800"
            >
              Download WordPress Plugin (.zip) ↓
            </a>
          </div>

          <div className="mt-8 grid gap-6 md:grid-cols-3">
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
              <h3 className="font-semibold text-white">Next.js Middleware</h3>
              <p className="mt-2 text-xs leading-5 text-slate-400">
                Web-standard <code className="text-slate-200">@agent-tollbooth/edge-sdk</code>{" "}
                plugs directly into <code className="text-slate-200">src/middleware.ts</code>{" "}
                with Upstash Redis policy caching and 1-hour Markdown caching.
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
              <h3 className="font-semibold text-white">WordPress Plugin</h3>
              <p className="mt-2 text-xs leading-5 text-slate-400">
                Upload <code className="text-slate-200">agent-tollbooth-wordpress.zip</code>{" "}
                in WP Admin. Uses <code className="text-slate-200">template_redirect</code>{" "}
                with 0ms overhead for human readers.
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
              <h3 className="font-semibold text-white">
                Cloudflare Worker / HTTP API
              </h3>
              <p className="mt-2 text-xs leading-5 text-slate-400">
                Call <code className="text-slate-200">POST /api/v1/gate</code>{" "}
                from any reverse proxy, Fastly, or Cloudflare Worker using your
                scoped <code className="text-slate-200">X-Tollbooth-Site-Key</code>.
              </p>
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-slate-800/80 py-8 text-center text-xs text-slate-500">
        Agent Tollbooth · Built with Next.js, Neon Postgres, Neon Auth, Upstash
        Redis, x402 v2 &amp; Stripe
      </footer>
    </div>
  );
}
