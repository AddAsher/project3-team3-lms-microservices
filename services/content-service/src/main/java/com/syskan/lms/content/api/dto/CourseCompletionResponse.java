package com.syskan.lms.content.api.dto;

import java.time.Instant;
import java.util.UUID;

public record CourseCompletionResponse(UUID courseId, int requiredLessons, int completedRequiredLessons,
        int percentComplete, boolean courseCompleted, Instant completedAt) {
}
