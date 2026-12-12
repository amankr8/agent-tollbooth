import { Redis } from "@upstash/redis";
import type {
  BotRule,
  CachedMarkdown,
  CrawlEvent,
  PolicyStore,
  SitePolicy,
} from "./types";

interface InMemoryState {
  policies: Map<string, SitePolicy>;
  markdownCache: Map<string, { entry: CachedMarkdown; expiresAt: number }>;
  usedNonces: Map<string, number>;
  walletBalances: Map<string, number>;
  events: CrawlEvent[];
}

declare global {
  // eslint-disable-next-line no-var
  var __agentTollboothMemoryState: InMemoryState | undefined;
}

export function normalizeDomain(hostOrDomain: string): string {
  return hostOrDomain.trim().toLowerCase().replace(/:\d+$/, "");
}

export function createDefaultSitePolicy(domain: string): SitePolicy {
  return {
    domain,
    defaultAction: "CHARGE",
    defaultPriceUsd: 0.005,
    rules: [
      {
        botPattern: "Googlebot",
        pathPattern: "/blog/*",
        action: "ALLOW",
        priceUsd: 0,
      },
      {
        botPattern: "Bingbot",
        pathPattern: "/blog/*",
        action: "ALLOW",
        priceUsd: 0,
      },
      {
        botPattern: "ClaudeBot",
        pathPattern: "/blog/*",
        action: "CHARGE",
        priceUsd: 0.005,
      },
      {
        botPattern: "GPTBot",
        pathPattern: "/blog/*",
        action: "CHARGE",
        priceUsd: 0.005,
      },
      {
        botPattern: "PerplexityBot",
        pathPattern: "/blog/*",
        action: "SHADOW",
        priceUsd: 0.005,
      },
      {
        botPattern: "OAI-SearchBot",
        pathPattern: "/blog/*",
        action: "SHADOW",
        priceUsd: 0.005,
      },
      {
        botPattern: "CCBot",
        pathPattern: "/blog/*",
        action: "BLOCK",
        priceUsd: 0,
      },
    ],
    updatedAt: new Date().toISOString(),
  };
}

function getSharedMemoryState(): InMemoryState {
  if (!globalThis.__agentTollboothMemoryState) {
    const policies = new Map<string, SitePolicy>();
    for (const host of ["localhost", "127.0.0.1"]) {
      policies.set(host, createDefaultSitePolicy(host));
    }
    globalThis.__agentTollboothMemoryState = {
      policies,
      markdownCache: new Map(),
      usedNonces: new Map(),
      walletBalances: new Map(),
      events: [],
    };
  }
  return globalThis.__agentTollboothMemoryState;
}

function matchesPattern(value: string, pattern: string): boolean {
  if (pattern === "*") return true;
  if (pattern.endsWith("/*")) {
    const prefix = pattern.slice(0, -1);
    return value.startsWith(prefix) || value === pattern.slice(0, -2);
  }
  if (pattern.endsWith("*")) {
    return value.startsWith(pattern.slice(0, -1));
  }
  return value.toLowerCase() === pattern.toLowerCase();
}

export function resolvePolicyRule(
  policy: SitePolicy,
  botName: string,
  path: string,
): { action: BotRule["action"]; priceUsd: number } {
  const exactMatch = policy.rules.find(
    (rule) =>
      rule.botPattern.toLowerCase() === botName.toLowerCase() &&
      matchesPattern(path, rule.pathPattern),
  );
  if (exactMatch) {
    return { action: exactMatch.action, priceUsd: exactMatch.priceUsd };
  }

  const wildcardMatch = policy.rules.find(
    (rule) => rule.botPattern === "*" && matchesPattern(path, rule.pathPattern),
  );
  if (wildcardMatch) {
    return { action: wildcardMatch.action, priceUsd: wildcardMatch.priceUsd };
  }

  return {
    action: policy.defaultAction,
    priceUsd: policy.defaultPriceUsd,
  };
}

/**
 * Process-shared in-memory policy store, cache, and crawl event log for local prototyping.
 */
