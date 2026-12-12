package com.syskan.lms.identity.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Set;
import java.util.UUID;

import com.syskan.lms.identity.domain.Role;
import com.syskan.lms.identity.domain.RoleName;
import com.syskan.lms.identity.domain.User;
import com.syskan.lms.identity.support.TestJwts;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jwt.BadJwtException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtValidationException;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;

/**
 * Tokens from {@link TokenService} pass the same decoder checks every service uses (signature, expiry,
 * iss, aud: {@link SecurityConfig#tokenValidator}), and fail them when expired or tampered with.
 */
class TokenServiceTest {

    private static final String ISSUER = "lms-identity";
    private static final String AUDIENCE = "lms-api";

    private final JwtKeyProvider keys = new JwtKeyProvider("", "", Set.of("test"));
    private final User user = new User("Ada@LMS.test", "hash", "Ada", "Lovelace",
            new Role(UUID.randomUUID(), RoleName.TRAINER), null);

    private TokenService service(Instant now) {
        return new TokenService(keys, Clock.fixed(now, ZoneOffset.UTC), ISSUER, AUDIENCE, Duration.ofMinutes(15));
    }

    private NimbusJwtDecoder decoder() {
        NimbusJwtDecoder decoder;
        try {
            decoder = NimbusJwtDecoder.withPublicKey(keys.signingKey().toRSAPublicKey()).build();
        } catch (com.nimbusds.jose.JOSEException ex) {
            throw new IllegalStateException(ex);
        }
        decoder.setJwtValidator(SecurityConfig.tokenValidator(ISSUER, AUDIENCE));
        return decoder;
    }

    @Test
    void tokenCarriesTheAgreedHeaderAndClaims() throws Exception {
        Instant now = Instant.now().plusMillis(123);
        UUID session = UUID.randomUUID();

        AccessToken token = service(now).issue(user, session);
        Jwt jwt = decoder().decode(token.value());

        assertThat(TestJwts.header(token.value())).containsEntry("alg", "RS256").containsEntry("kid", keys.keyId());
        assertThat(jwt.getClaimAsString("iss")).isEqualTo(ISSUER);
        assertThat(jwt.getAudience()).containsExactly(AUDIENCE);
        assertThat(jwt.getSubject()).isEqualTo(user.getId().toString());
        assertThat(jwt.getClaimAsString("email")).isEqualTo("ada@lms.test");
        assertThat(jwt.getClaimAsStringList("roles")).containsExactly("TRAINER");
        assertThat(jwt.getClaimAsString("status")).isEqualTo("ACTIVE");
        assertThat(jwt.getClaimAsString("sid")).isEqualTo(session.toString());
        assertThat(jwt.getId()).isNotBlank();
        assertThat(Duration.between(jwt.getIssuedAt(), jwt.getExpiresAt())).isEqualTo(Duration.ofMinutes(15));
        assertThat(token.expiresAt()).isEqualTo(jwt.getExpiresAt());
        assertThat(token.toString()).doesNotContain(token.value()).contains("<redacted>");
    }

    @Test
    void expiredTokenIsRejected() {
        AccessToken token = service(Instant.now().minus(Duration.ofMinutes(20))).issue(user, UUID.randomUUID());

        assertThatThrownBy(() -> decoder().decode(token.value()))
                .isInstanceOf(JwtValidationException.class)
                .hasMessageContaining("expired");
    }

    @Test
    void changedSignatureOrPayloadIsRejected() {
        String token = service(Instant.now()).issue(user, UUID.randomUUID()).value();
        String[] parts = token.split("\\.");
        String otherPayload = java.util.Base64.getUrlEncoder().withoutPadding()
                .encodeToString("{\"sub\":\"x\",\"roles\":[\"ADMIN\"]}".getBytes());

        assertThatThrownBy(() -> decoder().decode(parts[0] + "." + parts[1] + "." + parts[2].substring(5) + "AAAAA"))
                .isInstanceOf(BadJwtException.class);
        assertThatThrownBy(() -> decoder().decode(parts[0] + "." + otherPayload + "." + parts[2]))
                .isInstanceOf(BadJwtException.class);
    }

    @Test
    void tokenSignedWithAnotherKeyIsRejected() {
        JwtKeyProvider otherKeys = new JwtKeyProvider("", "", Set.of("test"));
        String token = new TokenService(otherKeys, Clock.systemUTC(), ISSUER, AUDIENCE, Duration.ofMinutes(15))
                .issue(user, UUID.randomUUID()).value();

        assertThatThrownBy(() -> decoder().decode(token)).isInstanceOf(BadJwtException.class);
    }

    @Test
    void wrongIssuerOrAudienceIsRejected() {
        String wrongAudience = new TokenService(keys, Clock.systemUTC(), ISSUER, "other-api", Duration.ofMinutes(15))
                .issue(user, UUID.randomUUID()).value();
        String wrongIssuer = new TokenService(keys, Clock.systemUTC(), "someone-else", AUDIENCE, Duration.ofMinutes(15))
                .issue(user, UUID.randomUUID()).value();

        assertThatThrownBy(() -> decoder().decode(wrongAudience)).isInstanceOf(JwtValidationException.class);
        assertThatThrownBy(() -> decoder().decode(wrongIssuer)).isInstanceOf(JwtValidationException.class);
    }
}
