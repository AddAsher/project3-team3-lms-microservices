package com.syskan.lms.gateway;

import static com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import java.util.stream.Stream;

import com.github.tomakehurst.wiremock.verification.LoggedRequest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;

/**
 * P3-GW-002, gateway half: every protected request needs a valid RS256 token (signature from the
 * JWKS, expiry, issuer, audience); the gateway forwards the caller's id and roles as headers it sets
 * itself, never ones the client sent.
 */
class JwtValidationTest extends AbstractGatewayTest {

    private static final String INFO = "/api/v1/course/info";

    @Test
    void validTokenIsForwardedWithIdentityHeadersFromTheToken() {
        String userId = UUID.randomUUID().toString();
        String token = TestJwts.builder().subject(userId).roles("TRAINER", "LEARNER").build();

        withToken(token).get().uri(INFO)
                .header(GatewayHeaders.USER_ID, "00000000-0000-4000-8000-000000000001")
                .header(GatewayHeaders.USER_ROLES, "ADMIN")
                .exchange()
                .expectStatus().isOk()
                .expectHeader().doesNotExist(GatewayHeaders.REJECTED_BY)
                .expectBody().jsonPath("$.service").isEqualTo("course");

        LoggedRequest forwarded = lastRequestTo("course");
        assertThat(forwarded.getHeaders().getHeader(GatewayHeaders.USER_ID).values()).containsExactly(userId);
        assertThat(forwarded.getHeaders().getHeader(GatewayHeaders.USER_ROLES).values())
                .containsExactly("TRAINER,LEARNER");
        assertThat(forwarded.getHeader(HttpHeaders.AUTHORIZATION)).as("token passed on unchanged")
                .isEqualTo("Bearer " + token);
    }

    @Test
    void clientIdentityHeadersAreRemovedOnPublicPathsToo() {
        webTestClient.post().uri("/api/v1/auth/login")
                .header(GatewayHeaders.USER_ID, "00000000-0000-4000-8000-000000000001")
                .header(GatewayHeaders.USER_ROLES, "ADMIN")
                .contentType(MediaType.APPLICATION_JSON).bodyValue("{}")
                .exchange()
                .expectStatus().isOk();

        LoggedRequest forwarded = lastRequestTo("identity");
        assertThat(forwarded.containsHeader(GatewayHeaders.USER_ID)).isFalse();
        assertThat(forwarded.containsHeader(GatewayHeaders.USER_ROLES)).isFalse();
    }

    @Test
    void missingTokenGives401UnauthorizedFromTheGateway() {
        webTestClient.get().uri(INFO).header("X-Request-Id", "req-401").exchange()
                .expectStatus().isUnauthorized()
                .expectHeader().valueEquals(HttpHeaders.WWW_AUTHENTICATE, "Bearer")
                .expectHeader().valueEquals(GatewayHeaders.REJECTED_BY, "api-gateway")
                .expectHeader().valueEquals("X-Request-Id", "req-401")
                .expectHeader().contentTypeCompatibleWith(MediaType.APPLICATION_JSON)
                .expectBody()
                .jsonPath("$.timestamp").isNotEmpty()
                .jsonPath("$.status").isEqualTo(401)
                .jsonPath("$.code").isEqualTo("UNAUTHORIZED")
                .jsonPath("$.message").isEqualTo("Authentication required")
                .jsonPath("$.path").isEqualTo(INFO)
                .jsonPath("$.traceId").isNotEmpty()
                .jsonPath("$.fieldErrors").isEmpty();
        assertThat(noServiceWasCalled()).isTrue();
    }

    @Test
    void nonBearerAuthorizationCountsAsNoToken() {
        webTestClient.get().uri(INFO).header(HttpHeaders.AUTHORIZATION, "Basic dXNlcjpwYXNz").exchange()
                .expectStatus().isUnauthorized()
                .expectBody().jsonPath("$.code").isEqualTo("UNAUTHORIZED");
    }

