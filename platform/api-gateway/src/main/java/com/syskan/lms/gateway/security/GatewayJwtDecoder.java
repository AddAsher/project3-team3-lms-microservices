package com.syskan.lms.gateway.security;

import java.util.function.Function;

import com.nimbusds.jose.jwk.JWK;
import com.nimbusds.jwt.SignedJWT;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtAudienceValidator;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusReactiveJwtDecoder;
import org.springframework.security.oauth2.jwt.ReactiveJwtDecoder;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

/**
 * Decodes RS256 bearer tokens with identity-service's public keys and the same checks as the services
 * (ASSUMPTIONS D-14): signature, expiry (default clock skew), issuer, audience.
 *
 * <p>One difference from a plain {@link NimbusReactiveJwtDecoder}: when the keys can't be fetched, Nimbus
 * reports an {@code IllegalStateException}, which Spring Security would let through as a 500. This
 * decoder turns it into a {@link KeySetUnavailableException}, which Spring Security reports as an
 * authentication <em>service</em> problem, so the gateway answers 503 (see {@code SecurityErrorHandler}).
 * A token that is bad in itself is still a {@code BadJwtException}: 401.
 */
public final class GatewayJwtDecoder implements ReactiveJwtDecoder {

    private final NimbusReactiveJwtDecoder delegate;

    public GatewayJwtDecoder(Function<SignedJWT, Flux<JWK>> keys, String issuer, String audience) {
        this.delegate = NimbusReactiveJwtDecoder.withJwkSource(keys).build();
        this.delegate.setJwtValidator(tokenValidator(issuer, audience));
    }

    @Override
    public Mono<Jwt> decode(String token) {
        return delegate.decode(token).onErrorMap(IllegalStateException.class, KeySetUnavailableException::new);
    }

    /** Default checks (expiry, not-before) plus issuer and audience: the services' validator, copied (D-08). */
    static OAuth2TokenValidator<Jwt> tokenValidator(String issuer, String audience) {
        return new DelegatingOAuth2TokenValidator<>(
                JwtValidators.createDefaultWithIssuer(issuer),
                new JwtAudienceValidator(audience));
    }

    /** identity's public keys could not be fetched, so no token can be checked right now. */
    public static final class KeySetUnavailableException extends JwtException {

        KeySetUnavailableException(Throwable cause) {
            super("The token signing keys are not available", cause);
        }
    }
}
