package com.syskan.lms.gateway;

import static com.github.tomakehurst.wiremock.client.WireMock.any;
import static com.github.tomakehurst.wiremock.client.WireMock.anyUrl;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.options;
import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.net.ServerSocket;
import java.time.Duration;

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
 * A service that is down gives 503 JSON quickly; one that does not answer in time gives 504 JSON.
 * Own Spring context: review points at a closed port, notification at a host that does not exist,
 * course at a WireMock that answers too slowly for a shortened response timeout.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
    "spring.cloud.config.enabled=false",
    "management.server.port=0",
    "spring.kafka.listener.auto-startup=false",
    "NOTIFICATION_URI=http://no-such-service.invalid:8086",
    "spring.cloud.gateway.server.webflux.httpclient.response-timeout=500ms"
})
@AutoConfigureWebTestClient
@AutoConfigureTracing
class GatewayServiceDownTest {

    private static final WireMockServer SLOW_COURSE = new WireMockServer(options().dynamicPort());

    static {
        SLOW_COURSE.start();
        SLOW_COURSE.stubFor(any(anyUrl()).willReturn(okJson("{}").withFixedDelay(3_000)));
    }

    @Autowired
    private WebTestClient webTestClient;

    @DynamicPropertySource
    static void routes(DynamicPropertyRegistry registry) throws IOException {
        int closedPort;
        try (ServerSocket socket = new ServerSocket(0)) {
            closedPort = socket.getLocalPort();
        }
        registry.add("REVIEW_URI", () -> "http://localhost:" + closedPort);
        registry.add("RAG_ASSISTANT_URI", () -> "http://localhost:" + closedPort);
        registry.add("COURSE_URI", () -> "http://localhost:" + SLOW_COURSE.port());
        registry.add("JWKS_URI", TestJwts::jwksUri);
        TestRedis.register(registry, 2);
    }

    /** Requests carry a valid token, so they get past the gateway's security to the routing. */
    private WebTestClient client() {
        return webTestClient.mutate()
                .defaultHeader(HttpHeaders.AUTHORIZATION, "Bearer " + TestJwts.token("LEARNER", "TRAINER", "ADMIN"))
                .build();
    }

    @AfterAll
    static void stopWireMock() {
        SLOW_COURSE.stop();
    }

    @Test
    void stoppedServiceGives503JsonWithinTheConnectTimeout() {
        long start = System.nanoTime();

        client().get().uri("/api/v1/review/info").header(RequestIdWebFilter.HEADER, "req-503").exchange()
                .expectStatus().isEqualTo(503)
                .expectHeader().contentTypeCompatibleWith(MediaType.APPLICATION_JSON)
                .expectHeader().valueEquals(RequestIdWebFilter.HEADER, "req-503")
                .expectHeader().valueEquals(GatewayHeaders.REJECTED_BY, "api-gateway")
                .expectBody()
                .jsonPath("$.status").isEqualTo(503)
                .jsonPath("$.code").isEqualTo("SERVICE_UNAVAILABLE")
                .jsonPath("$.message").isEqualTo("The service is not available. Try again later")
                .jsonPath("$.path").isEqualTo("/api/v1/review/info")
                .jsonPath("$.traceId").isNotEmpty()
                .jsonPath("$.fieldErrors").isEmpty();

        // Connect timeout is 2 s; allow some slack for a slow CI machine.
        assertThat(Duration.ofNanos(System.nanoTime() - start)).isLessThan(Duration.ofSeconds(4));
    }

    @Test
    void serviceWhoseHostDoesNotResolveGives503Json() {
        client().get().uri("/api/v1/notifications").exchange()
                .expectStatus().isEqualTo(503)
                .expectBody()
                .jsonPath("$.code").isEqualTo("SERVICE_UNAVAILABLE")
                .jsonPath("$.path").isEqualTo("/api/v1/notifications");
    }

    @Test
    void aQuestionWhileTheAssistantIsDownGives503Json() {
        client().post().uri("/api/v1/ask").contentType(MediaType.APPLICATION_JSON).bodyValue("{}").exchange()
                .expectStatus().isEqualTo(503)
                .expectHeader().valueEquals(GatewayHeaders.REJECTED_BY, "api-gateway")
                .expectBody()
                .jsonPath("$.code").isEqualTo("SERVICE_UNAVAILABLE")
                .jsonPath("$.path").isEqualTo("/api/v1/ask");
    }

    @Test
    void slowServiceGives504Json() {
        client().get().uri("/api/v1/courses").exchange()
                .expectStatus().isEqualTo(504)
                .expectHeader().contentTypeCompatibleWith(MediaType.APPLICATION_JSON)
                .expectBody()
                .jsonPath("$.status").isEqualTo(504)
                .jsonPath("$.code").isEqualTo("GATEWAY_TIMEOUT")
                .jsonPath("$.path").isEqualTo("/api/v1/courses");
    }
}
