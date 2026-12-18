package com.syskan.lms.enrolment.api.dto;

import java.time.Instant;
import java.util.UUID;

public record AssessmentResponse(UUID id, UUID courseId, String title, String status,
        int passMark, int attemptLimit, Instant createdAt, Instant publishedAt) {
}
