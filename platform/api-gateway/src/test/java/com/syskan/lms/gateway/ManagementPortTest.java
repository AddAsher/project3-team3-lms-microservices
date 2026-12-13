package com.syskan.lms.gateway;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.web.server.LocalManagementPort;
import org.springframework.test.web.reactive.server.WebTestClient;

/**
 * The actuator lives on the management port (8090 in the stack, random here): health and prometheus,
 * the only endpoints exposed (P3-SEC-001), need no token there. The public port serves no {@code /actuator/**}: an anonymous caller
 * gets 401 like for any other path, a caller with a token gets 404.
 */
class ManagementPortTest extends AbstractGatewayTest {

    @LocalManagementPort
    private int managementPort;

    private WebTestClient management() {
        return WebTestClient.bindToServer().baseUrl("http://localhost:" + managementPort).build();
    }

    @Test
    void healthAndPrometheusNeedNoTokenOnTheManagementPort() {
        management().get().uri("/actuator/health/readiness").exchange()
                .expectStatus().isOk()
                .expectBody().jsonPath("$.status").isEqualTo("UP");
        management().get().uri("/actuator/health/liveness").exchange().expectStatus().isOk();
        String metrics = management().get().uri("/actuator/prometheus").exchange()
                .expectStatus().isOk()
                .expectBody(String.class).returnResult().getResponseBody();
        assertThat(metrics).contains("jvm_memory_used_bytes");
    }

    /** P3-SEC-001: only health and prometheus. Any other actuator endpoint is 404 on the management port. */
    @Test
    void infoAndEveryOtherEndpointAreNotExposedOnTheManagementPort() {
        for (String path : new String[] {"/actuator/info", "/actuator/env", "/actuator/beans", "/actuator/gateway"}) {
            management().get().uri(path).exchange().expectStatus().isNotFound();
        }
    }

    @Test
    void thePublicPortServesNoActuator() {
        for (String path : new String[] {"/actuator/health/readiness", "/actuator/info", "/actuator/prometheus"}) {
            webTestClient.get().uri(path).exchange()
                    .expectStatus().isUnauthorized()
                    .expectHeader().valueEquals(GatewayHeaders.REJECTED_BY, GatewayHeaders.GATEWAY);
            authorized().get().uri(path).exchange().expectStatus().isNotFound();
        }
        assertThat(noServiceWasCalled()).isTrue();
    }

    @Test
    void theManagementPortServesNoRoutes() {
        // Only /actuator/** is open there; any other path needs a token, and even with one nothing is routed.
        management().get().uri("/api/v1/course/info").exchange().expectStatus().isUnauthorized();
        management().get().uri("/api/v1/course/info").header("Authorization", "Bearer " + ALL_ROLES_TOKEN)
                .exchange().expectStatus().isNotFound();
        assertThat(noServiceWasCalled()).isTrue();
    }
}
