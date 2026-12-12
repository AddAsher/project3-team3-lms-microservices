package com.syskan.lms.content.api.dto;

import com.syskan.lms.content.domain.ProgressStatus;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** CourseCompletion fields plus the learner and per-lesson status (spec: CourseProgress, allOf). */
public record CourseProgressResponse(UUID courseId, int requiredLessons, int completedRequiredLessons,
        int percentComplete, boolean courseCompleted, Instant completedAt, UUID learnerId,
        List<LessonProgressItem> lessons) {

    public record LessonProgressItem(UUID lessonId, ProgressStatus status, Instant completedAt) {
    }
}
