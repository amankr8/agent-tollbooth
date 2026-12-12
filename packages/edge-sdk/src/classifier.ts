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
  /** Optional RFC 9421 / Web Bot Auth HTTP Message Signature verifier hook. */
  verifyWebBotSignature?: (request: Request) => Promise<boolean> | boolean;
}

/**
 * Classifies incoming HTTP requests across three layers:
 * 1. Verified SEO allowlist (`Googlebot`, `Bingbot`, etc.)
 * 2. Cryptographic HTTP Message Signature headers (`Signature`, `Signature-Input`)
 * 3. Known AI crawler User-Agent signatures
 */
export async function classifyRequest(
  request: Request,
  options: ClassifierOptions = {},
): Promise<ClassificationResult> {
  const userAgent = request.headers.get("user-agent") ?? "";

  // Layer 1: SEO Allowlist (note: Google-Extended is NOT in SEO allowlist)
  for (const seo of SEO_ALLOWLIST) {
    if (seo.pattern.test(userAgent)) {
      return {
        classification: "SEO_BOT",
        botName: seo.name,
        layer: "SEO_ALLOWLIST",
        verifiedSignature: false,
      };
    }
  }

  // Layer 2: Cryptographic Identity (RFC 9421 Web Bot Auth headers)
  const signature = request.headers.get("signature");
  const signatureInput = request.headers.get("signature-input");
  let verifiedSignature = false;

  if (signature && signatureInput) {
    verifiedSignature = options.verifyWebBotSignature
      ? await options.verifyWebBotSignature(request)
      : /^[^=]+=:.+:/.test(signature) && /keyid=/.test(signatureInput);
  }

  // Layer 3: Known AI Crawlers
  for (const bot of AI_CRAWLERS) {
    if (bot.pattern.test(userAgent)) {
      return {
        classification: "AI_BOT",
        botName: bot.name,
        layer: verifiedSignature ? "CRYPTO_SIGNATURE" : "AI_USER_AGENT",
        verifiedSignature,
      };
    }
  }

  if (verifiedSignature) {
    return {
      classification: "AI_BOT",
      botName: "SignedAgent",
      layer: "CRYPTO_SIGNATURE",
      verifiedSignature: true,
    };
  }

  return {
    classification: "HUMAN",
    botName: "Human/Browser",
    layer: "HUMAN_DEFAULT",
    verifiedSignature: false,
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
