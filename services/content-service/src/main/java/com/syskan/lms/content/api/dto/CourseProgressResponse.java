package com.syskan.lms.content.api.dto;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * A learner's progress in one course. The first four fields are P2's: the completion percentage
 * (completed required lessons / required lessons, rounded down) and a row for every lesson the
 * learner has started. The rest are new in P3.
 */
public record CourseProgressResponse(UUID courseId, UUID learnerId, int completionPercent,
        List<LessonProgressResponse> lessons, int requiredLessons, int completedRequiredLessons,
        boolean courseCompleted, Instant completedAt) {
}
