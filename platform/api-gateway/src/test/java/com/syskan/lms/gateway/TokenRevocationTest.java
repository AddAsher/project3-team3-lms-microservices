package com.syskan.lms.gateway;

import static com.github.tomakehurst.wiremock.client.WireMock.any;
import static com.github.tomakehurst.wiremock.client.WireMock.anyUrl;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.options;
import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Map;
import java.util.UUID;
import java.util.function.BooleanSupplier;

import com.github.tomakehurst.wiremock.WireMockServer;
import org.apache.kafka.common.serialization.StringSerializer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.micrometer.tracing.test.autoconfigure.AutoConfigureTracing;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webtestclient.autoconfigure.AutoConfigureWebTestClient;
import org.springframework.http.HttpHeaders;
import org.springframework.kafka.core.DefaultKafkaProducerFactory;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.test.EmbeddedKafkaBroker;
import org.springframework.kafka.test.context.EmbeddedKafka;
import org.springframework.kafka.test.utils.KafkaTestUtils;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.reactive.server.WebTestClient;

/**
 * Token revocation end to end inside the gateway: identity's events on an embedded Kafka broker, markers in
 * the test Redis, requests through the real security chain. One partition, so events arrive in the order
 * sent and a "sentinel" event shows that everything before it was handled.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
    "spring.cloud.config.enabled=false",
    "management.server.port=0",
    "LMS_RATE_LIMIT_USER_PER_MINUTE=100000"
})
@EmbeddedKafka(partitions = 1, topics = TokenRevocationTest.TOPIC,
        bootstrapServersProperty = "spring.kafka.bootstrap-servers")
@AutoConfigureWebTestClient
@AutoConfigureTracing
@ExtendWith(OutputCaptureExtension.class)
class TokenRevocationTest {

    static final String TOPIC = "lms.identity.events";
    private static final int DATABASE = 4;
    private static final Duration WAIT = Duration.ofSeconds(20);
    private static final WireMockServer COURSE = new WireMockServer(options().dynamicPort());

    static {
        COURSE.start();
        COURSE.stubFor(any(anyUrl()).willReturn(okJson("{\"service\":\"course-service\"}")));
    }

    @Autowired
    private WebTestClient webTestClient;

    @Autowired
    private EmbeddedKafkaBroker broker;

    private KafkaTemplate<String, String> kafka;

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        registry.add("COURSE_URI", () -> "http://localhost:" + COURSE.port());
        registry.add("JWKS_URI", TestJwts::jwksUri);
        TestRedis.register(registry, DATABASE);
    }

    @BeforeEach
    void setUp() {
        TestJwts.publish(TestJwts.KEY);
        Map<String, Object> props = KafkaTestUtils.producerProps(broker);
        kafka = new KafkaTemplate<>(
                new DefaultKafkaProducerFactory<>(props, new StringSerializer(), new StringSerializer()));
    }

    @AfterEach
    void closeProducer() {
        kafka.destroy();
    }

    @AfterAll
    static void stop() {
        COURSE.stop();
    }

    @Test
    void aRoleChangeRevokesThatUsersOlderTokensOnly() {
        Instant change = Instant.now().truncatedTo(ChronoUnit.SECONDS).minusSeconds(10);
        String user = UUID.randomUUID().toString();
        String olderToken = token(user, change.minusSeconds(50));
        String otherUsersToken = token(UUID.randomUUID().toString(), change.minusSeconds(50));
        call(olderToken).expectStatus().isOk();

        send(user, event("UserRolesChanged", user, change.plusMillis(700)));
        await(() -> status(olderToken) == 401);

        call(olderToken).expectStatus().isUnauthorized()
                .expectHeader().valueEquals(GatewayHeaders.REJECTED_BY, GatewayHeaders.GATEWAY)
                .expectHeader().valueEquals(HttpHeaders.WWW_AUTHENTICATE,
                        "Bearer error=\"invalid_token\", error_description=\"The access token was revoked\"")
                .expectBody()
                .jsonPath("$.status").isEqualTo(401)
                .jsonPath("$.code").isEqualTo("TOKEN_REVOKED")
                .jsonPath("$.message").isEqualTo("Your access was changed. Please sign in again.")
                .jsonPath("$.path").isEqualTo("/api/v1/course/info");
        // Same second as the change (iat has whole seconds; D-17) or later: a token from signing in again.
        call(token(user, change)).expectStatus().isOk();
        call(token(user, Instant.now())).expectStatus().isOk();
        call(otherUsersToken).expectStatus().isOk();
        assertThat(TestRedis.cli(DATABASE, "GET", "lms:tokens-valid-after:" + user))
                .isEqualTo(Long.toString(change.getEpochSecond()));
        assertThat(Long.parseLong(TestRedis.cli(DATABASE, "TTL", "lms:tokens-valid-after:" + user)))
                .isBetween(1L, 1200L);
    }

    @Test
    void aStatusChangeRevokesTooAndBeatsTheRoleCheck() {
        String user = UUID.randomUUID().toString();
        String adminToken = TestJwts.builder().subject(user).roles("ADMIN")
                .issuedAt(Instant.now().minusSeconds(60)).build();

        send(user, event("UserStatusChanged", user, Instant.now().minusSeconds(5)));
        await(() -> status(adminToken) == 401);

        // A revoked token is 401 even where its roles would have been enough or not enough.
        webTestClient.get().uri("/api/v1/admin/users").header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .exchange().expectStatus().isUnauthorized()
                .expectBody().jsonPath("$.code").isEqualTo("TOKEN_REVOKED");
    }

    @Test
    void duplicateAndOlderEventsNeverMoveTheMarkerBack() {
        String user = UUID.randomUUID().toString();
        Instant later = Instant.now().truncatedTo(ChronoUnit.SECONDS).minusSeconds(5);

        send(user, event("UserRolesChanged", user, later));
        send(user, event("UserStatusChanged", user, later.minusSeconds(30)));
        send(user, event("UserRolesChanged", user, later));
        handledUpToHere();

        assertThat(TestRedis.cli(DATABASE, "GET", "lms:tokens-valid-after:" + user))
                .isEqualTo(Long.toString(later.getEpochSecond()));
    }

    @Test
    void brokenOtherAndOldMessagesAreSkippedAndTheListenerKeepsGoing(CapturedOutput output) {
        String registered = UUID.randomUUID().toString();
        String old = UUID.randomUUID().toString();

        send("x", "this is not JSON");
        send("x", null);
        send("x", "{\"eventType\": \"UserRolesChanged\", \"payload\": {}}");
        send(registered, event("UserRegistered", registered, Instant.now()));
        send(old, event("UserRolesChanged", old, Instant.now().minus(Duration.ofHours(1))));
        handledUpToHere();

        assertThat(TestRedis.cli(DATABASE, "EXISTS", "lms:tokens-valid-after:" + registered)).isEqualTo("0");
        assertThat(TestRedis.cli(DATABASE, "EXISTS", "lms:tokens-valid-after:" + old)).isEqualTo("0");
        assertThat(output.getOut())
                .contains("Skipped a broken message on " + TOPIC)
                .contains("not JSON")
                .contains("empty message")
                .contains("no payload.userId");
    }

    /** Sends one more event and waits for its marker: with one partition, everything sent before is handled. */
    private void handledUpToHere() {
        String sentinel = UUID.randomUUID().toString();
        send(sentinel, event("UserRolesChanged", sentinel, Instant.now()));
        await(() -> !TestRedis.cli(DATABASE, "GET", "lms:tokens-valid-after:" + sentinel).isEmpty());
    }

    private void send(String key, String value) {
        kafka.send(TOPIC, key, value).join();
    }

    private static String event(String type, String userId, Instant occurredAt) {
        return """
                {"eventId": "%s", "eventType": "%s", "schemaVersion": 1, "occurredAt": "%s", "traceId": "abc",
                 "payload": {"userId": "%s", "changedBy": "%s"}}
                """.formatted(UUID.randomUUID(), type, occurredAt, userId, UUID.randomUUID());
    }

    private static String token(String user, Instant issuedAt) {
        return TestJwts.builder().subject(user).roles("LEARNER").issuedAt(issuedAt).build();
    }

    private WebTestClient.ResponseSpec call(String token) {
        return webTestClient.get().uri("/api/v1/course/info").header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .exchange();
    }

    private int status(String token) {
        return call(token).returnResult(Void.class).getStatus().value();
    }

    private static void await(BooleanSupplier condition) {
        long deadline = System.nanoTime() + WAIT.toNanos();
        while (!condition.getAsBoolean()) {
            assertThat(System.nanoTime()).as("condition met within %s", WAIT).isLessThan(deadline);
            try {
                Thread.sleep(100);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException(e);
            }
        }
    }
}
