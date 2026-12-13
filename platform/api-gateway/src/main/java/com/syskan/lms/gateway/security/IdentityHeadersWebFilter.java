package com.syskan.lms.gateway.security;

import java.util.List;
import java.util.Optional;

import com.syskan.lms.gateway.GatewayHeaders;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpHeaders;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ServerWebExchange;
import org.springframework.web.server.WebFilter;
import org.springframework.web.server.WebFilterChain;
import reactor.core.publisher.Mono;

/**
 * Identity headers for the services (HLD §3.5 Flow A), on every request:
 * <ol>
 * <li>removes any {@code X-User-Id} / {@code X-User-Roles} the client sent, so they can't be spoofed;</li>
 * <li>if the request carried a valid token, sets them from it: {@code sub}, and {@code roles} joined
 *     with commas.</li>
 * </ol>
 * The {@code Authorization} header is passed on unchanged: the services check the token again.
 * Runs after Spring Security's filter chain (order -100), which has validated the token by then.
 */
@Component
@Order(0)
public class IdentityHeadersWebFilter implements WebFilter {

    static final String ROLES_CLAIM = "roles";

    @Override
    public Mono<Void> filter(ServerWebExchange exchange, WebFilterChain chain) {
        return exchange.getPrincipal()
                .filter(JwtAuthenticationToken.class::isInstance)
                .map(principal -> Optional.of(((JwtAuthenticationToken) principal).getToken()))
                .defaultIfEmpty(Optional.empty())
                .flatMap(token -> chain.filter(withIdentityHeaders(exchange, token)));
    }

    static ServerWebExchange withIdentityHeaders(ServerWebExchange exchange, Optional<Jwt> token) {
        return exchange.mutate().request(request -> request.headers(headers -> {
            headers.remove(GatewayHeaders.USER_ID);
            headers.remove(GatewayHeaders.USER_ROLES);
            token.ifPresent(jwt -> set(headers, jwt));
        })).build();
    }

    private static void set(HttpHeaders headers, Jwt jwt) {
        headers.set(GatewayHeaders.USER_ID, jwt.getSubject());
        List<String> roles = jwt.getClaimAsStringList(ROLES_CLAIM);
        if (roles != null && !roles.isEmpty()) {
            headers.set(GatewayHeaders.USER_ROLES, String.join(",", roles));
        }
    }
}
