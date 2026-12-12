package com.syskan.lms.notification.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.interfaces.RSAPrivateKey;
import java.security.interfaces.RSAPublicKey;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.function.Consumer;

import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.RSAKey;
import com.nimbusds.jose.jwk.source.ImmutableJWKSet;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtValidationException;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.oauth2.jwt.NimbusJwtEncoder;

/**
 * Real signed tokens through a decoder with the production validators (issuer, audience, expiry).
 * The decoder is built from an in-test public key instead of the JWKS URI; everything else is the same.
 */
class JwtIssuerAudienceValidationTest {

    private static final String ISSUER = "lms-identity";
    private static final String AUDIENCE = "lms-api";

    private static NimbusJwtEncoder encoder;
    private static JwtDecoder decoder;

    @BeforeAll
    static void createKeysEncoderAndDecoder() throws Exception {
        KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        KeyPair keyPair = generator.generateKeyPair();
        RSAKey rsaKey = new RSAKey.Builder((RSAPublicKey) keyPair.getPublic())
                .privateKey((RSAPrivateKey) keyPair.getPrivate())
                .keyID("test-key")
                .build();
        encoder = new NimbusJwtEncoder(new ImmutableJWKSet<>(new JWKSet(rsaKey)));

        NimbusJwtDecoder nimbus = NimbusJwtDecoder.withPublicKey((RSAPublicKey) keyPair.getPublic()).build();
        nimbus.setJwtValidator(SecurityConfig.tokenValidator(ISSUER, AUDIENCE));
        decoder = nimbus;
    }

    @Test
    void validTokenIsAccepted() {
        Jwt jwt = decoder.decode(token(claims -> { }));

        assertThat(jwt.getSubject()).isEqualTo("user-1");
        assertThat(jwt.getAudience()).contains(AUDIENCE);
    }

    @Test
    void audienceListContainingTheExpectedAudienceIsAccepted() {
        Jwt jwt = decoder.decode(token(claims -> claims.audience(List.of("other-api", AUDIENCE))));

        assertThat(jwt.getAudience()).containsExactly("other-api", AUDIENCE);
    }

    @Test
    void wrongIssuerIsRejected() {
        String token = token(claims -> claims.issuer("someone-else"));

        assertThatThrownBy(() -> decoder.decode(token))
                .isInstanceOf(JwtValidationException.class)
                .hasMessageContaining("iss");
    }

    @Test
    void wrongAudienceIsRejected() {
        String token = token(claims -> claims.audience(List.of("other-api")));

        assertThatThrownBy(() -> decoder.decode(token))
                .isInstanceOf(JwtValidationException.class)
                .hasMessageContaining("aud");
    }

    @Test
    void missingAudienceIsRejected() {
        String token = token(claims -> claims.claims(all -> all.remove("aud")));

        assertThatThrownBy(() -> decoder.decode(token))
                .isInstanceOf(JwtValidationException.class)
                .hasMessageContaining("aud");
    }

    @Test
    void expiredTokenIsRejected() {
        Instant past = Instant.now().minus(1, ChronoUnit.HOURS);
        String token = token(claims -> claims.issuedAt(past.minus(15, ChronoUnit.MINUTES)).expiresAt(past));

        assertThatThrownBy(() -> decoder.decode(token))
                .isInstanceOf(JwtValidationException.class)
                .hasMessageContaining("expired");
    }

    /** A valid token (right issuer, audience and expiry); the customizer breaks one part of it. */
    private static String token(Consumer<JwtClaimsSet.Builder> customizer) {
        Instant now = Instant.now();
        JwtClaimsSet.Builder claims = JwtClaimsSet.builder()
                .issuer(ISSUER)
                .audience(List.of(AUDIENCE))
                .subject("user-1")
                .claim(SecurityConfig.ROLES_CLAIM, List.of("LEARNER"))
                .issuedAt(now)
                .expiresAt(now.plus(15, ChronoUnit.MINUTES));
        customizer.accept(claims);
        JwsHeader header = JwsHeader.with(SignatureAlgorithm.RS256).keyId("test-key").build();
        return encoder.encode(JwtEncoderParameters.from(header, claims.build())).getTokenValue();
    }
}
