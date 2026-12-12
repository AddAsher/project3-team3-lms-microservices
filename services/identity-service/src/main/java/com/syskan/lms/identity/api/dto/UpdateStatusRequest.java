package com.syskan.lms.identity.api.dto;

import com.syskan.lms.identity.domain.UserStatus;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotNull;

/** {@code PATCH /api/v1/admin/users/{id}/status}: ACTIVE or INACTIVE. */
public record UpdateStatusRequest(
        @Schema(example = "INACTIVE")
        @NotNull(message = "Status is required")
        UserStatus status) {
}
