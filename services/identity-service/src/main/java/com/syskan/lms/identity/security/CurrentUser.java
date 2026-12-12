package com.syskan.lms.identity.security;

import java.util.Optional;
import java.util.UUID;

import com.syskan.lms.identity.common.UnauthorizedException;
import org.springframework.security.oauth2.jwt.Jwt;

/** Reads the caller's user id ({@code sub}) and session ({@code sid}) from a validated token. */
public final class CurrentUser {

    private CurrentUser() {
    }

    /** The token's subject as a UUID; a token without a UUID subject is not one of ours: 401. */
    public static UUID id(Jwt jwt) {
        return parse(jwt.getSubject())
                .orElseThrow(() -> new UnauthorizedException("UNAUTHORIZED", "Authentication required"));
    }

    /** The refresh-token family of the caller's login session, if the token carries one. */
    public static Optional<UUID> sessionId(Jwt jwt) {
        return parse(jwt.getClaimAsString(TokenService.SESSION_CLAIM));
    }

    private static Optional<UUID> parse(String value) {
        if (value == null) {
            return Optional.empty();
        }
        try {
            return Optional.of(UUID.fromString(value));
        } catch (IllegalArgumentException ex) {
            return Optional.empty();
        }
    }
}
