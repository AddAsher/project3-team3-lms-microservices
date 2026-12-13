package com.syskan.lms.gateway;

import static com.github.tomakehurst.wiremock.client.WireMock.any;
import static com.github.tomakehurst.wiremock.client.WireMock.anyUrl;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.options;
import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;

import com.github.tomakehurst.wiremock.WireMockServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.micrometer.tracing.test.autoconfigure.AutoConfigureTracing;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webtestclient.autoconfigure.AutoConfigureWebTestClient;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.reactive.server.WebTestClient;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * Redis goes down while the gateway runs: requests still go through (fail open, availability over
 * strictness, D-17), quickly, and a WARN says which check was skipped: the two rate limits and the token
 * revocation check, without Spring's per-request stack trace. Own context with its own Redis
 * container, which the test stops.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
    "spring.cloud.config.enabled=false",
    "management.server.port=0",
    "spring.kafka.listener.auto-startup=false"
})
@AutoConfigureWebTestClient
@AutoConfigureTracing
@ExtendWith(OutputCaptureExtension.class)
class RedisDownTest {

    private static final GenericContainer<?> DOOMED_REDIS =
            new GenericContainer<>(DockerImageName.parse("redis:8.12.2-alpine")).withExposedPorts(6379);
    private static final WireMockServer SERVICES = new WireMockServer(options().dynamicPort());

    static {
        DOOMED_REDIS.start();
        SERVICES.start();
        SERVICES.stubFor(any(anyUrl()).willReturn(okJson("{}")));
    }

    @Autowired
    private WebTestClient webTestClient;

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        registry.add("IDENTITY_URI", () -> "http://localhost:" + SERVICES.port());
        registry.add("COURSE_URI", () -> "http://localhost:" + SERVICES.port());
        registry.add("JWKS_URI", TestJwts::jwksUri);
        registry.add("spring.data.redis.host", DOOMED_REDIS::getHost);
        registry.add("spring.data.redis.port", () -> DOOMED_REDIS.getMappedPort(6379));
    }

    @AfterAll
    static void stop() {
        SERVICES.stop();
    }

    @Test
    void requestsStillPassAndAWarnIsLoggedWhenRedisStops(CapturedOutput output) {
        String token = TestJwts.token("LEARNER");
        WebTestClient client = webTestClient.mutate().defaultHeader(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .responseTimeout(Duration.ofSeconds(5)).build();
        // Redis up: counted normally.
        client.get().uri("/api/v1/course/info").exchange()
                .expectStatus().isOk()
                .expectHeader().valueEquals("X-RateLimit-Remaining", "5940");

        DOOMED_REDIS.stop();

        long start = System.nanoTime();
        for (int i = 0; i < 3; i++) {
            client.get().uri("/api/v1/course/info").exchange().expectStatus().isOk();
            webTestClient.post().uri("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON).bodyValue("{}")
                    .exchange().expectStatus().isOk();
        }
        assertThat(Duration.ofNanos(System.nanoTime() - start)).as("fails fast, never hangs")
                .isLessThan(Duration.ofSeconds(5));
        assertThat(output.getOut())
                .contains("WARN")
                .contains("Redis unavailable: user rate limit skipped (fail open)")
                .contains("Redis unavailable: auth-ip rate limit skipped (fail open)")
                .contains("Redis unavailable: token revocation check skipped (fail open)")
                .doesNotContain("Error calling rate limiter lua");
    }
}
