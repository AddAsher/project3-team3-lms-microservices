package com.syskan.lms.enrolment.api.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import java.util.List;
import java.util.UUID;

public record AttemptRequest(@NotEmpty List<@Valid AnswerRequest> answers) {
    public record AnswerRequest(UUID questionId, @NotEmpty List<Integer> selectedOptions) {
    }
}
