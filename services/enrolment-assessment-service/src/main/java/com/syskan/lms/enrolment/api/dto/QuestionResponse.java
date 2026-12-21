package com.syskan.lms.enrolment.api.dto;

import java.util.List;
import java.util.UUID;

public record QuestionResponse(UUID id, UUID assessmentId, int position, String prompt, String type,
        List<String> options, List<Integer> correctAnswers, int points, String source, String status) {
}
