import { classifyRequest, type ClassifierOptions } from "./classifier";
import { hashUrl, htmlToCleanMarkdown } from "./markdown";
import {
  createDefaultSitePolicy,
  createPolicyStore,
  normalizeDomain,
  resolvePolicyRule,
} from "./policy-store";
import type {
  CachedMarkdown,
  CrawlEvent,
  PolicyStore,
  X402Config,
} from "./types";
import {
  buildPaymentOption,
  create402Response,
  encodeBase64Json,
  verifyAndSettleX402Payment,
} from "./x402";

export const TOLLBOOTH_INTERNAL_HEADER = "x-tollbooth-internal";

export async function hashApiKey(apiKey: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(apiKey.trim()),
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export interface TollboothMiddlewareOptions {
  policyStore?: PolicyStore;
  x402?: X402Config;
  classifier?: ClassifierOptions;
  /** Path prefixes protected by the tollbooth. Defaults to `['/blog']`. */
  protectedPrefixes?: string[];
  /** When true, applies the default policy if a domain has no explicit entry in the store yet. */
  fallbackToDefaultPolicy?: boolean;
  /** Bot names disallowed by robots.txt on protected paths (for Shadow Mode bypass tracking). */
  robotsDisallowedBots?: string[];
  /** Optional custom origin HTML fetcher (defaults to global `fetch`). */
  fetchOrigin?: (request: Request) => Promise<Response>;
  /** Optional platform waitUntil callback for non-blocking telemetry writes. */
  waitUntil?: (promise: Promise<unknown>) => void;
  /** Optional callback to validate Week 4 prepaid `Bearer agt_live_...` API credits. */
  verifyPrepaidToken?: (
    token: string,
    priceUsd: number,
  ) => Promise<{ valid: boolean; walletId?: string }>;
}

function scheduleAsync(
  promise: Promise<unknown>,
  waitUntil?: (p: Promise<unknown>) => void,
) {
  if (waitUntil) {
    waitUntil(promise.catch((err) => console.error("[tollbooth] async error:", err)));
  } else {
    void promise.catch((err) => console.error("[tollbooth] async error:", err));
  }
}

function makeEventId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `evt_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Creates a Web-Standard request handler for Agent Tollbooth.
 * Returns a `Response` when the middleware short-circuits or transforms the response
 * (403, 402, or paid 200 Clean Markdown), or `null` when the request should pass through to origin.
 */
export function createTollboothHandler(options: TollboothMiddlewareOptions = {}) {
  const store = options.policyStore ?? createPolicyStore();
  const protectedPrefixes = options.protectedPrefixes ?? ["/blog"];
  const robotsDisallowedSet = new Set(
    (
      options.robotsDisallowedBots ?? [
        "claudebot",
        "gptbot",
        "perplexitybot",
        "ccbot",
        "bytespider",
        "google-extended",
        "meta-externalagent",
      ]
    ).map((b) => b.toLowerCase()),
  );
  const x402Config = options.x402 ?? {};

  return async function handleTollboothRequest(
    request: Request,
    waitUntilOverride?: (promise: Promise<unknown>) => void,
  ): Promise<Response | null> {
    const startedAt = Date.now();
    const waitUntil = waitUntilOverride ?? options.waitUntil;

    // Prevent recursive loop when fetching origin HTML internally
    if (request.headers.get(TOLLBOOTH_INTERNAL_HEADER) === "1") {
      return null;
    }

    // Only gate GET/HEAD content requests on protected prefixes
    if (request.method !== "GET" && request.method !== "HEAD") {
      return null;
    }

    const url = new URL(request.url);
    const isProtected = protectedPrefixes.some((prefix) =>
      url.pathname.startsWith(prefix),
    );
    if (!isProtected) {
      return null;
    }

    const hostHeader = request.headers.get("host") ?? url.host;
    const domain = normalizeDomain(hostHeader);
    const userAgent = request.headers.get("user-agent") ?? "";

    // 1. 3-Layer Bot Classification
    const classification = await classifyRequest(request, options.classifier);

    // Humans and verified SEO bots bypass tollbooth immediately
    if (
      classification.classification === "HUMAN" ||
      classification.classification === "SEO_BOT"
    ) {
      if (classification.classification === "SEO_BOT") {
        const seoEvent: CrawlEvent = {
          id: makeEventId(),
          timestamp: new Date().toISOString(),
          domain,
          path: url.pathname,
          userAgent,
          botName: classification.botName,
          classification: classification.classification,
          actionTaken: "ALLOW",
          statusCode: 200,
          priceUsd: 0,
          revenueUsd: 0,
          missedRevenueUsd: 0,
          paymentMethod: "NONE",
          cacheStatus: "BYPASS",
          latencyMs: Date.now() - startedAt,
        };
        scheduleAsync(store.recordCrawlEvent(seoEvent), waitUntil);
      }
      return null;
    }

    // 2. Policy lookup from Redis / fallback store
    const policy =
      (await store.getPolicy(domain)) ??
      (options.fallbackToDefaultPolicy ? createDefaultSitePolicy(domain) : null);
    if (!policy) {
      return null;
    }

    const rule = resolvePolicyRule(
      policy,
      classification.botName,
      url.pathname,
    );
    const robotsBypass =
      Boolean(classification.spoofedSeo) ||
      robotsDisallowedSet.has(classification.botName.toLowerCase());
    const spoofedSeo = Boolean(classification.spoofedSeo);

    // 3. Enforce Policy Action
    if (rule.action === "ALLOW") {
      scheduleAsync(
        store.recordCrawlEvent({
          id: makeEventId(),
          timestamp: new Date().toISOString(),
          domain,
          path: url.pathname,
          userAgent,
          botName: classification.botName,
          classification: classification.classification,
          actionTaken: "ALLOW",
          statusCode: 200,
          priceUsd: 0,
          revenueUsd: 0,
          missedRevenueUsd: 0,
          paymentMethod: "NONE",
          robotsBypass,
          spoofedSeo,
          cacheStatus: "BYPASS",
          latencyMs: Date.now() - startedAt,
        }),
        waitUntil,
      );
      return null;
    }

    if (rule.action === "SHADOW") {
      scheduleAsync(
        store.recordCrawlEvent({
          id: makeEventId(),
          timestamp: new Date().toISOString(),
          domain,
          path: url.pathname,
          userAgent,
          botName: classification.botName,
          classification: classification.classification,
          actionTaken: "SHADOW",
          statusCode: 200,
          priceUsd: rule.priceUsd,
          revenueUsd: 0,
          missedRevenueUsd: rule.priceUsd,
          paymentMethod: "NONE",
          robotsBypass,
          spoofedSeo,
          cacheStatus: "BYPASS",
          latencyMs: Date.now() - startedAt,
        }),
        waitUntil,
      );
      return null;
    }

    if (rule.action === "BLOCK") {
      scheduleAsync(
        store.recordCrawlEvent({
          id: makeEventId(),
          timestamp: new Date().toISOString(),
          domain,
          path: url.pathname,
          userAgent,
          botName: classification.botName,
          classification: classification.classification,
          actionTaken: "BLOCK",
          statusCode: 403,
          priceUsd: 0,
          revenueUsd: 0,
          missedRevenueUsd: 0,
          paymentMethod: "NONE",
          robotsBypass,
          spoofedSeo,
          cacheStatus: "BYPASS",
          latencyMs: Date.now() - startedAt,
        }),
        waitUntil,
      );
      return new Response(
        JSON.stringify({
          error: "Forbidden: AI crawler blocked by publisher policy",
          bot: classification.botName,
        }),
        {
          status: 403,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "X-Tollbooth-Decision": "BLOCK",
          },
        },
      );
    }

    // rule.action === "CHARGE"
    const paymentSignature = request.headers.get("payment-signature");
    const authHeader = request.headers.get("authorization");
    const prepaidToken = authHeader?.startsWith("Bearer agt_live_")
      ? authHeader.slice("Bearer ".length).trim()
      : null;

    let paymentMethod: CrawlEvent["paymentMethod"] = "NONE";
    let paymentReceiptHeader: string | null = null;
    let txHash: string | undefined;
    let payer: string | undefined;
    let network: string | undefined;
    let walletKeyHash: string | undefined;
    let remainingBalanceMicroUsd: number | undefined;

    if (paymentSignature) {
      const requiredOption = buildPaymentOption(rule.priceUsd, x402Config);
      const verification = await verifyAndSettleX402Payment(
        paymentSignature,
        requiredOption,
        x402Config,
        {
          consumeNonce: (nonce, ttlSeconds) =>
            store.consumePaymentNonce(nonce, ttlSeconds),
        },
      );
      if (!verification.valid || !verification.receipt) {
        scheduleAsync(
          store.recordCrawlEvent({
            id: makeEventId(),
            timestamp: new Date().toISOString(),
            domain,
            path: url.pathname,
            userAgent,
            botName: classification.botName,
            classification: classification.classification,
            actionTaken: "CHARGE",
            statusCode: 402,
            priceUsd: rule.priceUsd,
            revenueUsd: 0,
            missedRevenueUsd: rule.priceUsd,
            paymentMethod: "NONE",
            robotsBypass,
            spoofedSeo,
            cacheStatus: "BYPASS",
            latencyMs: Date.now() - startedAt,
          }),
          waitUntil,
        );
        return create402Response(
          request.url,
          rule.priceUsd,
          x402Config,
          verification.reason,
        );
      }
      paymentMethod = "X402";
      txHash = verification.receipt.transaction;
      payer = verification.receipt.payer;
      network = verification.receipt.network;
      paymentReceiptHeader = encodeBase64Json(verification.receipt);
    } else if (prepaidToken) {
      const costMicroUsd = Math.round(rule.priceUsd * 1_000_000);
      if (options.verifyPrepaidToken) {
        const prepaidCheck = await options.verifyPrepaidToken(
          prepaidToken,
          rule.priceUsd,
        );
        if (!prepaidCheck.valid) {
          return create402Response(
            request.url,
            rule.priceUsd,
            x402Config,
            "Invalid API key or insufficient prepaid credit balance",
          );
        }
      } else {
        const keyHash = await hashApiKey(prepaidToken);
        const debit = await store.debitPrepaidWallet(keyHash, costMicroUsd);
        if (!debit.ok) {
          scheduleAsync(
            store.recordCrawlEvent({
              id: makeEventId(),
              timestamp: new Date().toISOString(),
              domain,
              path: url.pathname,
              userAgent,
              botName: classification.botName,
              classification: classification.classification,
              actionTaken: "CHARGE",
              statusCode: 402,
              priceUsd: rule.priceUsd,
              revenueUsd: 0,
              missedRevenueUsd: rule.priceUsd,
              paymentMethod: "NONE",
              robotsBypass,
              spoofedSeo,
              cacheStatus: "BYPASS",
              latencyMs: Date.now() - startedAt,
            }),
            waitUntil,
          );
          return create402Response(
            request.url,
            rule.priceUsd,
            x402Config,
            "Invalid API key or insufficient prepaid credit balance",
          );
        }
        walletKeyHash = keyHash;
        remainingBalanceMicroUsd = debit.remainingMicroUsd;
      }
      paymentMethod = "PREPAID_FIAT";
      network = "stripe:prepaid";
    } else {
      // Unpaid AI Bot -> short-circuit with HTTP 402 Payment Required
      scheduleAsync(
        store.recordCrawlEvent({
          id: makeEventId(),
          timestamp: new Date().toISOString(),
          domain,
          path: url.pathname,
          userAgent,
          botName: classification.botName,
          classification: classification.classification,
          actionTaken: "CHARGE",
          statusCode: 402,
          priceUsd: rule.priceUsd,
          revenueUsd: 0,
          missedRevenueUsd: rule.priceUsd,
          paymentMethod: "NONE",
          robotsBypass,
          spoofedSeo,
          cacheStatus: "BYPASS",
          latencyMs: Date.now() - startedAt,
        }),
        waitUntil,
      );
      return create402Response(request.url, rule.priceUsd, x402Config);
    }

    // 4. Paid request -> Serve cached Markdown or transform origin HTML
    const urlHash = await hashUrl(url.origin + url.pathname);
    let cached = await store.getCachedMarkdown(urlHash);
    let cacheStatus: "HIT" | "MISS" = "HIT";

    if (!cached) {
      cacheStatus = "MISS";
      const fetchFn = options.fetchOrigin ?? ((req: Request) => fetch(req));
      const originHeaders = new Headers(request.headers);
      originHeaders.set(TOLLBOOTH_INTERNAL_HEADER, "1");
      originHeaders.delete("payment-signature");

      const originResponse = await fetchFn(
        new Request(request.url, {
          method: "GET",
          headers: originHeaders,
        }),
      );

      if (!originResponse.ok) {
        return new Response(
          JSON.stringify({
            error: `Origin returned HTTP ${originResponse.status}`,
          }),
          {
            status: originResponse.status,
            headers: { "Content-Type": "application/json; charset=utf-8" },
          },
        );
      }

      const html = await originResponse.text();
      const extracted = htmlToCleanMarkdown(html, request.url);
      cached = {
        url: request.url,
        title: extracted.title,
        byline: extracted.byline,
        excerpt: extracted.excerpt,
        markdown: extracted.markdown,
        wordCount: extracted.wordCount,
        estimatedTokens: extracted.estimatedTokens,
        cachedAt: new Date().toISOString(),
      };

      scheduleAsync(store.setCachedMarkdown(urlHash, cached, 3600), waitUntil);
    }

    scheduleAsync(
      store.recordCrawlEvent({
        id: makeEventId(),
        timestamp: new Date().toISOString(),
        domain,
        path: url.pathname,
        userAgent,
        botName: classification.botName,
        classification: classification.classification,
        actionTaken: "CHARGE",
        statusCode: 200,
        priceUsd: rule.priceUsd,
        revenueUsd: rule.priceUsd,
        missedRevenueUsd: 0,
        paymentMethod,
        txHash,
        payer,
        network,
        walletKeyHash,
        robotsBypass,
        spoofedSeo,
        cacheStatus,
        latencyMs: Date.now() - startedAt,
      }),
      waitUntil,
    );

    const responseHeaders = new Headers({
      "Content-Type": "text/markdown; charset=utf-8",
      "X-Tollbooth-Decision": "CHARGE_PAID",
      "X-Tollbooth-Payment": paymentMethod,
      "X-Tollbooth-Cache": cacheStatus,
      "X-Tollbooth-Tokens": String(cached.estimatedTokens),
      "X-Tollbooth-Word-Count": String(cached.wordCount),
    });

    if (remainingBalanceMicroUsd !== undefined) {
      responseHeaders.set(
        "X-Tollbooth-Balance-Remaining",
        (remainingBalanceMicroUsd / 1_000_000).toFixed(6),
      );
    }

    if (paymentReceiptHeader) {
      responseHeaders.set("PAYMENT-RESPONSE", paymentReceiptHeader);
    }

    return new Response(cached.markdown, {
      status: 200,
      headers: responseHeaders,
    });
  };
}
