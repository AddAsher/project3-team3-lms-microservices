package com.syskan.lms.gateway.security;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.InetSocketAddress;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;

/** Only an actuator request that arrived on the running management port matches. */
class ManagementPortMatcherTest {

    private final MockEnvironment environment = new MockEnvironment();
    private final ManagementPortMatcher matcher = new ManagementPortMatcher(environment);

    @Test
    void matchesActuatorPathsOnTheManagementPortOnly() {
        environment.setProperty(ManagementPortMatcher.LOCAL_MANAGEMENT_PORT, "8090");

        assertThat(matches("/actuator/prometheus", 8090)).isTrue();
        assertThat(matches("/actuator", 8090)).isTrue();
        assertThat(matches("/actuator/prometheus", 8080)).isFalse();
        assertThat(matches("/api/v1/course/info", 8090)).isFalse();
        assertThat(matches("/actuatorx", 8090)).isFalse();
    }

    @Test
    void noManagementPortYetMatchesNothing() {
        assertThat(matches("/actuator/health", 8090)).isFalse();
    }

    @Test
    void aRequestWithoutALocalAddressDoesNotMatch() {
        environment.setProperty(ManagementPortMatcher.LOCAL_MANAGEMENT_PORT, "8090");
        MockServerWebExchange exchange = MockServerWebExchange.from(MockServerHttpRequest.get("/actuator/health"));

        assertThat(matcher.matches(exchange).block().isMatch()).isFalse();
    }

    private boolean matches(String path, int localPort) {
        MockServerWebExchange exchange = MockServerWebExchange.from(MockServerHttpRequest.get(path)
                .localAddress(new InetSocketAddress("127.0.0.1", localPort)));
        return matcher.matches(exchange).block().isMatch();
    }
}
