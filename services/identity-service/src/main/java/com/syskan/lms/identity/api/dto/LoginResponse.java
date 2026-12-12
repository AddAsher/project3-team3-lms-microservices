package com.syskan.lms.identity.api.dto;

import io.swagger.v3.oas.annotations.media.Schema;

/** Login and refresh result: an access token, a refresh token, their expiries (epoch ms, like P2) and the user. */
public record LoginResponse(
        @Schema(description = "RS256 JWT to send as 'Authorization: Bearer <token>' (15 minutes)",
                example = "eyJraWQiOiJ...")
        String accessToken,
        @Schema(example = "Bearer") String tokenType,
        @Schema(description = "Access token expiry, epoch milliseconds", example = "1796378400000")
        long expiresAt,
        @Schema(description = "Opaque token for POST /auth/refresh (7 days, single use)",
                example = "Qm9iIGtub3dzIHRoaXMgaXMgbm90IGEgcmVhbCB0b2tlbg")
        String refreshToken,
        @Schema(description = "Refresh token expiry, epoch milliseconds", example = "1796982300000")
        long refreshExpiresAt,
        UserResponse user) {

    @Override
    public String toString() {
        return "LoginResponse[accessToken=<redacted>, tokenType=" + tokenType + ", expiresAt=" + expiresAt
                + ", refreshToken=<redacted>, refreshExpiresAt=" + refreshExpiresAt + ", user=" + user + "]";
    }
}
