package com.syskan.lms.gateway;

import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpHeaders;
import org.springframework.http.server.reactive.ServerHttpResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ServerWebExchange;
import org.springframework.web.server.WebFilter;
import org.springframework.web.server.WebFilterChain;
import reactor.core.publisher.Mono;

/**
 * Browser security headers on every response the gateway sends (P3-SEC-001, ASSUMPTIONS D-20): the
 * services' answers, the gateway's own errors (401, 403, 404, 429, 503) and the Swagger UI.
 * <ul>
 * <li>{@code Content-Security-Policy}: API responses are JSON, never a page, so nothing may load and
 *     nothing may frame them. The Swagger UI paths get a policy that allows only the gateway's own
 *     scripts, styles and fonts, its logo's one inline stylesheet (by hash), {@code data:} images (its
 *     CSS uses them) and calls back to the gateway. No {@code 'unsafe-inline'} and nothing external: the UI
 *     has no inline scripts and its validator is off.</li>
 * <li>{@code Permissions-Policy}: camera, microphone, location, motion sensors, payment and USB off.</li>
 * <li>{@code Referrer-Policy: no-referrer} and {@code X-Content-Type-Options: nosniff}.</li>
 * </ul>
 * Each header is <em>set</em> just before the response is sent, replacing a copy a service may have sent, so
 * there is exactly one of each. Registered before Spring Security (order -100), so its header writers, which
 * run later and skip a header that is already there, add no second {@code Referrer-Policy} or
 * {@code X-Content-Type-Options}. No {@code Strict-Transport-Security}: the gateway speaks plain HTTP
 * until TLS is added in stage, and Spring Security only sends HSTS over HTTPS.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 2)
public class SecurityHeadersWebFilter implements WebFilter {

    static final String CONTENT_SECURITY_POLICY = "Content-Security-Policy";
    static final String PERMISSIONS_POLICY = "Permissions-Policy";
    static final String REFERRER_POLICY = "Referrer-Policy";
    static final String CONTENT_TYPE_OPTIONS = "X-Content-Type-Options";

    /** API responses (JSON): load nothing, never framed. */
    static final String API_CSP = "default-src 'none'; frame-ancestors 'none'";

    /**
     * The one inline stylesheet the Swagger UI adds: the colours of its logo (in swagger-ui-standalone-preset.js),
     * allowed by its hash instead of {@code 'unsafe-inline'}. SecurityHeadersTest fails if a new Swagger UI
     * version changes it.
     */
    static final String SWAGGER_LOGO_STYLE_HASH = "'sha256-RL3ie0nH+Lzz2YNqQN83mnU0J1ot4QL7b99vMdIX99w='";

    /** The Swagger UI page and its files: only the gateway itself. */
    static final String SWAGGER_CSP = "default-src 'none'; script-src 'self'; style-src 'self' " + SWAGGER_LOGO_STYLE_HASH + "; "
            + "img-src 'self' data:; font-src 'self'; connect-src 'self'; "
            + "frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

    static final String PERMISSIONS = "accelerometer=(), camera=(), geolocation=(), gyroscope=(), "
            + "magnetometer=(), microphone=(), payment=(), usb=()";

    @Override
    public Mono<Void> filter(ServerWebExchange exchange, WebFilterChain chain) {
        String csp = isSwaggerUi(exchange.getRequest().getPath().pathWithinApplication().value())
                ? SWAGGER_CSP
                : API_CSP;
        ServerHttpResponse response = exchange.getResponse();
        response.beforeCommit(() -> {
            HttpHeaders headers = response.getHeaders();
            headers.set(CONTENT_SECURITY_POLICY, csp);
            headers.set(PERMISSIONS_POLICY, PERMISSIONS);
            headers.set(REFERRER_POLICY, "no-referrer");
            headers.set(CONTENT_TYPE_OPTIONS, "nosniff");
            return Mono.empty();
        });
        return chain.filter(exchange);
    }

    /** The Swagger UI paths (D-19): its page, its files and the springdoc webjars. Not the JSON under /v3/api-docs. */
    static boolean isSwaggerUi(String path) {
        return path.equals("/swagger-ui.html") || path.startsWith("/swagger-ui/") || path.startsWith("/webjars/");
    }
}
