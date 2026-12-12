package com.syskan.lms.identity.application;

import java.time.Instant;

import com.syskan.lms.identity.api.dto.UserResponse;
import com.syskan.lms.identity.security.AccessToken;

/** The result of a login or refresh. {@code toString} hides both tokens. */
public record AuthTokens(AccessToken accessToken, String refreshToken, Instant refreshExpiresAt, UserResponse user) {

    @Override
    public String toString() {
        return "AuthTokens[accessToken=<redacted>, refreshToken=<redacted>, refreshExpiresAt=" + refreshExpiresAt
                + ", user=" + user + "]";
    }
}
