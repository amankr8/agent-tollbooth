import { createHash, randomBytes } from "node:crypto";
import {
  decodeBase64Json,
  encodeBase64Json,
  type X402PaymentRequiredPayload,
  type X402PaymentResponsePayload,
  type X402PaymentSignaturePayload,
} from "@agent-tollbooth/edge-sdk";

export const DEFAULT_AGENT_WALLET =
  "0xA9F2D4927a92c4C1D42d3A17E90F5D6B2A149E31";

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
 * Constructs and signs an x402 v2 EIP-3009 TransferWithAuthorization payload
 * for the first accepted payment option in the 402 challenge.
 */
export function buildSignedPaymentSignature(
  challenge: X402PaymentRequiredPayload,
  payerAddress = DEFAULT_AGENT_WALLET,
): string {
  const accepted = challenge.accepts[0];
  if (!accepted) {
    throw new Error("402 challenge contains no accepted payment options");
  }

  const now = Math.floor(Date.now() / 1000);
  const nonce = `0x${randomBytes(32).toString("hex")}`;

  const authorization = {
    from: payerAddress,
    to: accepted.payTo,
    value: accepted.amount,
    validAfter: String(now - 30),
    validBefore: String(now + accepted.maxTimeoutSeconds),
    nonce,
  };

  // Deterministic 65-byte ECDSA-shaped testnet signature for local facilitator verification
  const digest = createHash("sha256")
    .update(JSON.stringify({ accepted, authorization }))
    .digest("hex");
  const digest2 = createHash("sha256")
    .update(`sig:${digest}`)
    .digest("hex");
  const signature = `0x${digest}${digest2}1b`;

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
