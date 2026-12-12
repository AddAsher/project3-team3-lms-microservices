package com.syskan.lms.identity.api.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** {@code PUT /api/v1/users/me/password}. */
public record ChangePasswordRequest(
        @Schema(example = "Password123!")
        @NotEmpty(message = "Current password is required")
        String currentPassword,

        @Schema(example = "NewPassword456")
        @NotEmpty(message = IdentityValidation.PASSWORD_REQUIRED)
        @Size(min = 8, message = IdentityValidation.PASSWORD_TOO_SHORT)
        @Size(max = IdentityValidation.PASSWORD_MAX, message = IdentityValidation.PASSWORD_TOO_LONG)
        @Pattern(regexp = IdentityValidation.PASSWORD_PATTERN, message = IdentityValidation.PASSWORD_WEAK)
        String newPassword) {

    @Override
    public String toString() {
        return "ChangePasswordRequest[currentPassword=<redacted>, newPassword=<redacted>]";
    }
}
