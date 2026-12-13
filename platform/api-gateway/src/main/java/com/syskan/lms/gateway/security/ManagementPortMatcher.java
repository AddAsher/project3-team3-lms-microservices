package com.syskan.lms.gateway.security;

import java.net.InetSocketAddress;

import org.springframework.core.env.Environment;
import org.springframework.security.web.server.util.matcher.ServerWebExchangeMatcher;
import org.springframework.web.server.ServerWebExchange;
import reactor.core.publisher.Mono;

/**
 * Matches actuator requests ({@code /actuator/**}) that arrived on the actuator's own port
 * ({@code management.server.port}, 8090 in the stack). That port is not published to the host and needs no
 * token: the Docker healthcheck and Prometheus call it from inside {@code lms-net} (ASSUMPTIONS D-17).
 * Any other path on that port still needs a token (and Spring Cloud Gateway routes nothing there: 404).
 * The port is read when a request comes in ({@code local.management.port}, set once the management server
 * has started), so a random port in tests works too.
 */
final class ManagementPortMatcher implements ServerWebExchangeMatcher {

    static final String LOCAL_MANAGEMENT_PORT = "local.management.port";
    private static final String ACTUATOR = "/actuator";

    private final Environment environment;

    ManagementPortMatcher(Environment environment) {
        this.environment = environment;
    }

    @Override
    public Mono<MatchResult> matches(ServerWebExchange exchange) {
        InetSocketAddress local = exchange.getRequest().getLocalAddress();
        Integer managementPort = environment.getProperty(LOCAL_MANAGEMENT_PORT, Integer.class);
        String path = exchange.getRequest().getPath().pathWithinApplication().value();
        boolean actuatorPath = path.equals(ACTUATOR) || path.startsWith(ACTUATOR + "/");
        return actuatorPath && local != null && managementPort != null && local.getPort() == managementPort
                ? MatchResult.match()
                : MatchResult.notMatch();
    }
}
