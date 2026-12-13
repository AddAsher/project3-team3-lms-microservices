package com.syskan.lms.enrolment.api.dto;

import java.time.Instant;
import java.util.UUID;

public record EnrolmentResponse(UUID id, UUID learnerId, UUID courseId, String status,
        String rejectionReason, Instant requestedAt, Instant decidedAt, Instant completedAt) {
}
