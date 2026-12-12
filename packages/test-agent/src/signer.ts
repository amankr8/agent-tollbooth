import { randomBytes } from "node:crypto";
import {
  buildEip3009TypedData,
  decodeBase64Json,
  encodeBase64Json,
  type X402PaymentRequiredPayload,
  type X402PaymentResponsePayload,
  type X402PaymentSignaturePayload,
} from "@agent-tollbooth/edge-sdk";
import { isHex, type Hex } from "viem";
import {
  generatePrivateKey,
  privateKeyToAccount,
  type PrivateKeyAccount,
} from "viem/accounts";

export function createAgentAccount(privateKey?: string): {
  account: PrivateKeyAccount;
  ephemeral: boolean;
} {
  const envKey = privateKey ?? process.env.AGENT_PRIVATE_KEY;
  if (envKey && isHex(envKey) && envKey.length === 66) {
    return { account: privateKeyToAccount(envKey), ephemeral: false };
  }
  return { account: privateKeyToAccount(generatePrivateKey()), ephemeral: true };
}

export function decodePaymentRequiredHeader(
  headerValue: string,
): X402PaymentRequiredPayload {
  return decodeBase64Json<X402PaymentRequiredPayload>(headerValue);
}

export function decodePaymentResponseHeader(
  headerValue: string,
): X402PaymentResponsePayload {
  return decodeBase64Json<X402PaymentResponsePayload>(headerValue);
}

/**
 * Constructs and signs a real EIP-712 / EIP-3009 TransferWithAuthorization payload
 * using viem for the first accepted payment option in the 402 challenge.
 */
export async function buildSignedPaymentSignature(
  challenge: X402PaymentRequiredPayload,
  account: PrivateKeyAccount,
): Promise<string> {
  const accepted = challenge.accepts[0];
  if (!accepted) {
    throw new Error("402 challenge contains no accepted payment options");
  }

  const now = Math.floor(Date.now() / 1000);
  const nonce = `0x${randomBytes(32).toString("hex")}` as Hex;

  const authorization = {
    from: account.address,
    to: accepted.payTo,
    value: accepted.amount,
    validAfter: String(now - 30),
    validBefore: String(now + accepted.maxTimeoutSeconds),
    nonce,
  };

  const typedData = buildEip3009TypedData(accepted, authorization);
  const signature = await account.signTypedData({
    domain: typedData.domain,
    types: typedData.types,
    primaryType: typedData.primaryType,
    message: typedData.message,
  });

  const payload: X402PaymentSignaturePayload = {
    x402Version: 2,
    accepted,
    payload: {
      signature,
      authorization,
    },
  };

  return encodeBase64Json(payload);
}

/**
 * Signs an authorization claiming `claimedAccount.address` as `from`
 * using a different private key, to verify cryptographic forgery rejection.
 */
export async function buildForgedPaymentSignature(
  challenge: X402PaymentRequiredPayload,
  claimedAccount: PrivateKeyAccount,
): Promise<string> {
  const accepted = challenge.accepts[0];
  if (!accepted) {
    throw new Error("402 challenge contains no accepted payment options");
  }

  const impostor = privateKeyToAccount(generatePrivateKey());
  const now = Math.floor(Date.now() / 1000);
  const nonce = `0x${randomBytes(32).toString("hex")}` as Hex;

  const authorization = {
    from: claimedAccount.address,
    to: accepted.payTo,
    value: accepted.amount,
    validAfter: String(now - 30),
    validBefore: String(now + accepted.maxTimeoutSeconds),
    nonce,
  };

  const typedData = buildEip3009TypedData(accepted, authorization);
  const signature = await impostor.signTypedData({
    domain: typedData.domain,
    types: typedData.types,
    primaryType: typedData.primaryType,
    message: typedData.message,
  });

  const payload: X402PaymentSignaturePayload = {
    x402Version: 2,
    accepted,
    payload: {
      signature,
      authorization,
    },
  };

  return encodeBase64Json(payload);
}
