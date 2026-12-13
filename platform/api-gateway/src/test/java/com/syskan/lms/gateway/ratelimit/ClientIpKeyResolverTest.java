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
