package com.syskan.lms.gateway.security;

import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.getRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.client.WireMock.serverError;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.options;
import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;

import com.github.tomakehurst.wiremock.WireMockServer;
import com.nimbusds.jose.JOSEException;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.jwk.JWK;
import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.RSAKey;
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.reactive.function.client.WebClient;
import reactor.test.StepVerifier;

/** The JWKS cache: 5-minute lifetime, refetch on an unknown kid (with a cooldown), errors passed on. */
class CachingJwkSourceTest {

    private static final String PATH = "/.well-known/jwks.json";
    private static final Duration TTL = Duration.ofMinutes(5);
    private static final Duration COOLDOWN = Duration.ofSeconds(10);

    private final RSAKey keyA = key("key-a");
    private final RSAKey keyB = key("key-b");
    private final MutableClock clock = new MutableClock(Instant.parse("2026-12-12T10:00:00Z"));
    private WireMockServer jwks;
    private CachingJwkSource source;

    @BeforeEach
    void start() {
        jwks = new WireMockServer(options().dynamicPort());
        jwks.start();
        publish(keyA);
        source = new CachingJwkSource(WebClient.create(), "http://localhost:" + jwks.port() + PATH, TTL, COOLDOWN,
                Duration.ofSeconds(2), clock);
    }

    @AfterEach
    void stop() {
        jwks.stop();
    }

    @Test
    void firstUseFetchesAndLaterUsesTheCache() {
        assertThat(keysFor("key-a")).extracting(JWK::getKeyID).containsExactly("key-a");
        clock.advance(TTL.minusSeconds(1));
        assertThat(keysFor("key-a")).hasSize(1);

        assertThat(fetches()).isEqualTo(1);
    }

    @Test
    void cacheExpiresAfterItsLifetime() {
        keysFor("key-a");
        clock.advance(TTL);

        keysFor("key-a");

        assertThat(fetches()).isEqualTo(2);
    }

    @Test
    void unknownKidRefetchesOnceTheCooldownHasPassed() {
        keysFor("key-a");
        publish(keyA, keyB);
        clock.advance(COOLDOWN);

        assertThat(keysFor("key-b")).extracting(JWK::getKeyID).containsExactly("key-b");
        assertThat(fetches()).isEqualTo(2);
    }

    @Test
    void unknownKidWithinTheCooldownDoesNotRefetch() {
        keysFor("key-a");
        publish(keyA, keyB);
        clock.advance(COOLDOWN.minusSeconds(1));

        assertThat(keysFor("key-b")).isEmpty();
        assertThat(fetches()).isEqualTo(1);
    }

    @Test
    void kidStillUnknownAfterARefetchGivesNoKeys() {
        keysFor("key-a");
        clock.advance(COOLDOWN);

        assertThat(keysFor("no-such-kid")).isEmpty();
        assertThat(fetches()).isEqualTo(2);
    }

    @Test
    void fetchErrorIsPassedOn() {
        jwks.stubFor(get(urlEqualTo(PATH)).willReturn(serverError()));

        StepVerifier.create(source.apply(jwt("key-a"))).expectError().verify();
    }

    @Test
    void unparsableJwksIsAnError() {
        jwks.stubFor(get(urlEqualTo(PATH)).willReturn(okJson("{\"keys\": \"not a list\"}")));

        StepVerifier.create(source.apply(jwt("key-a"))).expectError(IllegalStateException.class).verify();
    }

    @Test
    void failedRefreshAfterExpiryIsAnErrorNotAStaleKey() {
        keysFor("key-a");
        clock.advance(TTL);
        jwks.stubFor(get(urlEqualTo(PATH)).willReturn(serverError()));

        StepVerifier.create(source.apply(jwt("key-a"))).expectError().verify();
    }

    @Test
    void slowJwksTimesOut() {
        jwks.stubFor(get(urlEqualTo(PATH)).willReturn(okJson("{\"keys\":[]}").withFixedDelay(1_000)));
        CachingJwkSource impatient = new CachingJwkSource(WebClient.create(),
                "http://localhost:" + jwks.port() + PATH, TTL, COOLDOWN, Duration.ofMillis(200), clock);

        StepVerifier.create(impatient.apply(jwt("key-a"))).expectError().verify(Duration.ofSeconds(5));
    }

    private List<JWK> keysFor(String kid) {
        return source.apply(jwt(kid)).collectList().block();
    }

    private int fetches() {
        return jwks.findAll(getRequestedFor(urlEqualTo(PATH))).size();
    }

    private void publish(RSAKey... keys) {
        List<JWK> publicKeys = java.util.Arrays.stream(keys).map(k -> (JWK) k.toPublicJWK()).toList();
        jwks.stubFor(get(urlEqualTo(PATH)).willReturn(okJson(new JWKSet(publicKeys).toString())));
    }

    private static SignedJWT jwt(String kid) {
        return new SignedJWT(new JWSHeader.Builder(JWSAlgorithm.RS256).keyID(kid).build(),
                new JWTClaimsSet.Builder().subject("x").build());
    }

    private static RSAKey key(String kid) {
        try {
            return new RSAKeyGenerator(2048).keyID(kid).generate();
        } catch (JOSEException e) {
            throw new IllegalStateException(e);
        }
    }

    /** A clock the test moves forward by hand. */
    static final class MutableClock extends Clock {
        private Instant now;

        MutableClock(Instant start) {
            this.now = start;
        }

        void advance(Duration duration) {
            now = now.plus(duration);
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }
}
