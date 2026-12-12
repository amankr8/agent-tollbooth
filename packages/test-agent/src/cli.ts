#!/usr/bin/env node
import {
  buildSignedPaymentSignature,
  decodePaymentRequiredHeader,
  decodePaymentResponseHeader,
} from "./signer";

function parseArgs(argv: string[]) {
  let url = "http://localhost:3000/blog/sourdough-guide";
  let ua = "ClaudeBot/1.0 (+https://www.anthropic.com/claudebot)";
  let verify = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--verify") {
      verify = true;
    } else if (arg === "--url" && argv[i + 1]) {
      url = argv[++i]!;
    } else if (arg === "--ua" && argv[i + 1]) {
      ua = argv[++i]!;
    }
  }

  return { url, ua, verify };
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function runVerificationSuite(targetUrl: string) {
  console.log(`\n=== Agent Tollbooth End-to-End Verification ===`);
  console.log(`Target URL: ${targetUrl}\n`);

  // 1. Standard Browser User-Agent -> 200 OK HTML
  const browserRes = await fetch(targetUrl, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
    },
  });
  const browserContentType = browserRes.headers.get("content-type") ?? "";
  const browserHtml = await browserRes.text();
  assert(
    browserRes.status === 200,
    `Expected Browser 200, got ${browserRes.status}`,
  );
  assert(
    browserContentType.includes("text/html"),
    `Expected Browser text/html, got ${browserContentType}`,
  );
  assert(
    browserHtml.includes("The Science of High-Hydration Sourdough"),
    "Browser HTML missing article heading",
  );
  console.log(
    `[PASS] 1. Human Browser UA -> ${browserRes.status} (${browserContentType})`,
  );

  // 2. Googlebot SEO Allowlist -> 200 OK HTML
  const googleRes = await fetch(targetUrl, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    },
  });
  const googleContentType = googleRes.headers.get("content-type") ?? "";
  await googleRes.text();
  assert(
    googleRes.status === 200,
    `Expected Googlebot 200, got ${googleRes.status}`,
  );
  assert(
    googleContentType.includes("text/html"),
    `Expected Googlebot text/html, got ${googleContentType}`,
  );
  console.log(
    `[PASS] 2. Googlebot SEO UA -> ${googleRes.status} (${googleContentType})`,
  );

  // 3. Unpaid ClaudeBot / GPTBot -> 402 Payment Required + x402 v2 headers
  const unpaidRes = await fetch(targetUrl, {
    headers: {
      "User-Agent": "ClaudeBot/1.0 (+https://www.anthropic.com/claudebot)",
    },
  });
  const paymentRequiredHeader = unpaidRes.headers.get("payment-required");
  const prepaidRealmHeader = unpaidRes.headers.get("x-prepaid-realm");
  assert(
    unpaidRes.status === 402,
    `Expected unpaid ClaudeBot 402, got ${unpaidRes.status}`,
  );
  assert(
    Boolean(paymentRequiredHeader),
    "Missing PAYMENT-REQUIRED header on 402 response",
  );
  assert(
    Boolean(prepaidRealmHeader),
    "Missing X-Prepaid-Realm header on 402 response",
  );

  const challenge = decodePaymentRequiredHeader(paymentRequiredHeader!);
  assert(challenge.x402Version === 2, "Expected x402Version === 2");
  assert(
    challenge.accepts[0]?.network === "eip155:84532",
    `Expected Base Sepolia eip155:84532, got ${challenge.accepts[0]?.network}`,
  );
  console.log(
    `[PASS] 3. Unpaid ClaudeBot -> 402 Payment Required (network=${challenge.accepts[0]?.network}, amount=${challenge.accepts[0]?.amount} atomic USDC)`,
  );

  // Also check GPTBot receives 402
  const gptUnpaidRes = await fetch(targetUrl, {
    headers: { "User-Agent": "GPTBot/1.2 (+https://openai.com/gptbot)" },
  });
  assert(
    gptUnpaidRes.status === 402,
    `Expected unpaid GPTBot 402, got ${gptUnpaidRes.status}`,
  );
  console.log(`[PASS] 3b. Unpaid GPTBot -> 402 Payment Required`);

  // 4. Paid ClaudeBot retry with PAYMENT-SIGNATURE -> 200 OK Clean Markdown + PAYMENT-RESPONSE
  const paymentSignature = buildSignedPaymentSignature(challenge);
  const paidRes = await fetch(targetUrl, {
    headers: {
      "User-Agent": "ClaudeBot/1.0 (+https://www.anthropic.com/claudebot)",
      "PAYMENT-SIGNATURE": paymentSignature,
    },
  });
  const paidContentType = paidRes.headers.get("content-type") ?? "";
  const paymentResponseHeader = paidRes.headers.get("payment-response");
  const cacheHeader1 = paidRes.headers.get("x-tollbooth-cache");
  const markdown = await paidRes.text();

  assert(
    paidRes.status === 200,
    `Expected paid retry 200, got ${paidRes.status}`,
  );
  assert(
    paidContentType.includes("text/markdown"),
    `Expected text/markdown, got ${paidContentType}`,
  );
  assert(
    Boolean(paymentResponseHeader),
    "Missing PAYMENT-RESPONSE receipt header on paid 200 response",
  );
  const receipt = decodePaymentResponseHeader(paymentResponseHeader!);
  assert(receipt.success === true, "Expected receipt.success === true");
  assert(
    receipt.transaction.startsWith("0x"),
    "Expected receipt transaction hash",
  );
  assert(
    markdown.includes("# The Science of High-Hydration Sourdough"),
    "Markdown missing article H1 title",
  );
  assert(
    markdown.includes("Baker's Percentage Formula"),
    "Markdown missing article section content",
  );
  assert(
    !markdown.includes("COOKIE_BANNER_BOILERPLATE"),
    "Markdown leaked cookie banner boilerplate",
  );
  assert(
    !markdown.includes("AD_SIDEBAR_BOILERPLATE"),
    "Markdown leaked ad sidebar boilerplate",
  );
  assert(
    !markdown.includes("FOOTER_BOILERPLATE"),
    "Markdown leaked footer boilerplate",
  );

  console.log(
    `[PASS] 4. Paid ClaudeBot retry -> 200 OK (${paidContentType}, cache=${cacheHeader1}, tx=${receipt.transaction.slice(0, 14)}...)`,
  );

  // 5. Repeat paid fetch verifies Markdown cache HIT
  const paymentSignature2 = buildSignedPaymentSignature(challenge);
  const cachedRes = await fetch(targetUrl, {
    headers: {
      "User-Agent": "ClaudeBot/1.0 (+https://www.anthropic.com/claudebot)",
      "PAYMENT-SIGNATURE": paymentSignature2,
    },
  });
  const cacheHeader2 = cachedRes.headers.get("x-tollbooth-cache");
  assert(cachedRes.status === 200, "Expected cached paid fetch 200");
  assert(
    cacheHeader2 === "HIT",
    `Expected second fetch X-Tollbooth-Cache=HIT, got ${cacheHeader2}`,
  );
  console.log(
    `[PASS] 5. Repeat Paid ClaudeBot fetch -> 200 OK (cache=${cacheHeader2})`,
  );

  console.log(`\n--- Sample Clean Markdown Output (first 450 chars) ---`);
  console.log(markdown.slice(0, 450));
  console.log(`------------------------------------------------------`);
  console.log(`\nAll verification checks passed!\n`);
}

