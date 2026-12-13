package com.syskan.lms.gateway.ratelimit;

import java.net.InetSocketAddress;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;

import org.springframework.cloud.gateway.filter.ratelimit.KeyResolver;
import org.springframework.http.server.reactive.ServerHttpRequest;
import org.springframework.web.server.ServerWebExchange;
import reactor.core.publisher.Mono;

/**
 * The client's IP address, the key of the {@code /auth/**} limit.
 * <ul>
 * <li>By default it is the address the connection comes from. {@code X-Forwarded-For} is ignored, because
 *     any client can send it: trusting it would let an attacker pick a new "IP" for every request.</li>
 * <li>Only when the connection comes from a listed trusted proxy ({@code LMS_TRUSTED_PROXIES}: addresses or
 *     IPv4 CIDR ranges, empty by
 *     default) is {@code X-Forwarded-For} read: from the right, skipping trusted proxies, the first other
 *     address is the client.</li>
 * </ul>
 */
public class ClientIpKeyResolver implements KeyResolver {

    static final String X_FORWARDED_FOR = "X-Forwarded-For";

    private final TrustedProxies trustedProxies;

    public ClientIpKeyResolver(Collection<String> trustedProxies) {
        this.trustedProxies = new TrustedProxies(trustedProxies);
    }

    @Override
    public Mono<String> resolve(ServerWebExchange exchange) {
        return Mono.justOrEmpty(clientIp(exchange.getRequest()));
    }

    String clientIp(ServerHttpRequest request) {
        InetSocketAddress remote = request.getRemoteAddress();
        if (remote == null) {
            return null;
        }
        String remoteIp = remote.getAddress() != null ? remote.getAddress().getHostAddress() : remote.getHostString();
        if (!trustedProxies.contains(remoteIp)) {
            return remoteIp;
        }
        List<String> hops = forwardedFor(request);
        for (int i = hops.size() - 1; i >= 0; i--) {
            if (!trustedProxies.contains(hops.get(i))) {
                return hops.get(i);
            }
        }
        return remoteIp;
    }

    private static List<String> forwardedFor(ServerHttpRequest request) {
        List<String> hops = new ArrayList<>();
        for (String header : request.getHeaders().getOrEmpty(X_FORWARDED_FOR)) {
            for (String hop : header.split(",")) {
                if (!hop.isBlank()) {
                    hops.add(hop.trim());
                }
            }
        }
        return hops;
    }
}
