package com.syskan.lms.content.api.dto;

import com.syskan.lms.content.domain.ProgressStatus;
import java.time.Instant;
import java.util.UUID;

/** P2's LessonProgressResponse fields, plus the course completion after the change (new in P3). */
public record ProgressUpdateResponse(UUID lessonId, UUID learnerId, ProgressStatus status, Instant completedAt,
        CourseCompletionResponse course) {
}
