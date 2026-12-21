package com.syskan.lms.enrolment.api.dto;

import java.util.List;
import java.util.UUID;

public record AssessmentQuestionResponse(UUID id, int position, String prompt, String type,
        List<String> options, int points) {
    public AssessmentQuestionResponse(UUID id, int position, String prompt, String type, List<String> options) {
        this(id, position, prompt, type, options, 1);
    }
}
