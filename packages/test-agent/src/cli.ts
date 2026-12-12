#!/usr/bin/env node
import {
  buildForgedPaymentSignature,
  buildSignedPaymentSignature,
  createAgentAccount,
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
  const { account, ephemeral } = createAgentAccount();

  console.log(`\n=== Agent Tollbooth End-to-End Verification ===`);
  console.log(`Target URL: ${targetUrl}`);
  console.log(
    `Signer: ${account.address} (${ephemeral ? "ephemeral viem EIP-712 key" : "AGENT_PRIVATE_KEY"})\n`,
  );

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

  // 2. Googlebot SEO Allowlist vs Anti-Spoofing check
  const parsedTarget = new URL(targetUrl);
  const isLocalHost =
    parsedTarget.hostname === "localhost" ||
    parsedTarget.hostname === "127.0.0.1";

  if (isLocalHost) {
    // On localhost, we can simulate an official Googlebot CIDR IP via X-Forwarded-For
    const googleRes = await fetch(targetUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        "X-Forwarded-For": "66.249.66.1",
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
      `[PASS] 2. Verified Googlebot (66.249.66.1) -> ${googleRes.status} (${googleContentType})`,
    );

    // 2b. Spoofed Googlebot UA from non-Google IP -> 402 Payment Required
    const spoofedGoogleRes = await fetch(targetUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        "X-Forwarded-For": "203.0.113.42",
      },
    });
    assert(
      spoofedGoogleRes.status === 402,
      `Expected spoofed Googlebot 402, got ${spoofedGoogleRes.status}`,
    );
    console.log(
      `[PASS] 2b. Spoofed Googlebot (203.0.113.42) -> 402 Blocked from free bypass`,
    );
  } else {
    // On a live remote host (e.g. Vercel), the edge proxy sets the real client IP,
    // so sending Googlebot UA from a non-Google IP must be blocked with 402.
    const spoofedRemoteRes = await fetch(targetUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      },
    });
    assert(
      spoofedRemoteRes.status === 402,
      `Expected remote spoofed Googlebot 402, got ${spoofedRemoteRes.status}`,
    );
    console.log(
      `[PASS] 2. Spoofed Googlebot from non-Google IP -> 402 Blocked by live CIDR check`,
    );
  }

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

  // 4. Forged EIP-712 signature must be rejected with 402
  const forgedSig = await buildForgedPaymentSignature(challenge, account);
  const forgedRes = await fetch(targetUrl, {
    headers: {
      "User-Agent": "ClaudeBot/1.0 (+https://www.anthropic.com/claudebot)",
      "PAYMENT-SIGNATURE": forgedSig,
    },
  });
  const forgedBody = await forgedRes.text();
  assert(
    forgedRes.status === 402,
    `Expected forged signature 402, got ${forgedRes.status}`,
  );
  assert(
    forgedBody.toLowerCase().includes("invalid eip-712 signature"),
    `Expected EIP-712 rejection reason, got: ${forgedBody.slice(0, 200)}`,
  );
  console.log(`[PASS] 4. Forged EIP-712 signature -> 402 Rejected`);

  // 5. Real viem EIP-712 signed ClaudeBot retry -> 200 OK Clean Markdown + PAYMENT-RESPONSE
  const paymentSignature = await buildSignedPaymentSignature(challenge, account);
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
    `Expected paid retry 200, got ${paidRes.status} (${markdown.slice(0, 200)})`,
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
    receipt.payer.toLowerCase() === account.address.toLowerCase(),
    `Expected receipt payer ${account.address}, got ${receipt.payer}`,
  );
  assert(
    receipt.transaction.startsWith("0x"),
    "Expected receipt transaction hash",
  );
  assert(
    markdown.includes(
      "# The Science of High-Hydration Sourdough: Autolyse, Fermentation & Open Crumb",
    ),
    "Markdown missing full article H1 title",
  );
  assert(
    markdown.includes("> By Elena Vance"),
    "Markdown missing detected author byline",
  );
  assert(
    markdown.includes("## 1. Baker's Percentage Formula"),
    "Markdown heading missing or escaped numbered prefix",
  );
  assert(
    !markdown.includes("Fermentation Science"),
    "Markdown leaked eyebrow label",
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
    `[PASS] 5. EIP-712 signed ClaudeBot -> 200 OK (${paidContentType}, cache=${cacheHeader1}, payer=${receipt.payer.slice(0, 10)}..., tx=${receipt.transaction.slice(0, 14)}...)`,
  );

  // 6. Replay attack with identical PAYMENT-SIGNATURE -> 402 Replay Detected
  const replayRes = await fetch(targetUrl, {
    headers: {
      "User-Agent": "ClaudeBot/1.0 (+https://www.anthropic.com/claudebot)",
      "PAYMENT-SIGNATURE": paymentSignature,
    },
  });
  const replayBody = await replayRes.text();
  assert(
    replayRes.status === 402,
    `Expected replayed payment 402, got ${replayRes.status}`,
  );
  assert(
    replayBody.toLowerCase().includes("replay"),
    `Expected replay rejection reason, got: ${replayBody.slice(0, 200)}`,
  );
  console.log(`[PASS] 6. Replayed PAYMENT-SIGNATURE -> 402 Blocked (replay detected)`);

  // 7. Repeat paid fetch with fresh nonce -> 200 OK + Markdown cache HIT
  const paymentSignature2 = await buildSignedPaymentSignature(challenge, account);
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
    `[PASS] 7. Fresh nonce Paid ClaudeBot fetch -> 200 OK (cache=${cacheHeader2})`,
  );

  // 8. Prepaid Fiat Credits (Bearer agt_live_...) with atomic Redis overdraft protection
  const origin = new URL(targetUrl).origin;
  const walletRes = await fetch(`${origin}/api/wallets/checkout`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ label: "CLI Test Agent", amountUsd: 0.01 }),
  });
  const walletData = (await walletRes.json()) as {
    apiKey?: string;
    mode?: string;
  };
  if (walletRes.ok && walletData.mode === "local_dev" && walletData.apiKey) {
    const prepaid1 = await fetch(targetUrl, {
      headers: {
        "User-Agent": "ClaudeBot/1.0 (+https://www.anthropic.com/claudebot)",
        Authorization: `Bearer ${walletData.apiKey}`,
      },
    });
    const paymentType = prepaid1.headers.get("x-tollbooth-payment");
    const rem1 = prepaid1.headers.get("x-tollbooth-balance-remaining");
    assert(prepaid1.status === 200, `Expected prepaid fetch #1 200, got ${prepaid1.status}`);
    assert(paymentType === "PREPAID_FIAT", `Expected PREPAID_FIAT, got ${paymentType}`);
    assert(rem1 === "0.005000", `Expected remaining 0.005000, got ${rem1}`);

    const prepaid2 = await fetch(targetUrl, {
      headers: {
        "User-Agent": "ClaudeBot/1.0 (+https://www.anthropic.com/claudebot)",
        Authorization: `Bearer ${walletData.apiKey}`,
      },
    });
    assert(prepaid2.status === 200, `Expected prepaid fetch #2 200, got ${prepaid2.status}`);

    const prepaid3 = await fetch(targetUrl, {
      headers: {
        "User-Agent": "ClaudeBot/1.0 (+https://www.anthropic.com/claudebot)",
        Authorization: `Bearer ${walletData.apiKey}`,
      },
    });
    assert(
      prepaid3.status === 402,
      `Expected depleted wallet fetch #3 402, got ${prepaid3.status}`,
    );
    console.log(
      `[PASS] 8. Prepaid Fiat (Bearer agt_live_...) -> 200 ($0.01 -> $0.005 -> $0.000) then 402 on depletion`,
    );
  }

  // 9. WordPress / External Connector Gate API (/api/v1/gate)
  const gateUnpaidRes = await fetch(`${origin}/api/v1/gate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      url: `${origin}/blog/wp-sample-post`,
      domain: new URL(targetUrl).host,
      userAgent: "ClaudeBot/1.0",
    }),
  });
  const gateUnpaid = (await gateUnpaidRes.json()) as {
    decision?: string;
    statusCode?: number;
    headers?: Record<string, string>;
  };
  assert(
    gateUnpaid.statusCode === 402 && gateUnpaid.decision === "PAYMENT_REQUIRED",
    `Expected /api/v1/gate unpaid 402, got ${JSON.stringify(gateUnpaid)}`,
  );

  const wpChallenge = decodePaymentRequiredHeader(
    gateUnpaid.headers?.["payment-required"] ?? "",
  );
  const wpSig = await buildSignedPaymentSignature(wpChallenge, account);
  const gatePaidRes = await fetch(`${origin}/api/v1/gate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      url: `${origin}/blog/wp-sample-post`,
      domain: new URL(targetUrl).host,
      userAgent: "ClaudeBot/1.0",
      paymentSignature: wpSig,
      html: `<html><head><title>WP Demo</title><meta name="author" content="Jane Doe"></head><body><article><h1>WordPress Connector Post</h1><p>This WordPress article was monetized via Agent Tollbooth.</p></article></body></html>`,
    }),
  });
  const gatePaid = (await gatePaidRes.json()) as {
    decision?: string;
    statusCode?: number;
    body?: string;
  };
  assert(
    gatePaid.statusCode === 200 &&
      gatePaid.decision === "MARKDOWN_DELIVERED" &&
      Boolean(gatePaid.body?.includes("# WordPress Connector Post")),
    `Expected /api/v1/gate paid 200 Markdown, got ${JSON.stringify(gatePaid)}`,
  );
  console.log(
    `[PASS] 9. WordPress Gate API (/api/v1/gate) -> unpaid 402, paid 200 Clean Markdown`,
  );

  console.log(`\n--- Sample Clean Markdown Output (first 400 chars) ---`);
  console.log(markdown.slice(0, 400));
  console.log(`------------------------------------------------------`);
  console.log(`\nAll verification checks passed!\n`);
}

async function runSingleFetch(targetUrl: string, userAgent: string) {
  const { account, ephemeral } = createAgentAccount();
  console.log(
    `Fetching ${targetUrl} as "${userAgent}" (signer=${account.address}, ${ephemeral ? "ephemeral" : "env"})...`,
  );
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

  const signature = await buildSignedPaymentSignature(challenge, account);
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
    console.log(`Receipt tx: ${receipt.transaction} (payer: ${receipt.payer})`);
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
