package com.syskan.lms.content.api.dto;

import java.time.Instant;
import java.util.UUID;

public record ModuleResponse(UUID id, UUID courseId, int position, String title, Instant createdAt, Instant updatedAt) {
}
