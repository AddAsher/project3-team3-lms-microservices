package com.syskan.lms.content.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** {@code required} defaults to true when omitted. */
public record CreateLessonRequest(
        @NotBlank @Size(max = 200) String title,
        @NotBlank @Size(max = 50_000) String bodyText,
        Boolean required) {
}
