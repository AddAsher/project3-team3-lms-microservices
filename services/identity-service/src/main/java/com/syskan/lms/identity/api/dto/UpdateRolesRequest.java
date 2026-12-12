package com.syskan.lms.identity.api.dto;

import java.util.Set;

import com.syskan.lms.identity.domain.RoleName;
import io.swagger.v3.oas.annotations.media.ArraySchema;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;

/** {@code PATCH /api/v1/admin/users/{id}/roles}: the user's new role set; replaces the old one. */
public record UpdateRolesRequest(
        @ArraySchema(schema = @Schema(example = "TRAINER"), arraySchema = @Schema(example = "[\"TRAINER\"]"))
        @NotEmpty(message = "At least one role is required")
        Set<@NotNull(message = "Roles must not contain null") RoleName> roles) {
}
