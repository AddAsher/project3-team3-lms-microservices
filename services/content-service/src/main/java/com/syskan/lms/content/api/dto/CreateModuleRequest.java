package com.syskan.lms.content.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record CreateModuleRequest(@NotBlank @Size(max = 200) String title) {
}
