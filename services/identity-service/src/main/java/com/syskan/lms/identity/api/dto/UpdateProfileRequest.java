package com.syskan.lms.identity.api.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;

/** {@code PATCH /api/v1/users/me}: first and last name only (the email can't change). */
public record UpdateProfileRequest(
        @Schema(example = "Elena")
        @NotBlank(message = IdentityValidation.FIRST_NAME_REQUIRED)
        @Pattern(regexp = IdentityValidation.NAME_PATTERN, message = IdentityValidation.FIRST_NAME_LENGTH)
        String firstName,

        @Schema(example = "Novak-Smith")
        @NotBlank(message = IdentityValidation.LAST_NAME_REQUIRED)
        @Pattern(regexp = IdentityValidation.NAME_PATTERN, message = IdentityValidation.LAST_NAME_LENGTH)
        String lastName) {
}
