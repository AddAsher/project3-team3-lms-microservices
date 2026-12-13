package com.syskan.lms.gateway;

import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.getRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.options;

import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.Date;
import java.util.List;
import java.util.UUID;

import com.github.tomakehurst.wiremock.WireMockServer;
import com.nimbusds.jose.JOSEException;
import com.nimbusds.jose.JOSEObjectType;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.RSASSASigner;
import com.nimbusds.jose.jwk.JWK;
import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.RSAKey;
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;

/**
 * Test tokens signed like identity-service's (RS256, {@code kid} in the header, claims {@code sub},
 * {@code roles}, {@code iss}, {@code aud}, {@code iat}, {@code exp}, {@code jti}), with a key pair made
 * in the test. A WireMock server plays identity's JWKS endpoint and publishes the public half.
 */
final class TestJwts {

    static final String ISSUER = "lms-identity";
    static final String AUDIENCE = "lms-api";
    static final String JWKS_PATH = "/.well-known/jwks.json";

    /** The key the JWKS publishes. */
    static final RSAKey KEY = newKey("gateway-test-key-1");
    /** Same kid as {@link #KEY} but a different key pair: its signatures must not verify. */
    static final RSAKey IMPOSTER_KEY = newKey("gateway-test-key-1");
    /** A second key, as after a key rotation: only in the JWKS once a test publishes it. */
    static final RSAKey ROTATED_KEY = newKey("gateway-test-key-2");

    static final WireMockServer JWKS = new WireMockServer(options().dynamicPort());

    static {
        JWKS.start();
        publish(KEY);
        Runtime.getRuntime().addShutdownHook(new Thread(JWKS::stop));
    }

    private TestJwts() {
    }

    static String jwksUri() {
        return "http://localhost:" + JWKS.port() + JWKS_PATH;
    }

    /** Makes the JWKS endpoint list exactly these keys (public halves only). */
    static void publish(RSAKey... keys) {
        List<JWK> publicKeys = Arrays.stream(keys).map(key -> (JWK) key.toPublicJWK()).toList();
        JWKS.stubFor(get(urlEqualTo(JWKS_PATH)).willReturn(okJson(new JWKSet(publicKeys).toString())));
    }

    static int jwksRequests() {
        return JWKS.findAll(getRequestedFor(urlEqualTo(JWKS_PATH))).size();
    }

    /** A valid token for a new random user with these roles. */
    static String token(String... roles) {
        return builder().roles(roles).build();
    }

    static Builder builder() {
        return new Builder();
    }

    private static RSAKey newKey(String kid) {
        try {
            return new RSAKeyGenerator(2048).keyID(kid).generate();
        } catch (JOSEException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Fluent token builder; every field starts at a valid default. */
    static final class Builder {
        private String subject = UUID.randomUUID().toString();
        private List<String> roles = List.of("LEARNER");
        private String issuer = ISSUER;
        private String audience = AUDIENCE;
        private Instant issuedAt = Instant.now();
        private Instant expiresAt = issuedAt.plus(Duration.ofMinutes(15));
        private RSAKey key = KEY;

        Builder subject(String subject) {
            this.subject = subject;
            return this;
        }

        Builder roles(String... roles) {
            this.roles = List.of(roles);
            return this;
        }

        Builder issuer(String issuer) {
            this.issuer = issuer;
            return this;
        }

        Builder audience(String audience) {
            this.audience = audience;
            return this;
        }

        /** Sets iat and moves exp to 15 minutes later, as identity does. */
        Builder issuedAt(Instant issuedAt) {
            this.issuedAt = issuedAt;
            this.expiresAt = issuedAt.plus(Duration.ofMinutes(15));
            return this;
        }

        Builder expiresAt(Instant expiresAt) {
            this.expiresAt = expiresAt;
            return this;
        }

        Builder signedWith(RSAKey key) {
            this.key = key;
            return this;
        }

        String build() {
            JWTClaimsSet claims = new JWTClaimsSet.Builder()
                    .subject(subject)
                    .issuer(issuer)
                    .audience(List.of(audience))
                    .issueTime(Date.from(issuedAt))
                    .expirationTime(Date.from(expiresAt))
                    .jwtID(UUID.randomUUID().toString())
                    .claim("roles", roles)
                    .claim("status", "ACTIVE")
                    .build();
            JWSHeader header = new JWSHeader.Builder(JWSAlgorithm.RS256)
                    .keyID(key.getKeyID())
                    .type(JOSEObjectType.JWT)
                    .build();
            SignedJWT jwt = new SignedJWT(header, claims);
            try {
                jwt.sign(new RSASSASigner(key));
            } catch (JOSEException e) {
                throw new IllegalStateException(e);
            }
            return jwt.serialize();
        }
    }
}
