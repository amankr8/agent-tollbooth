<?php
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

/**
 * Fast-path bot User-Agent check so normal human browsers incur zero remote calls.
 */
function agent_tollbooth_is_candidate_bot(string $ua): bool {
    return (bool) preg_match(
        '/(ClaudeBot|Claude-Web|anthropic-ai|GPTBot|OAI-SearchBot|ChatGPT-User|PerplexityBot|Perplexity-User|CCBot|Bytespider|Google-Extended|Meta-ExternalAgent|Amazonbot|Googlebot|Bingbot)/i',
        $ua
    );
}

/**
 * Calls the Agent Tollbooth /api/v1/gate endpoint.
 */
function agent_tollbooth_call_gate(string $gateway_url, array $payload): ?array {
    $endpoint = rtrim($gateway_url, '/') . '/api/v1/gate';
    $headers = [
        'Content-Type' => 'application/json',
    ];
    $site_key = trim((string) get_option(AGENT_TOLLBOOTH_OPTION_SITE_KEY, ''));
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

/**
 * Emits a gateway decision (402, 403, or 200 Clean Markdown) and halts WordPress rendering.
 */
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

/**
 * Main template_redirect hook protecting matching paths against unpaid AI crawlers.
 */
function agent_tollbooth_template_redirect(): void {
    if (is_admin() || wp_doing_ajax() || wp_doing_cron()) {
        return;
    }
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
        return;
    }

    $gateway_url = trim((string) get_option(AGENT_TOLLBOOTH_OPTION_ENDPOINT, ''));
    if ($gateway_url === '') {
        return;
    }

    $path_prefix = trim((string) get_option(AGENT_TOLLBOOTH_OPTION_PREFIX, '/blog'));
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

    // Unpaid AI crawler: short-circuit before WordPress renders templates
    if (!$has_payment) {
        $gate = agent_tollbooth_call_gate($gateway_url, $base_payload);
        if ($gate && ($gate['decision'] ?? 'PASSTHROUGH') !== 'PASSTHROUGH') {
            agent_tollbooth_emit_response($gate);
        }
        return;
    }

    // Paid AI crawler: buffer rendered HTML so the gateway can verify payment & convert to Clean Markdown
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

/**
 * Admin Settings Page (Settings -> Agent Tollbooth).
 */
function agent_tollbooth_register_settings(): void {
    register_setting('agent_tollbooth_settings', AGENT_TOLLBOOTH_OPTION_ENDPOINT);
    register_setting('agent_tollbooth_settings', AGENT_TOLLBOOTH_OPTION_SITE_KEY);
    register_setting('agent_tollbooth_settings', AGENT_TOLLBOOTH_OPTION_PREFIX);
}
add_action('admin_init', 'agent_tollbooth_register_settings');

function agent_tollbooth_add_menu(): void {
    add_options_page(
        'Agent Tollbooth',
        'Agent Tollbooth',
        'manage_options',
        'agent-tollbooth',
        'agent_tollbooth_render_settings_page'
    );
}
add_action('admin_menu', 'agent_tollbooth_add_menu');

function agent_tollbooth_render_settings_page(): void {
    ?>
    <div class="wrap">
        <h1>Agent Tollbooth</h1>
        <p>Connect this WordPress site to your Agent Tollbooth gateway to enforce HTTP 402 payments and serve Clean Markdown to paid AI agents.</p>
        <form method="post" action="options.php">
            <?php settings_fields('agent_tollbooth_settings'); ?>
            <table class="form-table">
                <tr>
                    <th scope="row"><label for="agent_tollbooth_gateway_url">Gateway Base URL</label></th>
                    <td>
                        <input
                            type="url"
                            id="agent_tollbooth_gateway_url"
                            name="<?php echo esc_attr(AGENT_TOLLBOOTH_OPTION_ENDPOINT); ?>"
                            value="<?php echo esc_attr((string) get_option(AGENT_TOLLBOOTH_OPTION_ENDPOINT, 'http://localhost:3000')); ?>"
                            class="regular-text"
                            placeholder="https://tollbooth.yourdomain.com"
                        />
                    </td>
                </tr>
                <tr>
                    <th scope="row"><label for="agent_tollbooth_site_key">Site API Key (tb_site_...)</label></th>
                    <td>
                        <input
                            type="password"
                            id="agent_tollbooth_site_key"
                            name="<?php echo esc_attr(AGENT_TOLLBOOTH_OPTION_SITE_KEY); ?>"
                            value="<?php echo esc_attr((string) get_option(AGENT_TOLLBOOTH_OPTION_SITE_KEY, '')); ?>"
                            class="regular-text"
                            placeholder="tb_site_..."
                        />
                    </td>
                </tr>
                <tr>
                    <th scope="row"><label for="agent_tollbooth_path_prefix">Protected Path Prefix</label></th>
                    <td>
                        <input
                            type="text"
                            id="agent_tollbooth_path_prefix"
                            name="<?php echo esc_attr(AGENT_TOLLBOOTH_OPTION_PREFIX); ?>"
                            value="<?php echo esc_attr((string) get_option(AGENT_TOLLBOOTH_OPTION_PREFIX, '/blog')); ?>"
                            class="regular-text"
                            placeholder="/blog"
                        />
                    </td>
                </tr>
            </table>
            <?php submit_button('Save Tollbooth Settings'); ?>
        </form>
    </div>
    <?php
}