    static Stream<Arguments> badTokens() {
        Instant longAgo = Instant.now().minus(Duration.ofHours(1));
        return Stream.of(
                Arguments.of("expired", TestJwts.builder().issuedAt(longAgo).build()),
                Arguments.of("wrong issuer", TestJwts.builder().issuer("someone-else").build()),
                Arguments.of("wrong audience", TestJwts.builder().audience("another-api").build()),
                Arguments.of("signed with another key, same kid",
                        TestJwts.builder().signedWith(TestJwts.IMPOSTER_KEY).build()),
                Arguments.of("not a JWT", "not-a-jwt"));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("badTokens")
    void badTokenGives401InvalidToken(String why, String token) {
        withToken(token).get().uri(INFO).exchange()
                .expectStatus().isUnauthorized()
                .expectHeader().valueEquals(GatewayHeaders.REJECTED_BY, "api-gateway")
                .expectHeader().value(HttpHeaders.WWW_AUTHENTICATE,
                        value -> assertThat(value).startsWith("Bearer error=\"invalid_token\""))
                .expectBody()
                .jsonPath("$.status").isEqualTo(401)
                .jsonPath("$.code").isEqualTo("INVALID_TOKEN")
                .jsonPath("$.path").isEqualTo(INFO);
        assertThat(noServiceWasCalled()).isTrue();
    }

    @Test
    void malformedBearerHeaderGives401InvalidToken() {
        webTestClient.get().uri(INFO).header(HttpHeaders.AUTHORIZATION, "Bearer two words").exchange()
                .expectStatus().isUnauthorized()
                .expectBody().jsonPath("$.code").isEqualTo("INVALID_TOKEN");
    }

    @ParameterizedTest(name = "POST {0} needs no token")
    @ValueSource(strings = {"/api/v1/auth/register", "/api/v1/auth/login", "/api/v1/auth/refresh",
        "/api/v1/auth/logout"})
    void publicAuthPathsWorkWithoutAToken(String path) {
        webTestClient.post().uri(path).contentType(MediaType.APPLICATION_JSON).bodyValue("{}").exchange()
                .expectStatus().isOk()
                .expectBody().jsonPath("$.service").isEqualTo("identity");
        service("identity").verify(1, postRequestedFor(urlEqualTo(path)));
    }

    @Test
    void anExpiredTokenOnAPublicPathIsIgnored() {
        // A SPA may send its old token with /auth/refresh: that must not turn the refresh into a 401.
        String expired = TestJwts.builder().issuedAt(Instant.now().minus(Duration.ofHours(1))).build();

        withToken(expired).post().uri("/api/v1/auth/refresh").contentType(MediaType.APPLICATION_JSON)
                .bodyValue("{}").exchange()
                .expectStatus().isOk();
    }

    @Test
    void unknownKidMakesTheGatewayFetchTheJwksAgain() {
        // Warm the cache with the current key, then rotate: identity now also publishes a second key.
        authorized().get().uri(INFO).exchange().expectStatus().isOk();
        int before = TestJwts.jwksRequests();
        TestJwts.publish(TestJwts.KEY, TestJwts.ROTATED_KEY);
        try {
            String rotated = TestJwts.builder().signedWith(TestJwts.ROTATED_KEY).build();

            withToken(rotated).get().uri(INFO).exchange().expectStatus().isOk();

            assertThat(TestJwts.jwksRequests()).isEqualTo(before + 1);
        } finally {
            TestJwts.publish(TestJwts.KEY);
        }
    }

    @Test
    void knownKidUsesTheCachedJwks() {
        authorized().get().uri(INFO).exchange().expectStatus().isOk();
        int before = TestJwts.jwksRequests();

        withToken(TestJwts.token("LEARNER")).get().uri(INFO).exchange().expectStatus().isOk();

        assertThat(TestJwts.jwksRequests()).isEqualTo(before);
    }

    @Test
    void gatewayHealthAndInfoArePublic() {
        webTestClient.get().uri("/actuator/health/liveness").exchange().expectStatus().isOk();
        webTestClient.get().uri("/actuator/info").exchange().expectStatus().isOk();
    }

    @Test
    void otherActuatorEndpointsNeedAToken() {
        webTestClient.get().uri("/actuator/prometheus").exchange()
                .expectStatus().isUnauthorized()
                .expectHeader().valueEquals(GatewayHeaders.REJECTED_BY, "api-gateway");
        // With a token the gateway lets it through (metrics export itself is off in tests: 404, not 401).
        authorized().get().uri("/actuator/prometheus").exchange()
                .expectHeader().doesNotExist(GatewayHeaders.REJECTED_BY);
    }
}
