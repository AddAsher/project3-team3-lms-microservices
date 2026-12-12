package com.syskan.lms.identity.api.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Pattern;

/** {@code POST /api/v1/auth/login}. Only presence and email format are checked: password rules are never revealed here. */
public record LoginRequest(
        @Schema(example = "admin1@lms.test")
        @NotBlank(message = IdentityValidation.EMAIL_REQUIRED)
        @Pattern(regexp = IdentityValidation.EMAIL_PATTERN, message = IdentityValidation.EMAIL_INVALID)
        String email,

        @Schema(example = "Password123!")
        @NotEmpty(message = IdentityValidation.PASSWORD_REQUIRED)
        String password) {

    @Override
    public String toString() {
        return "LoginRequest[email=" + email + ", password=<redacted>]";
    }
}
