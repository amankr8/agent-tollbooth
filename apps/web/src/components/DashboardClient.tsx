"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type {
  BotRule,
  CrawlEvent,
  PolicyAction,
  SitePolicy,
} from "@agent-tollbooth/edge-sdk";
import { authClient } from "@/lib/auth/client";
import type { TenantSiteSummary } from "@/lib/tollbooth";
import { SetupWizard } from "@/components/SetupWizard";

interface EventsSummary {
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

interface LedgerEntryView {
  id: string;
  entryType: "TOPUP" | "CRAWL_DEBIT" | "PUBLISHER_CREDIT" | "PAYOUT";
  amountUsd: number;
  txHash: string | null;
  network: string | null;
  createdAt: string;
}

interface WalletView {
  id: string;
  label: string;
  apiKeyPrefix: string;
  balanceUsd: number;
  createdAt: string;
}

interface DashboardClientProps {
  publisherEmail: string;
  publisherName: string;
  initialSites: TenantSiteSummary[];
  initialPolicy: SitePolicy | null;
  initialStoreMode: string;
  databaseConnected: boolean;
  initialEvents: CrawlEvent[];
  initialSummary: EventsSummary;
  initialLedger: LedgerEntryView[];
}

const ACTION_BADGE: Record<PolicyAction, string> = {
  ALLOW: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  SHADOW: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  BLOCK: "bg-rose-500/15 text-rose-300 border-rose-500/30",
  CHARGE: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
};

export function DashboardClient({
  publisherEmail,
  publisherName,
  initialSites,
  initialPolicy,
  initialStoreMode,
  databaseConnected,
  initialEvents,
  initialSummary,
  initialLedger,
}: DashboardClientProps) {
  const router = useRouter();
  const [sites, setSites] = useState<TenantSiteSummary[]>(initialSites);
  const [selectedDomain, setSelectedDomain] = useState<string>(
    initialPolicy?.domain ?? initialSites[0]?.domain ?? "",
  );
  const [newDomain, setNewDomain] = useState("");
  const [addingSite, setAddingSite] = useState(false);
  const [siteError, setSiteError] = useState<string | null>(null);
  const [mintedSiteKey, setMintedSiteKey] = useState<{
    domain: string;
    key: string;
  } | null>(null);

  const [policy, setPolicy] = useState<SitePolicy | null>(initialPolicy);
  const [storeMode, setStoreMode] = useState(initialStoreMode);
  const [events, setEvents] = useState<CrawlEvent[]>(initialEvents);
  const [summary, setSummary] = useState<EventsSummary>(initialSummary);
  const [ledger, setLedger] = useState<LedgerEntryView[]>(initialLedger);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const loadPolicyForDomain = useCallback(async (domain: string) => {
    if (!domain) return;
    const res = await fetch(
      `/api/policies?domain=${encodeURIComponent(domain)}`,
      { cache: "no-store" },
    );
    if (res.ok) {
      const data = (await res.json()) as {
        policy: SitePolicy;
        storeMode: string;
      };
      setPolicy(data.policy);
      setStoreMode(data.storeMode);
    }
  }, []);

  const handleSelectDomain = async (domain: string) => {
    setSelectedDomain(domain);
    setSaveMessage(null);
    await loadPolicyForDomain(domain);
  };

  const handleAddSite = async () => {
    if (!newDomain.trim()) return;
    setAddingSite(true);
    setSiteError(null);
    setMintedSiteKey(null);
    try {
      const res = await fetch("/api/sites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domain: newDomain.trim() }),
      });
      const data = (await res.json()) as {
        site?: TenantSiteSummary;
        gateApiKey?: string;
        error?: string;
      };
      if (!res.ok || !data.site) {
        setSiteError(data.error ?? "Failed to add site");
        return;
      }
      setSites((prev) => [data.site!, ...prev]);
      setSelectedDomain(data.site.domain);
      setNewDomain("");
      if (data.gateApiKey) {
        setMintedSiteKey({ domain: data.site.domain, key: data.gateApiKey });
      }
      await loadPolicyForDomain(data.site.domain);
    } finally {
      setAddingSite(false);
    }
  };

  const handleSignOut = async () => {
    await authClient.signOut();
    router.push("/auth/sign-in");
    router.refresh();
  };
  const [wallets, setWallets] = useState<WalletView[]>([]);
  const [walletLabel, setWalletLabel] = useState("Research Agent");
  const [walletAmount, setWalletAmount] = useState(5);
  const [mintedKey, setMintedKey] = useState<string | null>(null);
  const [minting, setMinting] = useState(false);
  const [connectStatus, setConnectStatus] = useState<{
    connected: boolean;
    stripeAccountId: string | null;
  }>({ connected: false, stripeAccountId: null });
  const [connecting, setConnecting] = useState(false);