async function runSingleFetch(targetUrl: string, userAgent: string) {
  console.log(`Fetching ${targetUrl} as "${userAgent}"...`);
  const initialRes = await fetch(targetUrl, {
    headers: { "User-Agent": userAgent },
  });

  if (initialRes.status !== 402) {
    console.log(
      `Status: ${initialRes.status} (${initialRes.headers.get("content-type")})`,
    );
    const body = await initialRes.text();
    console.log(body.slice(0, 800));
    return;
  }

  const paymentRequired = initialRes.headers.get("payment-required");
  if (!paymentRequired) {
    throw new Error("Received 402 without PAYMENT-REQUIRED header");
  }

  const challenge = decodePaymentRequiredHeader(paymentRequired);
  console.log(
    `Received HTTP 402 challenge: network=${challenge.accepts[0]?.network}, amount=${challenge.accepts[0]?.amount} atomic USDC`,
  );

  const signature = buildSignedPaymentSignature(challenge);
  const paidRes = await fetch(targetUrl, {
    headers: {
      "User-Agent": userAgent,
      "PAYMENT-SIGNATURE": signature,
    },
  });

  console.log(
    `Paid retry status: ${paidRes.status} (${paidRes.headers.get("content-type")})`,
  );
  const receiptHeader = paidRes.headers.get("payment-response");
  if (receiptHeader) {
    const receipt = decodePaymentResponseHeader(receiptHeader);
    console.log(`Receipt tx: ${receipt.transaction}`);
  }
  const markdown = await paidRes.text();
  console.log("\n" + markdown);
}

async function main() {
  const { url, ua, verify } = parseArgs(process.argv.slice(2));
  if (verify) {
    await runVerificationSuite(url);
  } else {
    await runSingleFetch(url, ua);
  }
}

main().catch((err) => {
  console.error("\n[FAIL]", err instanceof Error ? err.message : err);
  process.exit(1);
});
