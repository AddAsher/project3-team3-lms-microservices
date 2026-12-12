package com.syskan.lms.identity.api.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** {@code POST /api/v1/auth/refresh} and {@code POST /api/v1/auth/logout}: the refresh token from login. */
public record RefreshTokenRequest(
        @Schema(description = "The refreshToken from the login or the last refresh",
                example = "Qm9iIGtub3dzIHRoaXMgaXMgbm90IGEgcmVhbCB0b2tlbg")
        @NotBlank(message = "Refresh token is required")
        @Size(max = 200, message = "Refresh token is too long")
        String refreshToken) {

    @Override
    public String toString() {
        return "RefreshTokenRequest[refreshToken=<redacted>]";
    }
}
