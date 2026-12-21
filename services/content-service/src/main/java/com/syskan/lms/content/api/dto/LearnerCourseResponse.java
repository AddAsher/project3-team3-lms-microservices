package com.syskan.lms.content.api.dto;

import com.syskan.lms.content.domain.CourseStatus;
import com.syskan.lms.content.domain.EnrolmentStatus;
import java.time.Instant;
import java.util.UUID;

/**
 * One course in the learner's list (GET /content/my-courses): a course they may study, with their
 * progress in it. The title is course-service's (GET /courses/{id}).
 */
public record LearnerCourseResponse(UUID courseId, CourseStatus courseStatus, EnrolmentStatus enrolmentStatus,
        int requiredLessons, int completedRequiredLessons, int percentComplete, boolean courseCompleted,
        Instant completedAt) {
}
