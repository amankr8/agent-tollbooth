/**
 * Official published IPv4 CIDR ranges for verified SEO crawlers.
 * Used to detect scrapers spoofing Googlebot or Bingbot User-Agent headers.
 */
export const GOOGLEBOT_IPV4_CIDRS: readonly string[] = [
  "66.249.64.0/19",
  "64.233.160.0/19",
  "72.14.192.0/18",
  "209.85.128.0/17",
  "216.239.32.0/19",
  "192.178.4.0/22",
  "34.100.182.96/28",
  "34.101.50.144/28",
  "34.155.98.32/28",
];

export const BINGBOT_IPV4_CIDRS: readonly string[] = [
  "40.77.167.0/24",
  "40.77.188.0/22",
  "157.55.39.0/24",
  "207.46.13.0/24",
  "52.167.144.0/24",
  "13.66.139.0/24",
  "13.66.144.0/24",
  "20.15.133.160/27",
];

const PRIVATE_OR_LOOPBACK_IPV4_CIDRS: readonly string[] = [
  "127.0.0.0/8",
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
];

function parseIpv4ToUint32(ip: string): number | null {
  const cleaned = ip.trim().replace(/^::ffff:/i, "");
  const parts = cleaned.split(".");
  if (parts.length !== 4) return null;
  let result = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const num = Number(part);
    if (num < 0 || num > 255) return null;
    result = ((result << 8) | num) >>> 0;
  }
  return result;
}

export function isIpv4InCidr(ip: string, cidr: string): boolean {
  const [networkStr, prefixStr] = cidr.split("/");
  if (!networkStr || !prefixStr) return false;
  const ipNum = parseIpv4ToUint32(ip);
  const netNum = parseIpv4ToUint32(networkStr);
  const prefix = Number(prefixStr);
  if (ipNum === null || netNum === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
    return false;
  }
  if (prefix === 0) return true;
  const mask = (0xffffffff << (32 - prefix)) >>> 0;
  return (ipNum & mask) === (netNum & mask);
}

export function isIpInAnyCidr(ip: string, cidrs: readonly string[]): boolean {
  return cidrs.some((cidr) => isIpv4InCidr(ip, cidr));
}

export function isLoopbackOrPrivateIp(ip: string): boolean {
  const trimmed = ip.trim().toLowerCase();
  if (trimmed === "::1" || trimmed === "localhost") return true;
  return isIpInAnyCidr(trimmed, PRIVATE_OR_LOOPBACK_IPV4_CIDRS);
}

/**
 * Extracts the originating client IP from standard proxy headers.
 */
export function extractClientIp(request: Request): string | null {
  const cfIp = request.headers.get("cf-connecting-ip");
  if (cfIp?.trim()) return cfIp.trim();

  const realIp = request.headers.get("x-real-ip");
  if (realIp?.trim()) return realIp.trim();

  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) {
    const first = forwardedFor.split(",")[0]?.trim();
    if (first) return first;
  }

  return null;
}

export function isVerifiedSeoBotIp(botName: string, ip: string): boolean {
  const lower = botName.toLowerCase();
  if (lower.includes("google")) {
    return isIpInAnyCidr(ip, GOOGLEBOT_IPV4_CIDRS);
  }
  if (lower.includes("bing")) {
    return isIpInAnyCidr(ip, BINGBOT_IPV4_CIDRS);
  }
  return true;
}
