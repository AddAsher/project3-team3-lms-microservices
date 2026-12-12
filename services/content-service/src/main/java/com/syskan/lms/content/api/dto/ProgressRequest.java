package com.syskan.lms.content.api.dto;

import com.syskan.lms.content.domain.ProgressStatus;
import jakarta.validation.constraints.NotNull;

/** Body for updating one lesson's progress (P2 ProgressRequest). Any status may be set. */
public record ProgressRequest(@NotNull(message = "status is required") ProgressStatus status) {
}
