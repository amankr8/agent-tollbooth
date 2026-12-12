export type BotClassification = "HUMAN" | "SEO_BOT" | "AI_BOT";

export type PolicyAction = "ALLOW" | "SHADOW" | "BLOCK" | "CHARGE";

export interface BotRule {
  botPattern: string;
  pathPattern: string;
  action: PolicyAction;
  priceUsd: number;
}

export interface SitePolicy {
  domain: string;
  defaultAction: PolicyAction;
  defaultPriceUsd: number;
  rules: BotRule[];
  updatedAt: string;
}

export interface ClassificationResult {
  classification: BotClassification;
  botName: string;
  layer:
    | "SEO_ALLOWLIST"
    | "SPOOFED_SEO"
    | "CRYPTO_SIGNATURE"
    | "AI_USER_AGENT"
    | "HUMAN_DEFAULT";
  verifiedSignature: boolean;
  spoofedSeo?: boolean;
  clientIp?: string | null;
}

export interface CachedMarkdown {
  url: string;
  title: string;
  byline?: string;
  excerpt?: string;
  markdown: string;
  wordCount: number;
  estimatedTokens: number;
  cachedAt: string;
}

export interface CrawlEvent {
  id: string;
  timestamp: string;
  domain: string;
  path: string;
  userAgent: string;
  botName: string;
  classification: BotClassification;
  actionTaken: PolicyAction;
  statusCode: number;
  priceUsd: number;
  revenueUsd: number;
  missedRevenueUsd: number;
  paymentMethod: "NONE" | "X402" | "PREPAID_FIAT";
  txHash?: string;
  payer?: string;
  network?: string;
  walletKeyHash?: string;
  robotsBypass?: boolean;
  spoofedSeo?: boolean;
  cacheStatus?: "HIT" | "MISS" | "BYPASS";
  latencyMs: number;
}

export interface X402PaymentOption {
  scheme: "exact";
  network: string;
  amount: string;
  asset: string;
  payTo: string;
  maxTimeoutSeconds: number;
  extra: {
    name: string;
    version: string;
    priceUsd: number;
  };
}

export interface X402PaymentRequiredPayload {
  x402Version: 2;
  error?: string;
  resource: {
    url: string;
    description: string;
    mimeType: "text/markdown";
  };
  accepts: X402PaymentOption[];
}

export interface X402PaymentSignaturePayload {
  x402Version: 2;
  accepted: X402PaymentOption;
  payload: {
    signature: string;
    authorization: {
      from: string;
      to: string;
      value: string;
      validAfter: string;
      validBefore: string;
      nonce: string;
    };
  };
}

export interface X402PaymentResponsePayload {
  success: boolean;
  transaction: string;
  network: string;
  payer: string;
  settledAt: string;
}

export interface MarkdownResult {
  title: string;
  byline?: string;
  excerpt?: string;
  markdown: string;
  wordCount: number;
  estimatedTokens: number;
}

export interface X402Config {
  network?: string;
  payToAddress?: string;
  usdcAssetAddress?: string;
  facilitatorUrl?: string;
  defaultPriceUsd?: number;
}

export interface PolicyStore {
  readonly mode: "redis" | "memory" | "hybrid";
  getPolicy(domain: string): Promise<SitePolicy | null>;
  setPolicy(domain: string, policy: SitePolicy): Promise<void>;
  getCachedMarkdown(urlHash: string): Promise<CachedMarkdown | null>;
  setCachedMarkdown(
    urlHash: string,
    entry: CachedMarkdown,
    ttlSeconds?: number,
  ): Promise<void>;
  recordCrawlEvent(event: CrawlEvent): Promise<void>;
  listCrawlEvents(limit?: number): Promise<CrawlEvent[]>;
  /**
   * Atomically claims a payment nonce for replay protection.
   * Returns `true` if the nonce is fresh and was recorded, or `false` if already used.
   */
  consumePaymentNonce(nonce: string, ttlSeconds?: number): Promise<boolean>;
  /** Sets or updates a prepaid agent wallet balance (in micro-USD, 1 USD = 1_000_000). */
  setWalletBalance(apiKeyHash: string, balanceMicroUsd: number): Promise<void>;
  /** Credits (increments) a prepaid agent wallet balance in micro-USD. */
  creditPrepaidWallet(apiKeyHash: string, amountMicroUsd: number): Promise<number>;
  /** Atomically deducts `costMicroUsd` if balance >= cost; prevents overdraft under concurrency. */
  debitPrepaidWallet(
    apiKeyHash: string,
    costMicroUsd: number,
  ): Promise<{ ok: boolean; remainingMicroUsd: number }>;
}
