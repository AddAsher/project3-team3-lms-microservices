package com.syskan.lms.identity.api.dto;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import com.syskan.lms.identity.domain.RoleName;
import com.syskan.lms.identity.domain.UserStatus;
import io.swagger.v3.oas.annotations.media.Schema;

/** A user as the API returns it. Never the password hash, lockout fields or tokens. */
public record UserResponse(
        @Schema(example = "00000000-0000-4000-8000-000000000008") UUID id,
        @Schema(example = "learner1@lms.test") String email,
        @Schema(example = "Elena") String firstName,
        @Schema(example = "Novak") String lastName,
        @Schema(example = "[\"LEARNER\"]") List<RoleName> roles,
        @Schema(example = "ACTIVE") UserStatus status,
        @Schema(description = "ISO-8601, UTC", example = "2026-09-09T09:00:00Z") Instant createdAt,
        @Schema(description = "ISO-8601, UTC; null before the first login", example = "2026-12-12T09:30:00Z")
        Instant lastLoginAt) {
}
