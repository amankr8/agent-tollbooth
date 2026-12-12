import type {
  X402Config,
  X402PaymentOption,
  X402PaymentRequiredPayload,
  X402PaymentResponsePayload,
  X402PaymentSignaturePayload,
} from "./types";

export const DEFAULT_X402_NETWORK = "eip155:84532"; // Base Sepolia
export const DEFAULT_USDC_BASE_SEPOLIA =
  "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
export const DEFAULT_PAY_TO_ADDRESS =
  "0x71C7656EC7ab88b098defB751B7401B5f6d8976F";

export function encodeBase64Json(value: unknown): string {
  const json = JSON.stringify(value);
  const bytes = new TextEncoder().encode(json);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

export function decodeBase64Json<T>(encoded: string): T {
  const binary = atob(encoded.trim());
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const json = new TextDecoder().decode(bytes);
  return JSON.parse(json) as T;
}

/**
 * Converts a USD price (e.g. 0.005) to 6-decimal USDC atomic units ("5000").
 */
export function usdToUsdcAtomic(priceUsd: number): string {
  const atomic = Math.round(priceUsd * 1_000_000);
  return String(Math.max(1, atomic));
}

export function buildPaymentOption(
  priceUsd: number,
  config: X402Config = {},
): X402PaymentOption {
  return {
    scheme: "exact",
    network: config.network ?? DEFAULT_X402_NETWORK,
    amount: usdToUsdcAtomic(priceUsd),
    asset: config.usdcAssetAddress ?? DEFAULT_USDC_BASE_SEPOLIA,
    payTo: config.payToAddress ?? DEFAULT_PAY_TO_ADDRESS,
    maxTimeoutSeconds: 60,
    extra: {
      name: "USDC",
      version: "2",
      priceUsd,
    },
  };
}

export function buildPaymentRequiredPayload(
  url: string,
  priceUsd: number,
  config: X402Config = {},
  error?: string,
): X402PaymentRequiredPayload {
  return {
    x402Version: 2,
    ...(error ? { error } : {}),
    resource: {
      url,
      description: "Clean Markdown extraction via Agent Tollbooth",
      mimeType: "text/markdown",
    },
    accepts: [buildPaymentOption(priceUsd, config)],
  };
}

export function create402Response(
  url: string,
  priceUsd: number,
  config: X402Config = {},
  error?: string,
): Response {
  const challenge = buildPaymentRequiredPayload(url, priceUsd, config, error);
  const encodedChallenge = encodeBase64Json(challenge);

  return new Response(
    JSON.stringify(
      {
        error: error ?? "Payment required to access clean Markdown representation",
        protocol: "x402-v2",
        priceUsd,
        paymentRequired: challenge,
      },
      null,
      2,
    ),
    {
      status: 402,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "PAYMENT-REQUIRED": encodedChallenge,
        "X-Prepaid-Realm":
          'Bearer realm="agent-tollbooth", error="payment_required"',
        "Cache-Control": "no-store",
      },
    },
  );
}

export interface VerificationResult {
  valid: boolean;
  reason?: string;
  receipt?: X402PaymentResponsePayload;
}

async function createDeterministicTxHash(seed: string): Promise<string> {
  const data = new TextEncoder().encode(seed);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hex = Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `0x${hex}`;
}

/**
 * Verifies and settles an x402 v2 PAYMENT-SIGNATURE header.
 * Uses the configured remote facilitator when `config.facilitatorUrl` is provided,
 * or performs local dev EIP-3009 structural validation when running locally.
 */
export async function verifyAndSettleX402Payment(
  paymentSignatureHeader: string,
  requiredOption: X402PaymentOption,
  config: X402Config = {},
): Promise<VerificationResult> {
  let payload: X402PaymentSignaturePayload;
  try {
    payload = decodeBase64Json<X402PaymentSignaturePayload>(
      paymentSignatureHeader,
    );
  } catch {
    return { valid: false, reason: "Invalid Base64 JSON in PAYMENT-SIGNATURE" };
  }

  if (payload.x402Version !== 2) {
    return { valid: false, reason: "Unsupported x402Version (expected 2)" };
  }

  if (!payload.accepted || !payload.payload?.authorization || !payload.payload?.signature) {
    return { valid: false, reason: "Malformed x402 payment payload" };
  }

  const auth = payload.payload.authorization;
  if (payload.accepted.network !== requiredOption.network) {
    return {
      valid: false,
      reason: `Network mismatch: expected ${requiredOption.network}`,
    };
  }

  if (auth.to.toLowerCase() !== requiredOption.payTo.toLowerCase()) {
    return { valid: false, reason: "Recipient payTo address mismatch" };
  }

  try {
    if (BigInt(auth.value) < BigInt(requiredOption.amount)) {
      return { valid: false, reason: "Authorized payment amount is insufficient" };
    }
  } catch {
    return { valid: false, reason: "Invalid authorization value" };
  }

  const validBefore = Number(auth.validBefore);
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(validBefore) || validBefore <= nowSeconds) {
    return { valid: false, reason: "Payment authorization has expired" };
  }

  if (!/^0x[a-fA-F0-9]{64,}$/.test(payload.payload.signature)) {
    return { valid: false, reason: "Invalid cryptographic signature format" };
  }

  if (config.facilitatorUrl) {
    const baseUrl = config.facilitatorUrl.replace(/\/$/, "");
    const verifyRes = await fetch(`${baseUrl}/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        x402Version: 2,
        paymentPayload: payload,
        paymentRequirements: requiredOption,
      }),
    });
    if (!verifyRes.ok) {
      return { valid: false, reason: `Facilitator verify HTTP ${verifyRes.status}` };
    }
    const verifyJson = (await verifyRes.json()) as {
      isValid?: boolean;
      invalidReason?: string;
    };
    if (!verifyJson.isValid) {
      return {
        valid: false,
        reason: verifyJson.invalidReason ?? "Facilitator rejected signature",
      };
    }

    const settleRes = await fetch(`${baseUrl}/settle`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        x402Version: 2,
        paymentPayload: payload,
        paymentRequirements: requiredOption,
      }),
    });
    if (!settleRes.ok) {
      return { valid: false, reason: `Facilitator settle HTTP ${settleRes.status}` };
    }
    const settleJson = (await settleRes.json()) as {
      success?: boolean;
      transaction?: string;
      network?: string;
      payer?: string;
      errorReason?: string;
    };
    if (!settleJson.success || !settleJson.transaction) {
      return {
        valid: false,
        reason: settleJson.errorReason ?? "Facilitator settlement failed",
      };
    }

    return {
      valid: true,
      receipt: {
        success: true,
        transaction: settleJson.transaction,
        network: settleJson.network ?? requiredOption.network,
        payer: settleJson.payer ?? auth.from,
        settledAt: new Date().toISOString(),
      },
    };
  }

  // Local dev mode settlement
  const txHash = await createDeterministicTxHash(
    `${auth.from}:${auth.to}:${auth.value}:${auth.nonce}`,
  );

  return {
    valid: true,
    receipt: {
      success: true,
      transaction: txHash,
      network: requiredOption.network,
      payer: auth.from,
      settledAt: new Date().toISOString(),
    },
  };
}
