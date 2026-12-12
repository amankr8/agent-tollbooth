/**
 * Minimal Web-Crypto RFC 9421 (HTTP Message Signatures) verifier for Web Bot Auth.
 * Supports Ed25519 signatures over `@authority`, `@path`, `@method`, and standard headers.
 */

export interface ParsedSignatureInput {
  label: string;
  components: string[];
  paramsRaw: string;
  keyId?: string;
  alg?: string;
  created?: number;
  expires?: number;
}

export interface Rfc9421VerificationResult {
  present: boolean;
  verified: boolean;
  keyId?: string;
  reason?: string;
}

export type PublicKeyResolver = (
  keyId: string,
) => Promise<CryptoKey | Uint8Array | null> | CryptoKey | Uint8Array | null;

export function parseSignatureInput(header: string): ParsedSignatureInput | null {
  // Example: sig1=("@authority" "@path");created=1700000000;expires=1700000300;keyid="agent-1";alg="ed25519"
  const match = /^([a-z0-9_-]+)=(\([^)]*\)(?:;[^\s,]+)*)/i.exec(header.trim());
  if (!match?.[1] || !match[2]) return null;

  const label = match[1];
  const paramsRaw = match[2];
  const compMatch = /^\(([^)]*)\)/.exec(paramsRaw);
  const components = compMatch?.[1]
    ? Array.from(compMatch[1].matchAll(/"([^"]+)"/g), (m) => m[1]!)
    : [];

  const keyId = /;keyid="([^"]+)"/i.exec(paramsRaw)?.[1];
  const alg = /;alg="([^"]+)"/i.exec(paramsRaw)?.[1];
  const createdStr = /;created=(\d+)/i.exec(paramsRaw)?.[1];
  const expiresStr = /;expires=(\d+)/i.exec(paramsRaw)?.[1];

  return {
    label,
    components,
    paramsRaw,
    keyId,
    alg,
    created: createdStr ? Number(createdStr) : undefined,
    expires: expiresStr ? Number(expiresStr) : undefined,
  };
}

export function extractSignatureBytes(
  signatureHeader: string,
  label: string,
): Uint8Array | null {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`${escaped}=:([A-Za-z0-9+/=]+):`).exec(signatureHeader);
  if (!match?.[1]) return null;
  try {
    const bin = atob(match[1]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

export function buildSignatureBase(
  request: Request,
  input: ParsedSignatureInput,
): string {
  const url = new URL(request.url);
  const lines: string[] = [];

  for (const comp of input.components) {
    let value: string;
    switch (comp) {
      case "@authority":
        value = request.headers.get("host") ?? url.host;
        break;
      case "@path":
        value = url.pathname;
        break;
      case "@method":
        value = request.method.toUpperCase();
        break;
      case "@target-uri":
        value = request.url;
        break;
      default:
        value = request.headers.get(comp) ?? "";
        break;
    }
    lines.push(`"${comp}": ${value}`);
  }

  lines.push(`"@signature-params": ${input.paramsRaw}`);
  return lines.join("\n");
}

export async function verifyRfc9421Request(
  request: Request,
  resolvePublicKey?: PublicKeyResolver,
): Promise<Rfc9421VerificationResult> {
  const sigHeader = request.headers.get("signature");
  const sigInputHeader = request.headers.get("signature-input");
  if (!sigHeader || !sigInputHeader) {
    return { present: false, verified: false };
  }

  const parsed = parseSignatureInput(sigInputHeader);
  if (!parsed || !parsed.keyId) {
    return { present: true, verified: false, reason: "Malformed Signature-Input" };
  }

  const now = Math.floor(Date.now() / 1000);
  if (parsed.expires !== undefined && parsed.expires <= now) {
    return {
      present: true,
      verified: false,
      keyId: parsed.keyId,
      reason: "HTTP message signature expired",
    };
  }

  const sigBytes = extractSignatureBytes(sigHeader, parsed.label);
  if (!sigBytes) {
    return {
      present: true,
      verified: false,
      keyId: parsed.keyId,
      reason: "Malformed Signature bytes",
    };
  }

  if (!resolvePublicKey) {
    return {
      present: true,
      verified: false,
      keyId: parsed.keyId,
      reason: "No public key resolver configured",
    };
  }

  const keyOrRaw = await resolvePublicKey(parsed.keyId);
  if (!keyOrRaw) {
    return {
      present: true,
      verified: false,
      keyId: parsed.keyId,
      reason: `Unknown keyid: ${parsed.keyId}`,
    };
  }

  try {
    const cryptoKey =
      keyOrRaw instanceof Uint8Array
        ? await crypto.subtle.importKey(
            "raw",
            keyOrRaw as unknown as BufferSource,
            { name: "Ed25519" },
            false,
            ["verify"],
          )
        : keyOrRaw;

    const baseBytes = new TextEncoder().encode(buildSignatureBase(request, parsed));
    const ok = await crypto.subtle.verify(
      "Ed25519",
      cryptoKey,
      sigBytes as unknown as BufferSource,
      baseBytes,
    );
    return {
      present: true,
      verified: ok,
      keyId: parsed.keyId,
      ...(ok ? {} : { reason: "Ed25519 signature mismatch" }),
    };
  } catch (err) {
    return {
      present: true,
      verified: false,
      keyId: parsed.keyId,
      reason: err instanceof Error ? err.message : "RFC 9421 verification error",
    };
  }
}
