package com.syskan.lms.enrolment.api.dto;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record AttemptResponse(UUID id, UUID assessmentId, UUID learnerId, int attemptNumber,
        int score, int maximumScore, boolean passed, Instant submittedAt,
        List<AttemptAnswerResponse> answers) {
}
