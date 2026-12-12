package com.syskan.lms.identity.security;

import java.time.Instant;

/** A signed access token and its expiry. {@code toString} hides the token value. */
public record AccessToken(String value, Instant expiresAt) {

    @Override
    public String toString() {
        return "AccessToken[value=<redacted>, expiresAt=" + expiresAt + "]";
    }
}
