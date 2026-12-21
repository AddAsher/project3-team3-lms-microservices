package com.syskan.lms.enrolment.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;
import java.util.List;

public record QuestionRequest(
        @NotBlank @Size(max = 500) String prompt,
        @NotEmpty @Size(min = 2, max = 10) List<@NotBlank @Size(max = 250) String> options,
        @NotNull @NotEmpty List<Integer> correctAnswers,
        @jakarta.validation.constraints.Pattern(regexp = "SINGLE_CHOICE|MULTI_CHOICE|TRUE_FALSE")
        String type,
        @Min(1) Integer points) {
    public QuestionRequest(String prompt, List<String> options, List<Integer> correctAnswers, String type) {
        this(prompt, options, correctAnswers, type, null);
    }
}
