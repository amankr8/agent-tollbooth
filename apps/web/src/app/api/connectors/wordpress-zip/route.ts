import { NextRequest, NextResponse } from "next/server";
import { createZipBuffer } from "@/lib/zip";

function escapePhpSingleQuote(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

function buildWordPressPluginPhp(options: {
  gatewayUrl: string;
  siteKey: string;
  pathPrefix: string;
}): string {
  const gw = escapePhpSingleQuote(options.gatewayUrl);
  const key = escapePhpSingleQuote(options.siteKey);
  const prefix = escapePhpSingleQuote(options.pathPrefix);

  return `<?php
/**
 * Plugin Name: Agent Tollbooth (AI Crawler Paywall & HTTP 402 Gateway)
 * Plugin URI: https://github.com/amankr8/agent-tollbooth
 * Description: Detects AI crawlers, enforces HTTP 402 x402/prepaid micropayments, and serves Clean Markdown via Agent Tollbooth.
 * Version: 0.1.0
 * Author: Agent Tollbooth
 * License: MIT
 */

if (!defined('ABSPATH')) {
    exit;
}

define('AGENT_TOLLBOOTH_OPTION_ENDPOINT', 'agent_tollbooth_gateway_url');
define('AGENT_TOLLBOOTH_OPTION_SITE_KEY', 'agent_tollbooth_site_key');
define('AGENT_TOLLBOOTH_OPTION_PREFIX', 'agent_tollbooth_path_prefix');

define('AGENT_TOLLBOOTH_DEFAULT_GATEWAY', '${gw}');
define('AGENT_TOLLBOOTH_DEFAULT_SITE_KEY', '${key}');
define('AGENT_TOLLBOOTH_DEFAULT_PREFIX', '${prefix}');

register_activation_hook(__FILE__, function (): void {
    if (get_option(AGENT_TOLLBOOTH_OPTION_ENDPOINT, '') === '') {
        update_option(AGENT_TOLLBOOTH_OPTION_ENDPOINT, AGENT_TOLLBOOTH_DEFAULT_GATEWAY);
    }
    if (AGENT_TOLLBOOTH_DEFAULT_SITE_KEY !== '' && get_option(AGENT_TOLLBOOTH_OPTION_SITE_KEY, '') === '') {
        update_option(AGENT_TOLLBOOTH_OPTION_SITE_KEY, AGENT_TOLLBOOTH_DEFAULT_SITE_KEY);
    }
    if (get_option(AGENT_TOLLBOOTH_OPTION_PREFIX, '') === '') {
        update_option(AGENT_TOLLBOOTH_OPTION_PREFIX, AGENT_TOLLBOOTH_DEFAULT_PREFIX);
    }
});

function agent_tollbooth_is_candidate_bot(string $ua): bool {
    return (bool) preg_match(
        '/(ClaudeBot|Claude-Web|anthropic-ai|GPTBot|OAI-SearchBot|ChatGPT-User|PerplexityBot|Perplexity-User|CCBot|Bytespider|Google-Extended|Meta-ExternalAgent|Amazonbot|Googlebot|Bingbot)/i',
        $ua
    );
}

function agent_tollbooth_call_gate(string $gateway_url, array $payload): ?array {
    $endpoint = rtrim($gateway_url, '/') . '/api/v1/gate';
    $headers = [
        'Content-Type' => 'application/json',
    ];
    $site_key = trim((string) get_option(AGENT_TOLLBOOTH_OPTION_SITE_KEY, AGENT_TOLLBOOTH_DEFAULT_SITE_KEY));
    if ($site_key !== '') {
        $headers['X-Tollbooth-Site-Key'] = $site_key;
    }

    $response = wp_remote_post($endpoint, [
        'timeout' => 8,
        'headers' => $headers,
        'body' => wp_json_encode($payload),
    ]);

    if (is_wp_error($response)) {
        return null;
    }

    $body = wp_remote_retrieve_body($response);
    $decoded = json_decode($body, true);
    return is_array($decoded) ? $decoded : null;
}

function agent_tollbooth_emit_response(array $gate): void {
    $status = isset($gate['statusCode']) ? (int) $gate['statusCode'] : 200;
    status_header($status);

    if (!empty($gate['headers']) && is_array($gate['headers'])) {
        foreach ($gate['headers'] as $name => $value) {
            if (is_string($name) && is_string($value)) {
                header($name . ': ' . $value, true);
            }
        }
    }

    echo isset($gate['body']) ? (string) $gate['body'] : '';
    exit;
}

function agent_tollbooth_template_redirect(): void {
    if (is_admin() || wp_doing_ajax() || wp_doing_cron()) {
        return;
    }
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
        return;
    }

    $gateway_url = trim((string) get_option(AGENT_TOLLBOOTH_OPTION_ENDPOINT, AGENT_TOLLBOOTH_DEFAULT_GATEWAY));
    if ($gateway_url === '') {
        return;
    }

    $path_prefix = trim((string) get_option(AGENT_TOLLBOOTH_OPTION_PREFIX, AGENT_TOLLBOOTH_DEFAULT_PREFIX));
    $request_uri = (string) ($_SERVER['REQUEST_URI'] ?? '/');
    if ($path_prefix !== '' && $path_prefix !== '/' && strpos($request_uri, $path_prefix) !== 0) {
        return;
    }

    $ua = (string) ($_SERVER['HTTP_USER_AGENT'] ?? '');
    $payment_sig = (string) ($_SERVER['HTTP_PAYMENT_SIGNATURE'] ?? '');
    $auth_header = (string) ($_SERVER['HTTP_AUTHORIZATION'] ?? '');

    if (!agent_tollbooth_is_candidate_bot($ua) && $payment_sig === '' && stripos($auth_header, 'Bearer agt_live_') !== 0) {
        return;
    }

    $scheme = is_ssl() ? 'https' : 'http';
    $host = (string) ($_SERVER['HTTP_HOST'] ?? 'localhost');
    $full_url = $scheme . '://' . $host . $request_uri;
    $client_ip = (string) ($_SERVER['HTTP_CF_CONNECTING_IP'] ?? $_SERVER['HTTP_X_FORWARDED_FOR'] ?? $_SERVER['REMOTE_ADDR'] ?? '');

    $base_payload = [
        'url' => $full_url,
        'domain' => $host,
        'userAgent' => $ua,
        'clientIp' => $client_ip,
    ];
    if ($payment_sig !== '') {
        $base_payload['paymentSignature'] = $payment_sig;
    }
    if ($auth_header !== '') {
        $base_payload['authorization'] = $auth_header;
    }

    $has_payment = ($payment_sig !== '' || stripos($auth_header, 'Bearer agt_live_') === 0);

    if (!$has_payment) {
        $gate = agent_tollbooth_call_gate($gateway_url, $base_payload);
        if ($gate && ($gate['decision'] ?? 'PASSTHROUGH') !== 'PASSTHROUGH') {
            agent_tollbooth_emit_response($gate);
        }
        return;
    }

    ob_start(function (string $html) use ($gateway_url, $base_payload): string {
        $payload = $base_payload;
        $payload['html'] = $html;
        $gate = agent_tollbooth_call_gate($gateway_url, $payload);
        if (!$gate || ($gate['decision'] ?? 'PASSTHROUGH') === 'PASSTHROUGH') {
            return $html;
        }

        status_header((int) ($gate['statusCode'] ?? 200));
        if (!empty($gate['headers']) && is_array($gate['headers'])) {
            foreach ($gate['headers'] as $name => $value) {
                if (is_string($name) && is_string($value)) {
                    header($name . ': ' . $value, true);
                }
            }
        }

        return (string) ($gate['body'] ?? '');
    });
}
add_action('template_redirect', 'agent_tollbooth_template_redirect', 1);

add_action('admin_init', function (): void {
    register_setting('agent_tollbooth_settings', AGENT_TOLLBOOTH_OPTION_ENDPOINT);
    register_setting('agent_tollbooth_settings', AGENT_TOLLBOOTH_OPTION_SITE_KEY);
    register_setting('agent_tollbooth_settings', AGENT_TOLLBOOTH_OPTION_PREFIX);
});

add_action('admin_menu', function (): void {
    add_options_page(
        'Agent Tollbooth',
        'Agent Tollbooth',
        'manage_options',
        'agent-tollbooth',
        function (): void {
            ?>
            <div class="wrap">
                <h1>Agent Tollbooth</h1>
                <p>Enforce HTTP 402 micropayments and serve Clean Markdown to paid AI agents.</p>
                <form method="post" action="options.php">
                    <?php settings_fields('agent_tollbooth_settings'); ?>
                    <table class="form-table">
                        <tr>
                            <th scope="row"><label for="agent_tollbooth_gateway_url">Gateway Base URL</label></th>
                            <td><input type="url" id="agent_tollbooth_gateway_url" name="<?php echo esc_attr(AGENT_TOLLBOOTH_OPTION_ENDPOINT); ?>" value="<?php echo esc_attr((string) get_option(AGENT_TOLLBOOTH_OPTION_ENDPOINT, AGENT_TOLLBOOTH_DEFAULT_GATEWAY)); ?>" class="regular-text" /></td>
                        </tr>
                        <tr>
                            <th scope="row"><label for="agent_tollbooth_site_key">Site API Key (tb_site_...)</label></th>
                            <td><input type="password" id="agent_tollbooth_site_key" name="<?php echo esc_attr(AGENT_TOLLBOOTH_OPTION_SITE_KEY); ?>" value="<?php echo esc_attr((string) get_option(AGENT_TOLLBOOTH_OPTION_SITE_KEY, AGENT_TOLLBOOTH_DEFAULT_SITE_KEY)); ?>" class="regular-text" /></td>
                        </tr>
                        <tr>
                            <th scope="row"><label for="agent_tollbooth_path_prefix">Protected Path Prefix</label></th>
                            <td><input type="text" id="agent_tollbooth_path_prefix" name="<?php echo esc_attr(AGENT_TOLLBOOTH_OPTION_PREFIX); ?>" value="<?php echo esc_attr((string) get_option(AGENT_TOLLBOOTH_OPTION_PREFIX, AGENT_TOLLBOOTH_DEFAULT_PREFIX)); ?>" class="regular-text" /></td>
                        </tr>
                    </table>
                    <?php submit_button('Save Tollbooth Settings'); ?>
                </form>
            </div>
            <?php
        }
    );
});
`;
}

export async function GET(request: NextRequest) {
  const gatewayUrl =
    process.env.NEXT_PUBLIC_APP_URL ?? request.nextUrl.origin;
  const siteKey = request.nextUrl.searchParams.get("siteKey")?.trim() ?? "";
  const pathPrefix =
    request.nextUrl.searchParams.get("prefix")?.trim() || "/blog";

  const phpContent = buildWordPressPluginPhp({
    gatewayUrl,
    siteKey,
    pathPrefix,
  });

  const readmeContent = `# Agent Tollbooth WordPress Plugin

1. In WordPress Admin, go to **Plugins -> Add New -> Upload Plugin**.
2. Upload this zip file and click **Activate Plugin**.
3. Open **Settings -> Agent Tollbooth** to confirm your Gateway URL (${gatewayUrl}) and Site API Key.
`;

  const zipBytes = createZipBuffer([
    { name: "agent-tollbooth/agent-tollbooth.php", content: phpContent },
    { name: "agent-tollbooth/README.md", content: readmeContent },
  ]);

  return new NextResponse(Buffer.from(zipBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition":
        'attachment; filename="agent-tollbooth-wordpress.zip"',
      "Cache-Control": "no-store",
    },
  });
}
