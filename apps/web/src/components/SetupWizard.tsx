"use client";

import { useState } from "react";

interface SetupWizardProps {
  domain: string;
  siteKey?: string | null;
}

type ConnectorTab = "nextjs" | "wordpress" | "cloudflare";

export function SetupWizard({ domain, siteKey }: SetupWizardProps) {
  const [tab, setTab] = useState<ConnectorTab>("wordpress");
  const [copied, setCopied] = useState(false);

  const gatewayOrigin =
    typeof window !== "undefined"
      ? window.location.origin
      : "https://agent-tollbooth-delta.vercel.app";

  const activeDomain = domain || "blog.yourdomain.com";
  const keyPlaceholder = siteKey || "tb_site_YOUR_SITE_KEY";

  const nextjsSnippet = `// src/middleware.ts
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { createPolicyStore, createTollboothHandler } from "@agent-tollbooth/edge-sdk";

export const config = { runtime: "nodejs", matcher: ["/blog/:path*"] };

const handleTollbooth = createTollboothHandler({
  policyStore: createPolicyStore(), // reads UPSTASH_REDIS_REST_URL & TOKEN
  protectedPrefixes: ["/blog"],
});

export async function middleware(request: NextRequest, event: NextFetchEvent) {
  const res = await handleTollbooth(request, (p) => event.waitUntil(p));
  return res ?? NextResponse.next();
}`;

  const cloudflareSnippet = `// worker.js — Agent Tollbooth Cloudflare Worker
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== "GET" || !url.pathname.startsWith("/blog")) {
      return fetch(request);
    }

    const ua = request.headers.get("user-agent") || "";
    const hasPayment =
      request.headers.has("payment-signature") ||
      (request.headers.get("authorization") || "").startsWith("Bearer agt_live_");

    const originRes = hasPayment ? await fetch(request) : null;
    const html = originRes ? await originRes.text() : undefined;

    const gateRes = await fetch("${gatewayOrigin}/api/v1/gate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Tollbooth-Site-Key": env.TOLLBOOTH_SITE_KEY || "${keyPlaceholder}",
      },
      body: JSON.stringify({
        url: request.url,
        domain: "${activeDomain}",
        userAgent: ua,
        clientIp: request.headers.get("cf-connecting-ip") || undefined,
        paymentSignature: request.headers.get("payment-signature") || undefined,
        authorization: request.headers.get("authorization") || undefined,
        html,
      }),
    });

    const gate = await gateRes.json();
    if (gate.decision === "PASSTHROUGH") {
      return originRes ?? fetch(request);
    }
    return new Response(gate.body ?? "", {
      status: gate.statusCode ?? 200,
      headers: gate.headers ?? {},
    });
  },
};`;

  const wpZipHref = `/api/connectors/wordpress-zip?prefix=${encodeURIComponent("/blog")}${
    siteKey ? `&siteKey=${encodeURIComponent(siteKey)}` : ""
  }`;

  const activeSnippet = tab === "nextjs" ? nextjsSnippet : cloudflareSnippet;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(activeSnippet);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-800 pb-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-lg font-semibold text-white">
            5-Minute Setup Wizard
          </h2>
          <p className="text-xs text-slate-400">
            Connect <span className="font-mono text-indigo-300">{activeDomain}</span>{" "}
            to Agent Tollbooth with zero DNS changes
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 p-1 text-xs">
          {(
            [
              ["wordpress", "WordPress (.zip)"],
              ["nextjs", "Next.js SDK"],
              ["cloudflare", "Cloudflare Worker"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setCopied(false);
              }}
              className={`rounded-md px-3 py-1.5 font-medium transition ${
                tab === id
                  ? "bg-indigo-500 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === "wordpress" ? (
        <div className="mt-4 space-y-4">
          <div className="flex flex-col justify-between gap-4 rounded-lg border border-slate-800 bg-slate-950 p-4 sm:flex-row sm:items-center">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-white">
                Pre-Configured WordPress Connector Plugin
              </p>
              <p className="text-xs text-slate-400">
                Includes your Gateway URL (
                <code className="text-slate-200">{gatewayOrigin}</code>)
                {siteKey
                  ? " and your newly generated Site API Key pre-filled."
                  : ". Paste your tb_site_... key in WP Settings -> Agent Tollbooth."}
              </p>
            </div>
            <a
              href={wpZipHref}
              className="inline-flex shrink-0 items-center justify-center rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400"
            >
              Download .zip Plugin ↓
            </a>
          </div>
          <ol className="list-decimal space-y-1.5 pl-5 text-xs text-slate-400">
            <li>
              In WordPress Admin, open{" "}
              <strong className="text-slate-200">
                Plugins → Add New → Upload Plugin
              </strong>{" "}
              and upload <code className="text-slate-200">agent-tollbooth-wordpress.zip</code>.
            </li>
            <li>
              Click <strong className="text-slate-200">Activate Plugin</strong>,
              then check{" "}
              <strong className="text-slate-200">
                Settings → Agent Tollbooth
              </strong>
              .
            </li>
            <li>
              Start in <code className="text-amber-300">SHADOW</code> mode to
              observe AI bot traffic, then switch rules above to{" "}
              <code className="text-indigo-300">CHARGE</code>.
            </li>
          </ol>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-400">
              {tab === "nextjs"
                ? "Install @agent-tollbooth/edge-sdk and add src/middleware.ts:"
                : "Deploy this Worker in front of your origin with TOLLBOOTH_SITE_KEY secret:"}
            </p>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              {copied ? "Copied!" : "Copy Snippet"}
            </button>
          </div>
          <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-4 font-mono text-xs text-emerald-300">
            {activeSnippet}
          </pre>
        </div>
      )}
    </section>
  );
}