  const refreshWalletsAndConnect = useCallback(async () => {
    const [wRes, cRes] = await Promise.all([
      fetch("/api/wallets", { cache: "no-store" }),
      fetch("/api/payouts/connect", { cache: "no-store" }),
    ]);
    if (wRes.ok) {
      const wData = (await wRes.json()) as { wallets: WalletView[] };
      setWallets(wData.wallets);
    }
    if (cRes.ok) {
      const cData = (await cRes.json()) as {
        connected: boolean;
        stripeAccountId: string | null;
      };
      setConnectStatus(cData);
    }
  }, []);

  const refreshTelemetry = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/events?limit=50", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as {
          events: CrawlEvent[];
          summary: EventsSummary;
          ledger?: LedgerEntryView[];
          storeMode: string;
        };
        setEvents(data.events);
        setSummary(data.summary);
        if (data.ledger) setLedger(data.ledger);
        setStoreMode(data.storeMode);
      }
      await refreshWalletsAndConnect();
    } finally {
      setRefreshing(false);
    }
  }, [refreshWalletsAndConnect]);

  useEffect(() => {
    void refreshWalletsAndConnect();
    const timer = setInterval(() => {
      void refreshTelemetry();
    }, 5000);
    return () => clearInterval(timer);
  }, [refreshTelemetry, refreshWalletsAndConnect]);

  const handleCreateWallet = async () => {
    setMinting(true);
    setMintedKey(null);
    try {
      const res = await fetch("/api/wallets/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: walletLabel, amountUsd: walletAmount }),
      });
      const data = (await res.json()) as {
        apiKey?: string;
        checkoutUrl?: string;
        mode?: string;
      };
      if (data.checkoutUrl) {
        window.location.href = data.checkoutUrl;
        return;
      }
      if (data.apiKey) {
        setMintedKey(data.apiKey);
        await refreshTelemetry();
      }
    } finally {
      setMinting(false);
    }
  };

  const handleConnectPayouts = async () => {
    setConnecting(true);
    try {
      const res = await fetch("/api/payouts/connect", { method: "POST" });
      const data = (await res.json()) as {
        connected: boolean;
        stripeAccountId: string | null;
        onboardingUrl?: string;
      };
      if (data.onboardingUrl) {
        window.location.href = data.onboardingUrl;
        return;
      }
      setConnectStatus({
        connected: data.connected,
        stripeAccountId: data.stripeAccountId,
      });
    } finally {
      setConnecting(false);
    }
  };

  const updateRule = (
    index: number,
    patch: Partial<Pick<BotRule, "action" | "priceUsd">>,
  ) => {
    setPolicy((prev) =>
      prev
        ? {
            ...prev,
            rules: prev.rules.map((r, i) =>
              i === index ? { ...r, ...patch } : r,
            ),
          }
        : prev,
    );
  };

  const handleSavePolicy = async () => {
    if (!policy) return;
    setSaving(true);
    setSaveMessage(null);
    try {
      const res = await fetch("/api/policies", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(policy),
      });
      const data = (await res.json()) as {
        policy?: SitePolicy;
        persistedToDb?: boolean;
        error?: string;
      };
      if (!res.ok || !data.policy) {
        setSaveMessage(data.error ?? "Failed to sync policy");
        return;
      }
      setPolicy(data.policy);
      setSaveMessage(
        data.persistedToDb
          ? "Synced to Edge Store + PostgreSQL"
          : "Synced to Edge Policy Store (Local Mode)",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-6 py-10">
      {/* Header */}
      <header className="flex flex-col justify-between gap-4 border-b border-slate-800 pb-6 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="text-2xl font-bold tracking-tight text-white transition hover:text-indigo-300"
            >
              Agent Tollbooth
            </Link>
            <span className="rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-xs font-medium text-indigo-300">
              x402 v2 Prototype
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-400">
            AI Crawler Paywall, Shadow Mode Telemetry &amp; Clean Markdown Edge
            Gateway
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-300">
            Policy Store:{" "}
            <strong className="text-emerald-400 uppercase">{storeMode}</strong>
          </span>
          <span className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-300">
            DB:{" "}
            <strong
              className={
                databaseConnected ? "text-emerald-400" : "text-amber-300"
              }
            >
              {databaseConnected ? "POSTGRES" : "IN-MEMORY FALLBACK"}
            </strong>
          </span>
          <Link
            href="/blog/sourdough-guide"
            className="rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-amber-400"
          >
            Demo Post →
          </Link>
          <span className="rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-1.5 text-xs text-slate-300">
            {publisherName} ({publisherEmail})
          </span>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            Sign Out
          </button>
        </div>
      </header>

      {/* Multi-Site Registration & Selector */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-lg font-semibold text-white">
              Your Protected Domains
            </h2>
            <p className="text-xs text-slate-400">
              Register a domain to issue a scoped{" "}
              <code className="text-slate-300">X-Tollbooth-Site-Key</code> for
              WordPress / external connectors
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {sites.length > 0 && (
              <select
                value={selectedDomain}
                onChange={(e) => void handleSelectDomain(e.target.value)}
                className="rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100"
              >
                {sites.map((s) => (
                  <option key={s.id} value={s.domain}>
                    {s.domain}
                  </option>
                ))}
              </select>
            )}
            <input
              type="text"
              value={newDomain}
              onChange={(e) => setNewDomain(e.target.value)}
              placeholder="blog.example.com"
              className="w-48 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100"
            />
            <button
              type="button"
              onClick={() => void handleAddSite()}
              disabled={addingSite}
              className="rounded-lg bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-400 disabled:opacity-50"
            >
              {addingSite ? "Adding..." : "Add Site"}
            </button>
          </div>
        </div>
        {siteError && (
          <p className="mt-3 text-xs text-rose-400">{siteError}</p>
        )}
        {mintedSiteKey && (
          <div className="mt-3 rounded-lg border border-indigo-500/30 bg-indigo-500/10 p-3 text-xs">
            <p className="font-semibold text-indigo-300">
              Site Connector API Key for {mintedSiteKey.domain} (copy now — shown
              once):
            </p>
            <code className="mt-1 block break-all font-mono text-indigo-100">
              X-Tollbooth-Site-Key: {mintedSiteKey.key}
            </code>
          </div>
        )}
      </section>

      {/* Metrics */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
            AI Bot Hits
          </p>
          <p className="mt-2 text-3xl font-bold text-white">
            {summary.aiBotHits}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {summary.seoBypasses} verified SEO · {summary.spoofedSeoHits} spoofed
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
            402 → 200 Paid Conversions
          </p>
          <p className="mt-2 text-3xl font-bold text-emerald-400">
            {summary.paidConversions}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {summary.challengesIssued} unpaid 402 challenges
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
            Collected Revenue
          </p>
          <p className="mt-2 text-3xl font-bold text-indigo-300">
            ${summary.collectedRevenueUsd.toFixed(4)}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Base Sepolia USDC (eip155:84532)
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
            Shadow / Unpaid Leakage
          </p>
          <p className="mt-2 text-3xl font-bold text-amber-300">
            ${summary.missedRevenueUsd.toFixed(4)}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {summary.robotsBypasses} robots.txt bypasses · {summary.blockedHits}{" "}
            blocked
          </p>
        </div>
      </section>

      {/* Policy Editor */}
      {policy ? (
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-800 pb-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-lg font-semibold text-white">
              Crawler Policy Rules —{" "}
              <span className="font-mono text-indigo-300">{policy.domain}</span>
            </h2>
            <p className="text-xs text-slate-400">
              Updates sync write-through to the edge middleware store for{" "}
              <code className="text-slate-300">/blog/*</code> routes.
            </p>
          </div>
          <div className="flex items-center gap-3">
            {saveMessage && (
              <span className="text-xs text-emerald-400">{saveMessage}</span>
            )}
            <button
              type="button"
              onClick={handleSavePolicy}
              disabled={saving}
              className="rounded-lg bg-indigo-500 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-400 disabled:opacity-50"
            >
              {saving ? "Syncing..." : "Save & Sync Policy"}
            </button>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-800 text-xs uppercase text-slate-400">
              <tr>
                <th className="py-3 pr-4">Bot Signature</th>
                <th className="py-3 pr-4">Path Matcher</th>
                <th className="py-3 pr-4">Enforcement Action</th>
                <th className="py-3">Price (USD)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {policy.rules.map((rule, idx) => (
                <tr key={`${rule.botPattern}-${idx}`}>
                  <td className="py-3 pr-4 font-mono text-xs font-medium text-white">
                    {rule.botPattern}
                  </td>
                  <td className="py-3 pr-4 font-mono text-xs text-slate-400">
                    {rule.pathPattern}
                  </td>
                  <td className="py-3 pr-4">
                    <select
                      value={rule.action}
                      onChange={(e) =>
                        updateRule(idx, {
                          action: e.target.value as PolicyAction,
                        })
                      }
                      className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-100"
                    >
                      <option value="ALLOW">ALLOW</option>
                      <option value="SHADOW">SHADOW</option>
                      <option value="BLOCK">BLOCK</option>
                      <option value="CHARGE">CHARGE (HTTP 402)</option>
                    </select>
                  </td>
                  <td className="py-3">
                    <input
                      type="number"
                      step="0.001"
                      min="0"
                      value={rule.priceUsd}
                      disabled={rule.action === "ALLOW" || rule.action === "BLOCK"}
                      onChange={(e) =>
                        updateRule(idx, {
                          priceUsd: Number(e.target.value) || 0,
                        })
                      }
                      className="w-28 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-xs text-slate-100 disabled:opacity-40"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      ) : (
        <section className="rounded-xl border border-dashed border-slate-700 bg-slate-900/40 p-8 text-center">
          <p className="text-sm text-slate-300">
            No domains registered yet. Add your first domain above (for example{" "}
            <code className="text-indigo-300">blog.yourdomain.com</code>) to
            configure crawler pricing rules and get your connector API key.
          </p>
        </section>
      )}

      {/* 5-Minute Connector Setup Wizard */}
      <SetupWizard
        domain={selectedDomain}
        siteKey={
          mintedSiteKey && mintedSiteKey.domain === selectedDomain
            ? mintedSiteKey.key
            : null
        }
      />

      {/* CLI Quickstart */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
        <h2 className="text-sm font-semibold text-white">
          Verify 402 → 200 Autonomous Agent Flow
        </h2>
        <p className="mt-1 text-xs text-slate-400">
          Run the test-agent CLI against the protected sourdough guide while the
          server is running:
        </p>
        <pre className="mt-3 overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-emerald-300">
          pnpm --filter @agent-tollbooth/test-agent verify -- --url
          http://localhost:3000/blog/sourdough-guide
        </pre>
      </section>

      {/* Telemetry Stream */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div>
            <h2 className="text-lg font-semibold text-white">
              Crawl Telemetry &amp; Shadow Mode Stream
            </h2>
            <p className="text-xs text-slate-400">
              Non-blocking async events emitted by{" "}
              <code className="text-slate-300">@agent-tollbooth/edge-sdk</code>
            </p>
          </div>
          <button
            type="button"
            onClick={() => void refreshTelemetry()}
            disabled={refreshing}
            className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            {refreshing ? "Refreshing..." : "Refresh"}
          </button>
        </div>

        <div className="mt-4 overflow-x-auto">
          {events.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              No bot crawl events recorded yet. Run{" "}
              <code className="text-slate-300">test-agent</code> to trigger
              live 402 challenges and Markdown deliveries.
            </p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 uppercase text-slate-400">
                <tr>
                  <th className="py-2.5 pr-4">Time</th>
                  <th className="py-2.5 pr-4">Bot</th>
                  <th className="py-2.5 pr-4">Path</th>
                  <th className="py-2.5 pr-4">Action</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 pr-4">Cache</th>
                  <th className="py-2.5 pr-4">Payment</th>
                  <th className="py-2.5">Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {events.map((evt) => (
                  <tr key={evt.id}>
                    <td className="py-2.5 pr-4 font-mono text-slate-400">
                      {new Date(evt.timestamp).toLocaleTimeString()}
                    </td>
                    <td className="py-2.5 pr-4 font-medium text-white">
                      <div className="flex items-center gap-1.5">
                        <span>{evt.botName}</span>
                        {evt.spoofedSeo && (
                          <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300">
                            SPOOFED
                          </span>
                        )}
                        {evt.robotsBypass && !evt.spoofedSeo && (
                          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
                            robots.txt
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-slate-300">
                      {evt.path}
                    </td>
                    <td className="py-2.5 pr-4">
                      <span
                        className={`inline-block rounded border px-2 py-0.5 text-[11px] font-medium ${ACTION_BADGE[evt.actionTaken]}`}
                      >
                        {evt.actionTaken}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4 font-mono">
                      <span
                        className={
                          evt.statusCode === 200
                            ? "text-emerald-400"
                            : evt.statusCode === 402
                              ? "text-amber-300"
                              : "text-rose-400"
                        }
                      >
                        {evt.statusCode}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-slate-400">
                      {evt.cacheStatus ?? "-"}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-slate-300">
                      {evt.revenueUsd > 0
                        ? `+$${evt.revenueUsd.toFixed(3)} (${evt.paymentMethod})`
                        : evt.missedRevenueUsd > 0
                          ? `missed $${evt.missedRevenueUsd.toFixed(3)}`
                          : "—"}
                    </td>
                    <td className="py-2.5 font-mono text-slate-400">
                      {evt.latencyMs}ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
      {/* Prepaid Fiat Agent Wallets (Stripe Credits) */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-800 pb-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-lg font-semibold text-white">
              Prepaid Fiat Agent Wallets
            </h2>
            <p className="text-xs text-slate-400">
              Mint <code className="text-slate-300">Bearer agt_live_...</code>{" "}
              API keys backed by atomic Upstash Redis balance deductions
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={walletLabel}
              onChange={(e) => setWalletLabel(e.target.value)}
              placeholder="Agent label"
              className="w-36 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
            />
            <input
              type="number"
              step="1"
              min="0.01"
              value={walletAmount}
              onChange={(e) => setWalletAmount(Number(e.target.value) || 1)}
              className="w-20 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100"
            />
            <button
              type="button"
              onClick={() => void handleCreateWallet()}
              disabled={minting}
              className="rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              {minting ? "Minting..." : "Buy / Mint Credits"}
            </button>
          </div>
        </div>

        {mintedKey && (
          <div className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs">
            <p className="font-semibold text-emerald-300">
              New Prepaid API Key (copy now — shown once):
            </p>
            <code className="mt-1 block break-all font-mono text-emerald-100">
              Authorization: Bearer {mintedKey}
            </code>
          </div>
        )}

        <div className="mt-4 overflow-x-auto">
          {wallets.length === 0 ? (
            <p className="py-4 text-center text-xs text-slate-500">
              No prepaid agent wallets yet. Mint a wallet above to test fiat{" "}
              <code className="text-slate-300">Bearer agt_live_...</code>{" "}
              crawls.
            </p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 uppercase text-slate-400">
                <tr>
                  <th className="py-2 pr-4">Label</th>
                  <th className="py-2 pr-4">Key Prefix</th>
                  <th className="py-2 pr-4">Balance (USD)</th>
                  <th className="py-2">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {wallets.map((w) => (
                  <tr key={w.id}>
                    <td className="py-2 pr-4 font-medium text-white">
                      {w.label}
                    </td>
                    <td className="py-2 pr-4 font-mono text-slate-300">
                      {w.apiKeyPrefix}…
                    </td>
                    <td className="py-2 pr-4 font-mono font-semibold text-emerald-300">
                      ${w.balanceUsd.toFixed(4)}
                    </td>
                    <td className="py-2 font-mono text-slate-400">
                      {new Date(w.createdAt).toLocaleTimeString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Publisher Earnings Ledger */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-800 pb-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-lg font-semibold text-white">
              Publisher Earnings Ledger
            </h2>
            <p className="text-xs text-slate-400">
              Settled x402 &amp; prepaid fiat entries persisted to PostgreSQL{" "}
              <code className="text-slate-300">ledger_entries</code>
            </p>
          </div>
          <div className="flex items-center gap-3">
            {connectStatus.connected ? (
              <span className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 font-mono text-xs text-emerald-300">
                Stripe Connect: {connectStatus.stripeAccountId}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => void handleConnectPayouts()}
                disabled={connecting}
                className="rounded-lg bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-400 disabled:opacity-50"
              >
                {connecting ? "Connecting..." : "Connect Stripe Payouts"}
              </button>
            )}
          </div>
        </div>
        <div className="mt-4 overflow-x-auto">
          {ledger.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">
              No settled ledger entries yet. Run a paid{" "}
              <code className="text-slate-300">test-agent</code> crawl to record
              a publisher credit.
            </p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 uppercase text-slate-400">
                <tr>
                  <th className="py-2.5 pr-4">Time</th>
                  <th className="py-2.5 pr-4">Type</th>
                  <th className="py-2.5 pr-4">Amount</th>
                  <th className="py-2.5 pr-4">Network</th>
                  <th className="py-2.5">Tx Hash</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {ledger.map((row) => (
                  <tr key={row.id}>
                    <td className="py-2.5 pr-4 font-mono text-slate-400">
                      {new Date(row.createdAt).toLocaleTimeString()}
                    </td>
                    <td className="py-2.5 pr-4">
                      <span className="rounded border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                        {row.entryType}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4 font-mono font-semibold text-emerald-300">
                      {row.amountUsd >= 0
                        ? `+$${row.amountUsd.toFixed(4)}`
                        : `-$${Math.abs(row.amountUsd).toFixed(4)}`}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-slate-300">
                      {row.network ?? "—"}
                    </td>
                    <td className="py-2.5 font-mono text-slate-400">
                      {row.txHash ? `${row.txHash.slice(0, 18)}…` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
