package com.syskan.lms.gateway;

import static com.github.tomakehurst.wiremock.client.WireMock.any;
import static com.github.tomakehurst.wiremock.client.WireMock.anyUrl;
import static com.github.tomakehurst.wiremock.client.WireMock.serverError;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.options;

import com.github.tomakehurst.wiremock.WireMockServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.micrometer.tracing.test.autoconfigure.AutoConfigureTracing;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webtestclient.autoconfigure.AutoConfigureWebTestClient;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.reactive.server.WebTestClient;

/**
 * identity-service is up but its JWKS endpoint fails (500): the gateway can't check any token, so it
 * answers 503 SERVICE_UNAVAILABLE, never 500 or 401. Own context: the JWKS URI points at a failing server.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"spring.cloud.config.enabled=false", "spring.kafka.listener.auto-startup=false",
            "management.server.port=0"})
@AutoConfigureWebTestClient
@AutoConfigureTracing
class JwksUnavailableTest {

    private static final WireMockServer BROKEN_JWKS = new WireMockServer(options().dynamicPort());

    static {
        BROKEN_JWKS.start();
        BROKEN_JWKS.stubFor(any(anyUrl()).willReturn(serverError()));
    }

    @Autowired
    private WebTestClient webTestClient;

    @DynamicPropertySource
    static void jwks(DynamicPropertyRegistry registry) {
        registry.add("JWKS_URI", () -> "http://localhost:" + BROKEN_JWKS.port() + TestJwts.JWKS_PATH);
        TestRedis.register(registry, 3);
    }

    @AfterAll
    static void stop() {
        BROKEN_JWKS.stop();
    }

    @Test
    void jwksFailureGives503ServiceUnavailable() {
        webTestClient.get().uri("/api/v1/course/info")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + TestJwts.token("LEARNER"))
                .exchange()
                .expectStatus().isEqualTo(503)
                .expectHeader().valueEquals(GatewayHeaders.REJECTED_BY, "api-gateway")
                .expectHeader().contentTypeCompatibleWith(MediaType.APPLICATION_JSON)
                .expectBody()
                .jsonPath("$.status").isEqualTo(503)
                .jsonPath("$.code").isEqualTo("SERVICE_UNAVAILABLE")
                .jsonPath("$.path").isEqualTo("/api/v1/course/info")
                .jsonPath("$.traceId").isNotEmpty();
    }

    @Test
    void requestWithoutATokenIsStill401() {
        webTestClient.get().uri("/api/v1/course/info").exchange()
                .expectStatus().isUnauthorized()
                .expectBody().jsonPath("$.code").isEqualTo("UNAUTHORIZED");
    }
}
