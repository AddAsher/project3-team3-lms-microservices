package com.syskan.lms.content.api.dto;

import com.syskan.lms.content.domain.ProgressStatus;
import java.time.Instant;
import java.util.UUID;

public record LessonProgressResponse(UUID lessonId, UUID learnerId, ProgressStatus status, Instant completedAt,
        CourseCompletionResponse course) {
}
