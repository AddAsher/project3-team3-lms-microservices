package com.syskan.lms.content.api.dto;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

public record ReorderRequest(@NotNull @Min(1) Integer position) {
}
