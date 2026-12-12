package com.syskan.lms.content.application;

import com.syskan.lms.content.domain.CourseCompletion;
import com.syskan.lms.content.domain.LessonProgress;
import java.util.List;
import java.util.UUID;

/**
 * A learner's progress in one course.
 *
 * @param rows the learner's progress rows for the course's active lessons, in outline order.
 *     Lessons the learner never touched have no row (NOT_STARTED), as in P2.
 */
public record CourseProgressView(UUID courseId, UUID learnerId, CourseCompletion completion,
        List<LessonProgress> rows) {
}
