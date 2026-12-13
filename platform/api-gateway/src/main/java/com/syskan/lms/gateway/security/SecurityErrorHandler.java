package com.syskan.lms.gateway.security;

import com.syskan.lms.gateway.GatewayErrorWriter;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.AuthenticationServiceException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.web.server.ServerAuthenticationEntryPoint;
import org.springframework.security.web.server.WebFilterExchange;
import org.springframework.security.web.server.authentication.ServerAuthenticationFailureHandler;
import org.springframework.security.web.server.authorization.ServerAccessDeniedHandler;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ServerWebExchange;
import reactor.core.publisher.Mono;

/**
 * The gateway's own security answers, in the shared JSON error shape:
 * <ul>
 * <li>no bearer token: 401 {@code UNAUTHORIZED}, {@code WWW-Authenticate: Bearer};</li>
 * <li>a token that is malformed, expired, badly signed or for another issuer or audience:
 *     401 {@code INVALID_TOKEN}, {@code WWW-Authenticate: Bearer error="invalid_token"};</li>
 * <li>the token can't be checked because identity's keys can't be fetched: 503 {@code SERVICE_UNAVAILABLE};</li>
 * <li>valid token, wrong role: 403 {@code FORBIDDEN}.</li>
 * </ul>
 * The token itself and the reason it failed are never put in the response or the log.
 */
@Component
public class SecurityErrorHandler
        implements ServerAuthenticationEntryPoint, ServerAuthenticationFailureHandler, ServerAccessDeniedHandler {

    public static final String INVALID_TOKEN_CHALLENGE = "Bearer error=\"invalid_token\"";

    private static final Logger log = LoggerFactory.getLogger(SecurityErrorHandler.class);

    private final GatewayErrorWriter writer;

    public SecurityErrorHandler(GatewayErrorWriter writer) {
        this.writer = writer;
    }

    @Override
    public Mono<Void> commence(ServerWebExchange exchange, AuthenticationException ex) {
        if (ex instanceof AuthenticationServiceException) {
            log.warn("Token check unavailable for {}: {}", exchange.getRequest().getPath(), rootMessage(ex));
            return writer.write(exchange, HttpStatus.SERVICE_UNAVAILABLE, "SERVICE_UNAVAILABLE",
                    "Sign-in can't be checked right now. Try again later");
        }
        if (ex instanceof OAuth2AuthenticationException) {
            exchange.getResponse().getHeaders().set(HttpHeaders.WWW_AUTHENTICATE, INVALID_TOKEN_CHALLENGE);
            return writer.write(exchange, HttpStatus.UNAUTHORIZED, "INVALID_TOKEN",
                    "The access token is invalid or has expired");
        }
        exchange.getResponse().getHeaders().set(HttpHeaders.WWW_AUTHENTICATE, "Bearer");
        return writer.write(exchange, HttpStatus.UNAUTHORIZED, "UNAUTHORIZED", "Authentication required");
    }

    @Override
    public Mono<Void> onAuthenticationFailure(WebFilterExchange webFilterExchange, AuthenticationException ex) {
        return commence(webFilterExchange.getExchange(), ex);
    }

    @Override
    public Mono<Void> handle(ServerWebExchange exchange, AccessDeniedException denied) {
        return writer.write(exchange, HttpStatus.FORBIDDEN, "FORBIDDEN", "Access denied");
    }

    private static String rootMessage(Throwable ex) {
        Throwable root = ex;
        while (root.getCause() != null) {
            root = root.getCause();
        }
        return root.getClass().getSimpleName() + ": " + root.getMessage();
    }
}
