package com.syskan.lms.enrolment.api.dto;

import java.util.List;
import java.util.UUID;

public record AttemptAnswerResponse(UUID questionId, List<Integer> selectedOptions,
        List<Integer> correctAnswers, boolean correct, int pointsAwarded) {
}