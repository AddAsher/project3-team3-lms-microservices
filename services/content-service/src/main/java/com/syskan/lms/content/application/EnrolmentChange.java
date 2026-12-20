package com.syskan.lms.content.application;

import com.syskan.lms.content.domain.EnrolmentStatus;
import java.time.Instant;
import java.util.UUID;

/**
 * A change to a learner's enrolment reported by enrolment-assessment-service on
 * lms.enrolment.events (EnrolmentRequested, EnrolmentConfirmed, EnrolmentRejected,
 * EnrolmentCompleted, EnrolmentWithdrawn), already checked against its schema.
 */
public record EnrolmentChange(UUID eventId, String eventType, Instant occurredAt, UUID enrolmentId, UUID learnerId,
        UUID courseId, EnrolmentStatus status) {
}
