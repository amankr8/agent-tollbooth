import {
  extractClientIp,
  isLoopbackOrPrivateIp,
  isVerifiedSeoBotIp,
} from "./ip-ranges";
import { verifyRfc9421Request, type PublicKeyResolver } from "./rfc9421";
import type { ClassificationResult } from "./types";

const SEO_ALLOWLIST: Array<{ name: string; pattern: RegExp }> = [
  { name: "Googlebot", pattern: /googlebot/i },
  { name: "Google-InspectionTool", pattern: /google-inspectiontool/i },
  { name: "Bingbot", pattern: /bingbot/i },
  { name: "Applebot", pattern: /applebot/i },
];

const AI_CRAWLERS: Array<{ name: string; pattern: RegExp }> = [
  { name: "ClaudeBot", pattern: /claudebot/i },
  { name: "Claude-Web", pattern: /claude-web/i },
  { name: "anthropic-ai", pattern: /anthropic-ai/i },
  { name: "GPTBot", pattern: /gptbot/i },
  { name: "OAI-SearchBot", pattern: /oai-searchbot/i },
  { name: "ChatGPT-User", pattern: /chatgpt-user/i },
  { name: "PerplexityBot", pattern: /perplexitybot/i },
  { name: "Perplexity-User", pattern: /perplexity-user/i },
  { name: "CCBot", pattern: /ccbot/i },
  { name: "Bytespider", pattern: /bytespider/i },
  { name: "Google-Extended", pattern: /google-extended/i },
  { name: "Meta-ExternalAgent", pattern: /meta-externalagent/i },
  { name: "Amazonbot", pattern: /amazonbot/i },
];

export interface ClassifierOptions {
  /** Optional custom RFC 9421 / Web Bot Auth HTTP Message Signature verifier hook. */
  verifyWebBotSignature?: (request: Request) => Promise<boolean> | boolean;
  /** Optional Ed25519 public key resolver for built-in RFC 9421 verification. */
  resolveRfc9421PublicKey?: PublicKeyResolver;
  /**
   * When true, Googlebot/Bingbot UAs must always present a verified public CIDR IP
   * (even when no proxy IP header is present). Defaults to false so localhost dev works,
   * while any non-Google/non-Bing public IP claiming Googlebot/Bingbot is always flagged as spoofed.
   */
  strictSeoIpVerification?: boolean;
}

/**
 * Classifies incoming HTTP requests across three layers:
 * 1. Verified SEO allowlist (`Googlebot`, `Bingbot`, etc.) with IP CIDR anti-spoofing
 * 2. Cryptographic HTTP Message Signature headers (RFC 9421 Web Bot Auth)
 * 3. Known AI crawler User-Agent signatures
 */
export async function classifyRequest(
  request: Request,
  options: ClassifierOptions = {},
): Promise<ClassificationResult> {
  const userAgent = request.headers.get("user-agent") ?? "";
  const clientIp = extractClientIp(request);

  // Layer 1: SEO Allowlist with IP CIDR anti-spoofing
  for (const seo of SEO_ALLOWLIST) {
    if (seo.pattern.test(userAgent)) {
      const hasPublicIp = Boolean(clientIp && !isLoopbackOrPrivateIp(clientIp));
      if (hasPublicIp && clientIp && !isVerifiedSeoBotIp(seo.name, clientIp)) {
        return {
          classification: "AI_BOT",
          botName: `Spoofed-${seo.name}`,
          layer: "SPOOFED_SEO",
          verifiedSignature: false,
          spoofedSeo: true,
          clientIp,
        };
      }
      if (options.strictSeoIpVerification && !hasPublicIp) {
        return {
          classification: "AI_BOT",
          botName: `Spoofed-${seo.name}`,
          layer: "SPOOFED_SEO",
          verifiedSignature: false,
          spoofedSeo: true,
          clientIp,
        };
      }
      return {
        classification: "SEO_BOT",
        botName: seo.name,
        layer: "SEO_ALLOWLIST",
        verifiedSignature: false,
        spoofedSeo: false,
        clientIp,
      };
    }
  }

  // Layer 2: Cryptographic Identity (RFC 9421 Web Bot Auth)
  let verifiedSignature = false;
  let signedKeyId: string | undefined;

  if (options.verifyWebBotSignature) {
    verifiedSignature = await options.verifyWebBotSignature(request);
  } else {
    const rfc9421 = await verifyRfc9421Request(
      request,
      options.resolveRfc9421PublicKey,
    );
    verifiedSignature = rfc9421.verified;
    signedKeyId = rfc9421.keyId;
  }

  // Layer 3: Known AI Crawlers
  for (const bot of AI_CRAWLERS) {
    if (bot.pattern.test(userAgent)) {
      return {
        classification: "AI_BOT",
        botName: bot.name,
        layer: verifiedSignature ? "CRYPTO_SIGNATURE" : "AI_USER_AGENT",
        verifiedSignature,
        clientIp,
      };
    }
  }

  if (verifiedSignature) {
    return {
      classification: "AI_BOT",
      botName: signedKeyId ? `SignedAgent:${signedKeyId}` : "SignedAgent",
      layer: "CRYPTO_SIGNATURE",
      verifiedSignature: true,
      clientIp,
    };
  }

  return {
    classification: "HUMAN",
    botName: "Human/Browser",
    layer: "HUMAN_DEFAULT",
    verifiedSignature: false,
    clientIp,
  };
}

export const KNOWN_BOT_NAMES = [
  "Googlebot",
  "Bingbot",
  "ClaudeBot",
  "GPTBot",
  "OAI-SearchBot",
  "PerplexityBot",
  "CCBot",
] as const;
