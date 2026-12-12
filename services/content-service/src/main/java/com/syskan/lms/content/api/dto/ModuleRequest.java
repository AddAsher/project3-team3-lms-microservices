package com.syskan.lms.content.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** Body for adding or renaming a module (P2 ModuleRequest). */
public record ModuleRequest(
        @NotBlank(message = "Module title is required") @Size(max = 200) String title,
        @Size(max = 2000) String description) {
}
