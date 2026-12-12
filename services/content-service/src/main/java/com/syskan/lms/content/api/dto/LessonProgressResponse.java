package com.syskan.lms.content.api.dto;

import com.syskan.lms.content.domain.ProgressStatus;
import java.time.Instant;
import java.util.UUID;

/** One lesson's progress, as P2's frontend LessonProgress type sees it. */
public record LessonProgressResponse(UUID lessonId, UUID learnerId, ProgressStatus status, Instant completedAt) {
}
