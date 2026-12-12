package com.syskan.lms.identity.security;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;

import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.source.ImmutableJWKSet;
import com.syskan.lms.identity.domain.User;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.security.oauth2.jwt.NimbusJwtEncoder;
import org.springframework.stereotype.Component;

/**
 * Issues RS256 access tokens (HLD §4.9): header {@code kid}; claims {@code iss}, {@code aud},
 * {@code sub} (user UUID), {@code email}, {@code roles} (array), {@code status}, {@code iat},
 * {@code exp} (15 minutes by default), {@code jti}, plus {@code sid}: the refresh-token family of the
 * login session, so a password change can keep this session and sign out the others.
 */
@Component
public class TokenService {

    public static final String EMAIL_CLAIM = "email";
    public static final String STATUS_CLAIM = "status";
    public static final String SESSION_CLAIM = "sid";

    private final JwtEncoder encoder;
    private final String keyId;
    private final Clock clock;
    private final String issuer;
    private final String audience;
    private final Duration accessTokenTtl;

    public TokenService(JwtKeyProvider keys, Clock clock, @Value("${lms.security.jwt.issuer}") String issuer,
            @Value("${lms.security.jwt.audience}") String audience,
            @Value("${lms.jwt.access-token-ttl:15m}") Duration accessTokenTtl) {
        this.encoder = new NimbusJwtEncoder(new ImmutableJWKSet<>(new JWKSet(keys.signingKey())));
        this.keyId = keys.keyId();
        this.clock = clock;
        this.issuer = issuer;
        this.audience = audience;
        this.accessTokenTtl = accessTokenTtl;
    }

    /** A token with the user's current roles and status. {@code sessionId} is the refresh-token family. */
    public AccessToken issue(User user, UUID sessionId) {
        // Whole seconds, so the returned expiry equals the token's exp claim.
        Instant now = clock.instant().truncatedTo(ChronoUnit.SECONDS);
        Instant expiresAt = now.plus(accessTokenTtl);
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer(issuer)
                .audience(List.of(audience))
                .subject(user.getId().toString())
                .claim(EMAIL_CLAIM, user.getEmail())
                .claim(SecurityConfig.ROLES_CLAIM, user.roleNames().stream().map(Enum::name).toList())
                .claim(STATUS_CLAIM, user.getStatus().name())
                .claim(SESSION_CLAIM, sessionId.toString())
                .issuedAt(now)
                .expiresAt(expiresAt)
                .id(UUID.randomUUID().toString())
                .build();
        JwsHeader header = JwsHeader.with(SignatureAlgorithm.RS256).keyId(keyId).build();
        String value = encoder.encode(JwtEncoderParameters.from(header, claims)).getTokenValue();
        return new AccessToken(value, expiresAt);
    }
}
