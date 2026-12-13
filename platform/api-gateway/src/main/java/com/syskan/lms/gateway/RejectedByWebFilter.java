package com.syskan.lms.gateway;

import java.util.Set;

import org.springframework.cloud.gateway.support.ServerWebExchangeUtils;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.server.reactive.ServerHttpResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ServerWebExchange;
import org.springframework.web.server.WebFilter;
import org.springframework.web.server.WebFilterChain;
import reactor.core.publisher.Mono;

/**
 * Adds {@code X-Rejected-By: api-gateway} to every 401, 403, 429 and 503 the gateway produces itself, so
 * a client (and the test scripts) can see where a request was stopped. A response that came back from a
 * service is left alone: the gateway knows it got one when the routing filter has stored the service's
 * response on the exchange.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 1)
public class RejectedByWebFilter implements WebFilter {

    private static final Set<Integer> REJECTIONS = Set.of(401, 403, 429, 503);

    @Override
    public Mono<Void> filter(ServerWebExchange exchange, WebFilterChain chain) {
        ServerHttpResponse response = exchange.getResponse();
        response.beforeCommit(() -> {
            if (producedByGateway(exchange) && isRejection(response.getStatusCode())) {
                response.getHeaders().set(GatewayHeaders.REJECTED_BY, GatewayHeaders.GATEWAY);
            }
            return Mono.empty();
        });
        return chain.filter(exchange);
    }

    static boolean isRejection(HttpStatusCode status) {
        return status != null && REJECTIONS.contains(status.value());
    }

    private static boolean producedByGateway(ServerWebExchange exchange) {
        return exchange.getAttribute(ServerWebExchangeUtils.CLIENT_RESPONSE_ATTR) == null;
    }
}
