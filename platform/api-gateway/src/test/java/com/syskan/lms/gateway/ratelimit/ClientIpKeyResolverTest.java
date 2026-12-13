package com.syskan.lms.gateway.ratelimit;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.InetSocketAddress;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;

/** X-Forwarded-For is believed only from a listed proxy, and read from the right. */
class ClientIpKeyResolverTest {

    private static final InetSocketAddress CLIENT = new InetSocketAddress("203.0.113.7", 50000);
    private static final InetSocketAddress PROXY = new InetSocketAddress("10.0.0.5", 50000);

    @Test
    void withoutTrustedProxiesTheConnectionAddressIsUsedAndXForwardedForIgnored() {
        ClientIpKeyResolver resolver = new ClientIpKeyResolver(List.of());

        assertThat(resolve(resolver, request(CLIENT, "1.2.3.4"))).isEqualTo("203.0.113.7");
    }

    @Test
    void fromATrustedProxyTheLastUntrustedForwardedAddressIsTheClient() {
        ClientIpKeyResolver resolver = new ClientIpKeyResolver(List.of("10.0.0.5", "10.0.0.6"));

        // A client can put anything on the left; only what the proxies appended counts.
        assertThat(resolve(resolver, request(PROXY, "6.6.6.6, 198.51.100.9", "10.0.0.6")))
                .isEqualTo("198.51.100.9");
    }

    @Test
    void aTrustedRangeOfProxiesIsSkippedAndTheRealClientIsUsed() {
        ClientIpKeyResolver resolver = new ClientIpKeyResolver(List.of("10.89.0.0/24"));

        // nginx appends the address it saw; a value the client sent itself stays on the left.
        assertThat(resolve(resolver, request(new InetSocketAddress("10.89.0.3", 40000), "6.6.6.6, 172.17.0.1")))
                .isEqualTo("172.17.0.1");
    }

    @Test
    void behindTheHaEdgeOnlyTheEdgeIsTrustedSoAForgedAddressIsIgnored() {
        // HA mode (compose.ha.yml): only the edge's fixed address is trusted. Host traffic reaches nginx from the
        // network's gateway address 10.89.0.1; if the whole subnet were trusted, that would be skipped too and the
        // forged 203.0.113.99 would become the client.
        ClientIpKeyResolver resolver = new ClientIpKeyResolver(List.of("10.89.0.200"));

        assertThat(resolve(resolver, request(new InetSocketAddress("10.89.0.200", 40000), "203.0.113.99, 10.89.0.1")))
                .isEqualTo("10.89.0.1");
    }

    @Test
    void connectionFromAnUntrustedAddressIgnoresXForwardedForEvenWithProxiesListed() {
        ClientIpKeyResolver resolver = new ClientIpKeyResolver(List.of("10.0.0.5"));

        assertThat(resolve(resolver, request(CLIENT, "1.2.3.4"))).isEqualTo("203.0.113.7");
    }

    @Test
    void trustedProxyWithoutUsableForwardedAddressFallsBackToTheProxy() {
        ClientIpKeyResolver resolver = new ClientIpKeyResolver(List.of("10.0.0.5"));

        assertThat(resolve(resolver, request(PROXY))).isEqualTo("10.0.0.5");
        assertThat(resolve(resolver, request(PROXY, " , 10.0.0.5"))).isEqualTo("10.0.0.5");
    }

    @Test
    void unresolvedAddressUsesItsHostString() {
        ClientIpKeyResolver resolver = new ClientIpKeyResolver(List.of());

        assertThat(resolve(resolver, request(InetSocketAddress.createUnresolved("client.example", 1))))
                .isEqualTo("client.example");
    }

    @Test
    void noRemoteAddressGivesNoKey() {
        ClientIpKeyResolver resolver = new ClientIpKeyResolver(List.of());
        MockServerWebExchange exchange = MockServerWebExchange.from(MockServerHttpRequest.get("/x"));

        assertThat(resolver.resolve(exchange).blockOptional()).isEmpty();
    }

    private static String resolve(ClientIpKeyResolver resolver, MockServerHttpRequest request) {
        return resolver.resolve(MockServerWebExchange.from(request)).block();
    }

    private static MockServerHttpRequest request(InetSocketAddress remote, String... forwardedFor) {
        MockServerHttpRequest.BaseBuilder<?> builder = MockServerHttpRequest.post("/api/v1/auth/login")
                .remoteAddress(remote);
        for (String value : forwardedFor) {
            builder.header(ClientIpKeyResolver.X_FORWARDED_FOR, value);
        }
        return builder.build();
    }
}
