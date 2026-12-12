package com.syskan.lms.content.api.dto;

import java.time.Instant;
import java.util.UUID;

public record LessonResponse(UUID id, UUID moduleId, UUID courseId, int position, String title, String bodyText,
        boolean required, Instant createdAt, Instant updatedAt) {
}