export class InMemoryPolicyStore implements PolicyStore {
  readonly mode = "memory" as const;
  private state: InMemoryState;

  constructor() {
    this.state = getSharedMemoryState();
  }

  async getPolicy(domain: string): Promise<SitePolicy | null> {
    const key = normalizeDomain(domain);
    return this.state.policies.get(key) ?? null;
  }

  async setPolicy(domain: string, policy: SitePolicy): Promise<void> {
    const key = normalizeDomain(domain);
    this.state.policies.set(key, {
      ...policy,
      domain: key,
      updatedAt: new Date().toISOString(),
    });
  }

  async getCachedMarkdown(urlHash: string): Promise<CachedMarkdown | null> {
    const item = this.state.markdownCache.get(urlHash);
    if (!item) return null;
    if (Date.now() > item.expiresAt) {
      this.state.markdownCache.delete(urlHash);
      return null;
    }
    return item.entry;
  }

  async setCachedMarkdown(
    urlHash: string,
    entry: CachedMarkdown,
    ttlSeconds = 3600,
  ): Promise<void> {
    this.state.markdownCache.set(urlHash, {
      entry,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }

  async recordCrawlEvent(event: CrawlEvent): Promise<void> {
    this.state.events.unshift(event);
    if (this.state.events.length > 500) {
      this.state.events.length = 500;
    }
  }

  async listCrawlEvents(limit = 50): Promise<CrawlEvent[]> {
    return this.state.events.slice(0, limit);
  }

  async consumePaymentNonce(nonce: string, ttlSeconds = 3600): Promise<boolean> {
    const key = nonce.toLowerCase();
    const now = Date.now();
    const existing = this.state.usedNonces.get(key);
    if (existing !== undefined && existing > now) {
      return false;
    }
    this.state.usedNonces.set(key, now + ttlSeconds * 1000);
    return true;
  }

  async setWalletBalance(apiKeyHash: string, balanceMicroUsd: number): Promise<void> {
    this.state.walletBalances.set(apiKeyHash, Math.max(0, Math.round(balanceMicroUsd)));
  }

  async creditPrepaidWallet(apiKeyHash: string, amountMicroUsd: number): Promise<number> {
    const current = this.state.walletBalances.get(apiKeyHash) ?? 0;
    const next = current + Math.max(0, Math.round(amountMicroUsd));
    this.state.walletBalances.set(apiKeyHash, next);
    return next;
  }

  async debitPrepaidWallet(
    apiKeyHash: string,
    costMicroUsd: number,
  ): Promise<{ ok: boolean; remainingMicroUsd: number }> {
    const current = this.state.walletBalances.get(apiKeyHash);
    if (current === undefined) {
      return { ok: false, remainingMicroUsd: 0 };
    }
    const cost = Math.max(0, Math.round(costMicroUsd));
    if (current < cost) {
      return { ok: false, remainingMicroUsd: current };
    }
    const remaining = current - cost;
    this.state.walletBalances.set(apiKeyHash, remaining);
    return { ok: true, remainingMicroUsd: remaining };
  }
}

/**
 * Upstash Redis-backed policy cache, 1-hour Markdown cache, and Redis Streams telemetry store.
 */
export class UpstashRedisPolicyStore implements PolicyStore {
  readonly mode = "redis" as const;
  private redis: Redis;

  constructor(config: { url: string; token: string }) {
    this.redis = new Redis({
      url: config.url,
      token: config.token,
      automaticDeserialization: true,
    });
  }

  async getPolicy(domain: string): Promise<SitePolicy | null> {
    const key = `site:policy:${normalizeDomain(domain)}`;
    const data = await this.redis.get<SitePolicy>(key);
    return data ?? null;
  }

  async setPolicy(domain: string, policy: SitePolicy): Promise<void> {
    const normalized = normalizeDomain(domain);
    const payload: SitePolicy = {
      ...policy,
      domain: normalized,
      updatedAt: new Date().toISOString(),
    };
    await this.redis.set(`site:policy:${normalized}`, payload);
  }

  async getCachedMarkdown(urlHash: string): Promise<CachedMarkdown | null> {
    const data = await this.redis.get<CachedMarkdown>(`md:cache:${urlHash}`);
    return data ?? null;
  }

  async setCachedMarkdown(
    urlHash: string,
    entry: CachedMarkdown,
    ttlSeconds = 3600,
  ): Promise<void> {
    await this.redis.set(`md:cache:${urlHash}`, entry, { ex: ttlSeconds });
  }

  async recordCrawlEvent(event: CrawlEvent): Promise<void> {
    await this.redis.xadd(
      "crawl:events",
      "*",
      { payload: JSON.stringify(event) },
      { trim: { type: "MAXLEN", comparison: "~", threshold: 5000 } },
    );
  }

  async listCrawlEvents(limit = 50): Promise<CrawlEvent[]> {
    const entries = await this.redis.xrevrange<Record<string, { payload?: string }>>(
      "crawl:events",
      "+",
      "-",
      limit,
    );
    const events: CrawlEvent[] = [];
    for (const fields of Object.values(entries ?? {})) {
      if (typeof fields?.payload === "string") {
        try {
          events.push(JSON.parse(fields.payload) as CrawlEvent);
        } catch {
          // Ignore malformed stream item
        }
      } else if (fields?.payload && typeof fields.payload === "object") {
        events.push(fields.payload as unknown as CrawlEvent);
      }
    }
    return events;
  }

  async consumePaymentNonce(nonce: string, ttlSeconds = 3600): Promise<boolean> {
    const key = `x402:nonce:${nonce.toLowerCase()}`;
    const result = await this.redis.set(key, "1", { nx: true, ex: ttlSeconds });
    return result === "OK";
  }

  async setWalletBalance(apiKeyHash: string, balanceMicroUsd: number): Promise<void> {
    await this.redis.set(
      `wallet:bal:${apiKeyHash}`,
      Math.max(0, Math.round(balanceMicroUsd)),
    );
  }

  async creditPrepaidWallet(apiKeyHash: string, amountMicroUsd: number): Promise<number> {
    const next = await this.redis.incrby(
      `wallet:bal:${apiKeyHash}`,
      Math.max(0, Math.round(amountMicroUsd)),
    );
    return Number(next);
  }

  async debitPrepaidWallet(
    apiKeyHash: string,
    costMicroUsd: number,
  ): Promise<{ ok: boolean; remainingMicroUsd: number }> {
    const lua = `
      local bal = tonumber(redis.call('GET', KEYS[1]))
      if not bal then return {-1, 0} end
      local cost = tonumber(ARGV[1])
      if bal < cost then return {0, bal} end
      local rem = redis.call('DECRBY', KEYS[1], cost)
      return {1, rem}
    `;
    const res = (await this.redis.eval(
      lua,
      [`wallet:bal:${apiKeyHash}`],
      [Math.max(0, Math.round(costMicroUsd))],
    )) as [number, number];
    return {
      ok: Number(res?.[0]) === 1,
      remainingMicroUsd: Number(res?.[1] ?? 0),
    };
  }
}

/**
 * Hybrid store that prefers Upstash Redis and automatically falls back to InMemoryPolicyStore
 * if Redis is unavailable or unseeded.
 */
export class FallbackPolicyStore implements PolicyStore {
  readonly mode = "hybrid" as const;
  private primary: UpstashRedisPolicyStore;
  private fallback: InMemoryPolicyStore;
  private warned = false;

  constructor(
    primary: UpstashRedisPolicyStore,
    fallback: InMemoryPolicyStore = new InMemoryPolicyStore(),
  ) {
    this.primary = primary;
    this.fallback = fallback;
  }

  private warnFallback(err: unknown) {
    if (!this.warned) {
      this.warned = true;
      console.warn(
        "[agent-tollbooth] Redis unreachable, falling back to in-memory policy store:",
        err instanceof Error ? err.message : err,
      );
    }
  }

  async getPolicy(domain: string): Promise<SitePolicy | null> {
    try {
      // Redis is authoritative when reachable: a miss means "no policy", not "use defaults".
      return await this.primary.getPolicy(domain);
    } catch (err) {
      this.warnFallback(err);
      return this.fallback.getPolicy(domain);
    }
  }

  async setPolicy(domain: string, policy: SitePolicy): Promise<void> {
    await this.fallback.setPolicy(domain, policy);
    try {
      await this.primary.setPolicy(domain, policy);
    } catch (err) {
      this.warnFallback(err);
    }
  }

  async getCachedMarkdown(urlHash: string): Promise<CachedMarkdown | null> {
    try {
      const cached = await this.primary.getCachedMarkdown(urlHash);
      if (cached) return cached;
    } catch (err) {
      this.warnFallback(err);
    }
    return this.fallback.getCachedMarkdown(urlHash);
  }

  async setCachedMarkdown(
    urlHash: string,
    entry: CachedMarkdown,
    ttlSeconds = 3600,
  ): Promise<void> {
    await this.fallback.setCachedMarkdown(urlHash, entry, ttlSeconds);
    try {
      await this.primary.setCachedMarkdown(urlHash, entry, ttlSeconds);
    } catch (err) {
      this.warnFallback(err);
    }
  }

  async recordCrawlEvent(event: CrawlEvent): Promise<void> {
    try {
      await this.primary.recordCrawlEvent(event);
    } catch (err) {
      this.warnFallback(err);
      await this.fallback.recordCrawlEvent(event);
    }
  }

  async listCrawlEvents(limit = 50): Promise<CrawlEvent[]> {
    try {
      return await this.primary.listCrawlEvents(limit);
    } catch (err) {
      this.warnFallback(err);
      return this.fallback.listCrawlEvents(limit);
    }
  }

  async consumePaymentNonce(nonce: string, ttlSeconds = 3600): Promise<boolean> {
    try {
      return await this.primary.consumePaymentNonce(nonce, ttlSeconds);
    } catch (err) {
      this.warnFallback(err);
      return this.fallback.consumePaymentNonce(nonce, ttlSeconds);
    }
  }

  async setWalletBalance(apiKeyHash: string, balanceMicroUsd: number): Promise<void> {
    await this.fallback.setWalletBalance(apiKeyHash, balanceMicroUsd);
    try {
      await this.primary.setWalletBalance(apiKeyHash, balanceMicroUsd);
    } catch (err) {
      this.warnFallback(err);
    }
  }

  async creditPrepaidWallet(apiKeyHash: string, amountMicroUsd: number): Promise<number> {
    try {
      const next = await this.primary.creditPrepaidWallet(apiKeyHash, amountMicroUsd);
      await this.fallback.setWalletBalance(apiKeyHash, next);
      return next;
    } catch (err) {
      this.warnFallback(err);
      return this.fallback.creditPrepaidWallet(apiKeyHash, amountMicroUsd);
    }
  }

  async debitPrepaidWallet(
    apiKeyHash: string,
    costMicroUsd: number,
  ): Promise<{ ok: boolean; remainingMicroUsd: number }> {
    try {
      return await this.primary.debitPrepaidWallet(apiKeyHash, costMicroUsd);
    } catch (err) {
      this.warnFallback(err);
      return this.fallback.debitPrepaidWallet(apiKeyHash, costMicroUsd);
    }
  }
}

export interface CreatePolicyStoreOptions {
  redisUrl?: string;
  redisToken?: string;
}

function getEnvVar(key: string): string | undefined {
  const proc = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process;
  return proc?.env?.[key];
}

export function createPolicyStore(
  options: CreatePolicyStoreOptions = {},
): PolicyStore {
  const url = options.redisUrl ?? getEnvVar("UPSTASH_REDIS_REST_URL");
  const token = options.redisToken ?? getEnvVar("UPSTASH_REDIS_REST_TOKEN");

  const memoryStore = new InMemoryPolicyStore();
  if (url && token) {
    return new FallbackPolicyStore(
      new UpstashRedisPolicyStore({ url, token }),
      memoryStore,
    );
  }

  return memoryStore;
}
