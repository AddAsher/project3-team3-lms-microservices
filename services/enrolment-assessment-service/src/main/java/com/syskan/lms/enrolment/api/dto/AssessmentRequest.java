package com.syskan.lms.enrolment.api.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.UUID;

public record AssessmentRequest(
        @NotBlank @Size(max = 200) String title,
        @Min(0) @Max(100) Integer passMark,
        @Min(1) Integer attemptLimit,
        List<UUID> questionIds) {
}
