package com.syskan.lms.gateway.revocation;

import java.time.Instant;

import com.syskan.lms.gateway.FailOpenWarning;
import com.syskan.lms.gateway.GatewayErrorWriter;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.ReactiveSecurityContextHolder;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.server.ServerWebExchange;
import org.springframework.web.server.WebFilter;
import org.springframework.web.server.WebFilterChain;
import reactor.core.publisher.Mono;

/**
 * Runs in the protected security chain right after the token was validated, before the role check: a token
 * issued before the user's revocation marker gets 401 {@code TOKEN_REVOKED}. A token issued in the same
 * second as the change or later passes (iat has whole seconds; D-17). Without a marker, or while Redis is
 * down (fail open, with a WARN), the request goes on.
 * <p>
 * Not a bean: a {@code WebFilter} bean would also run outside the security chain.
 */
public class TokenRevocationWebFilter implements WebFilter {

    static final String CODE = "TOKEN_REVOKED";
    static final String MESSAGE = "Your access was changed. Please sign in again.";
    static final String CHALLENGE =
            "Bearer error=\"invalid_token\", error_description=\"The access token was revoked\"";

    private final TokensValidAfterStore store;
    private final GatewayErrorWriter errors;
    private final FailOpenWarning failOpen;

    public TokenRevocationWebFilter(TokensValidAfterStore store, GatewayErrorWriter errors) {
        this(store, errors, new FailOpenWarning(LoggerFactory.getLogger(TokenRevocationWebFilter.class),
                "token revocation check"));
    }

    TokenRevocationWebFilter(TokensValidAfterStore store, GatewayErrorWriter errors, FailOpenWarning failOpen) {
        this.store = store;
        this.errors = errors;
        this.failOpen = failOpen;
    }

    @Override
    public Mono<Void> filter(ServerWebExchange exchange, WebFilterChain chain) {
        return ReactiveSecurityContextHolder.getContext()
                .map(SecurityContext::getAuthentication)
                .filter(JwtAuthenticationToken.class::isInstance)
                .flatMap(authentication -> isRevoked(((JwtAuthenticationToken) authentication).getToken()))
                .defaultIfEmpty(false)
                .flatMap(revoked -> revoked ? reject(exchange) : chain.filter(exchange));
    }

    private Mono<Boolean> isRevoked(Jwt jwt) {
        return store.validAfter(jwt.getSubject())
                .map(validAfter -> issuedBefore(jwt.getIssuedAt(), validAfter))
                .onErrorResume(e -> {
                    failOpen.skipped(e.toString());
                    return Mono.just(false);
                });
    }

    /** A token without iat can't show it is newer than the marker, so it counts as older. */
    private static boolean issuedBefore(Instant issuedAt, long validAfterEpochSecond) {
        return issuedAt == null || issuedAt.getEpochSecond() < validAfterEpochSecond;
    }

    private Mono<Void> reject(ServerWebExchange exchange) {
        exchange.getResponse().getHeaders().set(HttpHeaders.WWW_AUTHENTICATE, CHALLENGE);
        return errors.write(exchange, HttpStatus.UNAUTHORIZED, CODE, MESSAGE);
    }
}
