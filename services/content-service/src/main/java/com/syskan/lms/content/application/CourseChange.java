package com.syskan.lms.content.application;

import com.syskan.lms.content.domain.CourseStatus;
import java.time.Instant;
import java.util.UUID;

/**
 * A change to a course reported by course-service on lms.course.events (CoursePublished,
 * CourseArchived), already checked against its schema.
 */
public record CourseChange(UUID eventId, String eventType, Instant occurredAt, UUID courseId, UUID trainerId,
        CourseStatus status) {
}
