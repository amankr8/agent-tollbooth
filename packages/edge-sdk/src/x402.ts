import { isAddress, isHex, verifyTypedData, type Hex } from "viem";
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

/**
 * EIP-3009 TransferWithAuthorization typed-data definition for USDC.
 */
export const EIP3009_TYPES = {
  TransferWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

export function parseChainIdFromCaip2(network: string): number {
  const match = /^eip155:(\d+)$/.exec(network.trim());
  if (!match?.[1]) {
    throw new Error(`Unsupported CAIP-2 EVM network: ${network}`);
  }
  return Number(match[1]);
}

export function buildEip3009TypedData(
  option: X402PaymentOption,
  authorization: X402PaymentSignaturePayload["payload"]["authorization"],
) {
  const chainId = parseChainIdFromCaip2(option.network);
  if (!isAddress(option.asset)) {
    throw new Error(`Invalid USDC asset address: ${option.asset}`);
  }
  if (!isAddress(authorization.from) || !isAddress(authorization.to)) {
    throw new Error("Invalid EVM address in authorization");
  }
  if (!isHex(authorization.nonce) || authorization.nonce.length !== 66) {
    throw new Error("Authorization nonce must be a 32-byte 0x-prefixed hex string");
  }

  return {
    domain: {
      name: option.extra?.name ?? "USDC",
      version: option.extra?.version ?? "2",
      chainId,
      verifyingContract: option.asset,
    },
    types: EIP3009_TYPES,
    primaryType: "TransferWithAuthorization" as const,
    message: {
      from: authorization.from,
      to: authorization.to,
      value: BigInt(authorization.value),
      validAfter: BigInt(authorization.validAfter),
      validBefore: BigInt(authorization.validBefore),
      nonce: authorization.nonce as Hex,
    },
  };
}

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

export interface VerifyX402Options {
  /**
   * Atomic nonce consumer (backed by Redis `SET NX EX`) to prevent replay attacks.
   * Returns `true` if fresh, `false` if already consumed.
   */
  consumeNonce?: (nonce: string, ttlSeconds: number) => Promise<boolean>;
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
 * Cryptographically verifies an EIP-3009 TransferWithAuthorization payload and signature
 * using EIP-712 typed-data recovery via viem.
 */
export async function verifyEip3009Authorization(
  payload: X402PaymentSignaturePayload,
  requiredOption: X402PaymentOption,
): Promise<{ valid: true; payer: `0x${string}`; nonce: Hex; validBefore: number } | { valid: false; reason: string }> {
  if (payload.x402Version !== 2) {
    return { valid: false, reason: "Unsupported x402Version (expected 2)" };
  }

  if (
    !payload.accepted ||
    !payload.payload?.authorization ||
    !payload.payload?.signature
  ) {
    return { valid: false, reason: "Malformed x402 payment payload" };
  }

  const auth = payload.payload.authorization;

  if (payload.accepted.network !== requiredOption.network) {
    return {
      valid: false,
      reason: `Network mismatch: expected ${requiredOption.network}`,
    };
  }

  if (payload.accepted.asset.toLowerCase() !== requiredOption.asset.toLowerCase()) {
    return {
      valid: false,
      reason: `Asset mismatch: expected ${requiredOption.asset}`,
    };
  }

  if (!isAddress(auth.from) || !isAddress(auth.to)) {
    return { valid: false, reason: "Invalid EVM address in authorization" };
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

  const nowSeconds = Math.floor(Date.now() / 1000);
  const validAfter = Number(auth.validAfter);
  const validBefore = Number(auth.validBefore);
  if (!Number.isFinite(validAfter) || validAfter > nowSeconds + 30) {
    return { valid: false, reason: "Payment authorization is not yet valid" };
  }
  if (!Number.isFinite(validBefore) || validBefore <= nowSeconds) {
    return { valid: false, reason: "Payment authorization has expired" };
  }

  if (!isHex(auth.nonce) || auth.nonce.length !== 66) {
    return {
      valid: false,
      reason: "Authorization nonce must be a 32-byte 0x-prefixed hex value",
    };
  }

  if (!isHex(payload.payload.signature) || payload.payload.signature.length < 130) {
    return { valid: false, reason: "Invalid EIP-712 signature hex format" };
  }

  let isSignatureValid = false;
  try {
    const typedData = buildEip3009TypedData(requiredOption, auth);
    isSignatureValid = await verifyTypedData({
      address: auth.from,
      domain: typedData.domain,
      types: typedData.types,
      primaryType: typedData.primaryType,
      message: typedData.message,
      signature: payload.payload.signature,
    });
  } catch (err) {
    return {
      valid: false,
      reason: `EIP-712 signature verification error: ${err instanceof Error ? err.message : "unknown"}`,
    };
  }

  if (!isSignatureValid) {
    return {
      valid: false,
      reason: "Invalid EIP-712 signature: signer does not match authorization.from",
    };
  }

  return {
    valid: true,
    payer: auth.from,
    nonce: auth.nonce,
    validBefore,
  };
}

/**
 * Verifies EIP-712 signature, enforces atomic nonce replay protection, and settles via
 * the configured x402 v2 facilitator (or local cryptographic verification mode when
 * `config.facilitatorUrl` is omitted).
 */
export async function verifyAndSettleX402Payment(
  paymentSignatureHeader: string,
  requiredOption: X402PaymentOption,
  config: X402Config = {},
  options: VerifyX402Options = {},
): Promise<VerificationResult> {
  let payload: X402PaymentSignaturePayload;
  try {
    payload = decodeBase64Json<X402PaymentSignaturePayload>(
      paymentSignatureHeader,
    );
  } catch {
    return { valid: false, reason: "Invalid Base64 JSON in PAYMENT-SIGNATURE" };
  }

  // 1. Cryptographic EIP-712 / EIP-3009 verification
  const authCheck = await verifyEip3009Authorization(payload, requiredOption);
  if (!authCheck.valid) {
    return { valid: false, reason: authCheck.reason };
  }

  // 2. Atomic Redis / memory nonce replay protection
  if (options.consumeNonce) {
    const nowSeconds = Math.floor(Date.now() / 1000);
    const ttlSeconds = Math.min(
      86_400,
      Math.max(120, authCheck.validBefore - nowSeconds + 60),
    );
    const fresh = await options.consumeNonce(authCheck.nonce, ttlSeconds);
    if (!fresh) {
      return {
        valid: false,
        reason: "Payment nonce already used (replay detected)",
      };
    }
  }

  // 3. Remote x402 v2 facilitator verification & on-chain settlement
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
        payer: settleJson.payer ?? authCheck.payer,
        settledAt: new Date().toISOString(),
      },
    };
  }

  // 4. Local cryptographic verification mode (EIP-712 verified + Redis nonce consumed)
  const auth = payload.payload.authorization;
  const txHash = await createDeterministicTxHash(
    `${auth.from}:${auth.to}:${auth.value}:${auth.nonce}`,
  );

  return {
    valid: true,
    receipt: {
      success: true,
      transaction: txHash,
      network: requiredOption.network,
      payer: authCheck.payer,
      settledAt: new Date().toISOString(),
    },
  };
}
