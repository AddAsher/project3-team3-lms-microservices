package com.syskan.lms.gateway;

import static com.github.tomakehurst.wiremock.client.WireMock.any;
import static com.github.tomakehurst.wiremock.client.WireMock.anyUrl;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.options;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Supplier;

import com.github.tomakehurst.wiremock.WireMockServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.micrometer.tracing.test.autoconfigure.AutoConfigureTracing;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webtestclient.autoconfigure.AutoConfigureWebTestClient;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.reactive.server.EntityExchangeResult;
import org.springframework.test.web.reactive.server.WebTestClient;

/**
 * NFR-009 with the real limits (100 per minute per user, 20 per minute per IP on /auth/**) against a
 * Testcontainers Redis. Own context and Redis database.
 *
 * <p>Redis refills the buckets once per whole second (on the gateway's clock), so each burst starts right
 * after a second begins and is repeated, on an emptied database, if it ran into the next second: otherwise
 * a refill in the middle could let request 101 through and the test would be flaky.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
    "spring.cloud.config.enabled=false",
    "management.server.port=0",
    "spring.kafka.listener.auto-startup=false"
})
@AutoConfigureWebTestClient
@AutoConfigureTracing
class RateLimitTest {

    private static final int REDIS_DB = 1;
    private static final WireMockServer SERVICES = new WireMockServer(options().dynamicPort());

    static {
        SERVICES.start();
        SERVICES.stubFor(any(anyUrl()).willReturn(okJson("{}")));
    }

    @Autowired
    private WebTestClient webTestClient;

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        for (String service : new String[] {"IDENTITY", "COURSE"}) {
            registry.add(service + "_URI", () -> "http://localhost:" + SERVICES.port());
        }
        registry.add("JWKS_URI", TestJwts::jwksUri);
        TestRedis.register(registry, REDIS_DB);
    }

    @AfterAll
    static void stop() {
        SERVICES.stop();
    }

    @BeforeEach
    void emptyTheBuckets() {
        TestRedis.cli(REDIS_DB, "FLUSHDB");
    }

    @Test
    void request101InAMinuteFromOneUserGets429WithRetryAfter() {
        List<EntityExchangeResult<byte[]>> results = burst(101, () -> {
            String token = TestJwts.token("LEARNER");
            return () -> withToken(token).get().uri("/api/v1/course/info");
        });

        assertThat(statuses(results.subList(0, 100))).containsOnly(200);
        EntityExchangeResult<byte[]> refused = results.get(100);
        assertThat(refused.getStatus().value()).isEqualTo(429);
        HttpHeaders headers = refused.getResponseHeaders();
        assertThat(headers.getFirst(HttpHeaders.RETRY_AFTER)).isEqualTo("1");
        assertThat(headers.getFirst(GatewayHeaders.REJECTED_BY)).isEqualTo(GatewayHeaders.GATEWAY);
        assertThat(headers.getFirst("X-RateLimit-Remaining")).isEqualTo("0");
        assertThat(headers.getFirst("X-RateLimit-Replenish-Rate")).isEqualTo("100");
        assertThat(headers.getFirst("X-RateLimit-Burst-Capacity")).isEqualTo("6000");
        assertThat(headers.getFirst("X-RateLimit-Requested-Tokens")).isEqualTo("60");
        assertThat(new String(refused.getResponseBodyContent()))
                .contains("\"status\":429", "\"code\":\"RATE_LIMITED\"", "\"path\":\"/api/v1/course/info\"");
    }

    @Test
    void theUserLimitCountsEveryRouteTogether() {
        List<EntityExchangeResult<byte[]>> results = burst(101, () -> {
            String token = TestJwts.token("LEARNER");
            int[] count = {0};
            return () -> withToken(token).get()
                    .uri(count[0]++ % 2 == 0 ? "/api/v1/course/info" : "/api/v1/users/me");
        });

        assertThat(statuses(results.subList(0, 100))).containsOnly(200);
        assertThat(results.get(100).getStatus().value()).isEqualTo(429);
    }

    @Test
    void twoUsersDoNotShareABucket() {
        String userA = TestJwts.token("LEARNER");
        List<EntityExchangeResult<byte[]>> results =
                burst(101, () -> () -> withToken(userA).get().uri("/api/v1/course/info"));
        assertThat(results.get(100).getStatus().value()).isEqualTo(429);

        withToken(TestJwts.token("LEARNER")).get().uri("/api/v1/course/info").exchange()
                .expectStatus().isOk();
    }

    @Test
    void request21ToSignInFromOneIpGets429WithRetryAfter() {
        List<EntityExchangeResult<byte[]>> results = burst(21, () -> this::login);

        assertThat(statuses(results.subList(0, 20))).containsOnly(200);
        EntityExchangeResult<byte[]> refused = results.get(20);
        assertThat(refused.getStatus().value()).isEqualTo(429);
        // 60 tokens per request, 20 added per second: 3 s until the next sign-in is allowed.
        assertThat(refused.getResponseHeaders().getFirst(HttpHeaders.RETRY_AFTER)).isEqualTo("3");
        assertThat(refused.getResponseHeaders().getFirst(GatewayHeaders.REJECTED_BY)).isEqualTo(GatewayHeaders.GATEWAY);
        assertThat(new String(refused.getResponseBodyContent())).contains("\"code\":\"RATE_LIMITED\"");
    }

    @Test
    void theSignInLimitDoesNotTouchOtherRoutesOrPreflight() {
        List<EntityExchangeResult<byte[]>> results = burst(21, () -> this::login);
        assertThat(results.get(20).getStatus().value()).isEqualTo(429);

        withToken(TestJwts.token("LEARNER")).get().uri("/api/v1/course/info").exchange()
                .expectStatus().isOk();
        webTestClient.options().uri("/api/v1/auth/login")
                .header(HttpHeaders.ORIGIN, "http://localhost:5173")
                .header(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, "POST")
                .exchange()
                .expectStatus().isOk();
    }

    @Test
    void signInsDoNotCountAgainstAUsersLimit() {
        // An authenticated client signing in again: its token is not read on /auth/**, so no user bucket.
        String token = TestJwts.builder().subject("00000000-0000-4000-8000-000000000042").build();
        for (int i = 0; i < 5; i++) {
            withToken(token).post().uri("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                    .bodyValue("{}").exchange().expectStatus().isOk();
        }

        assertThat(TestRedis.cli(REDIS_DB, "EXISTS",
                "request_rate_limiter.{user.00000000-0000-4000-8000-000000000042}.tokens")).isEqualTo("0");
        assertThat(TestRedis.cli(REDIS_DB, "EXISTS", "request_rate_limiter.{auth-ip.127.0.0.1}.tokens"))
                .isEqualTo("1");
    }

    private WebTestClient.RequestHeadersSpec<?> login() {
        return webTestClient.post().uri("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                .bodyValue("{\"email\":\"nobody@example.test\",\"password\":\"x\"}");
    }

    private WebTestClient withToken(String token) {
        return webTestClient.mutate().defaultHeader(HttpHeaders.AUTHORIZATION, "Bearer " + token).build();
    }

    /**
     * Sends {@code count} requests one after another, starting just after a second begins. If the burst
     * crossed into the next second (a bucket refill), it empties Redis and tries again, up to 5 times.
     *
     * @param newCaller makes a fresh request source for each attempt
     */
    private List<EntityExchangeResult<byte[]>> burst(int count,
            Supplier<Supplier<WebTestClient.RequestHeadersSpec<?>>> newCaller) {
        for (int attempt = 1; ; attempt++) {
            Supplier<WebTestClient.RequestHeadersSpec<?>> request = newCaller.get();
            long second = waitForTheStartOfASecond();
            List<EntityExchangeResult<byte[]>> results = new ArrayList<>();
            for (int i = 0; i < count; i++) {
                results.add(request.get().exchange().expectBody().returnResult());
            }
            if (System.currentTimeMillis() / 1000 == second || attempt == 5) {
                return results;
            }
            TestRedis.cli(REDIS_DB, "FLUSHDB");
        }
    }

    private static long waitForTheStartOfASecond() {
        long now = System.currentTimeMillis();
        long next = (now / 1000 + 1) * 1000;
        try {
            Thread.sleep(next - now);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        return System.currentTimeMillis() / 1000;
    }

    private static List<Integer> statuses(List<EntityExchangeResult<byte[]>> results) {
        return results.stream().map(result -> result.getStatus().value()).toList();
    }
}
