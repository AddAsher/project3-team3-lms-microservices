package com.syskan.lms.identity.api.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** {@code POST /api/v1/auth/register}: public sign-up, always as an active LEARNER. */
public record RegisterRequest(
        @Schema(example = "Ada")
        @NotBlank(message = IdentityValidation.FIRST_NAME_REQUIRED)
        @Pattern(regexp = IdentityValidation.NAME_PATTERN, message = IdentityValidation.FIRST_NAME_LENGTH)
        String firstName,

        @Schema(example = "Lovelace")
        @NotBlank(message = IdentityValidation.LAST_NAME_REQUIRED)
        @Pattern(regexp = IdentityValidation.NAME_PATTERN, message = IdentityValidation.LAST_NAME_LENGTH)
        String lastName,

        @Schema(example = "ada.lovelace@lms.test")
        @NotBlank(message = IdentityValidation.EMAIL_REQUIRED)
        @Size(max = 254, message = IdentityValidation.EMAIL_TOO_LONG)
        @Pattern(regexp = IdentityValidation.EMAIL_PATTERN, message = IdentityValidation.EMAIL_INVALID)
        String email,

        @Schema(example = "Password123!")
        @NotEmpty(message = IdentityValidation.PASSWORD_REQUIRED)
        @Size(min = 8, message = IdentityValidation.PASSWORD_TOO_SHORT)
        @Size(max = IdentityValidation.PASSWORD_MAX, message = IdentityValidation.PASSWORD_TOO_LONG)
        @Pattern(regexp = IdentityValidation.PASSWORD_PATTERN, message = IdentityValidation.PASSWORD_WEAK)
        String password) {

    @Override
    public String toString() {
        return "RegisterRequest[firstName=" + firstName + ", lastName=" + lastName + ", email=" + email
                + ", password=<redacted>]";
    }
}
